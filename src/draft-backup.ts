/**
 * Unsaved text kept outside the App frame, so a reload or a closed browser tab
 * does not take it. An App frame has no browser storage of its own, so the
 * copy lives in this member's private App storage for the Team.
 */
import { defineIdFamily } from "@fungi.computer/cairn";
import { messageNotice, type NoticeInput } from "@fungi.computer/agar/notices";
import { AppStorageError, type AppStorage } from "@fungi.computer/agar/storage";
import { z } from "zod";

const draftStorageKey = "unsaved-drafts";
/** The declared size of the key in package.json: every draft shares it. */
export const draftStorageByteLimit = 64 * 1024;
const untitled = defineIdFamily({
  family: "inkcap-unsaved",
  version: 1,
  kinds: { draft: { prefix: "inkcap_draft" } },
});
const writeDelayMs = 800;
const writeAttempts = 3;
/** The longest a closing window waits for the last write. */
const closeWaitMs = 2000;

const storedDraft = z.object({
  id: z.string(),
  /** `draft`, `computer:<id>` or `repo:<repository>:<branch>`. */
  source: z.string(),
  path: z.string(),
  /** Which version of the file the edits were made to. */
  base: z.string(),
  at: z.number(),
  text: z.string(),
});
export type StoredDraft = z.infer<typeof storedDraft>;
const record = z.object({ drafts: z.array(storedDraft) });

export type DraftEdits = Readonly<{
  source: string;
  path: string;
  text: string;
  /** The file's text as last read or saved. */
  saved: string;
}>;

/** A short name for one version of a file's text. Not for security. */
export function textVersion(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return `${String(text.length)}:${(hash >>> 0).toString(16)}`;
}

const sizeOf = (drafts: readonly StoredDraft[]) =>
  new TextEncoder().encode(JSON.stringify({ drafts })).byteLength;

const leafOf = (path: string) => path.split("/").at(-1) ?? path;

function failureCause(cause: unknown): string {
  if (cause instanceof AppStorageError) {
    if (cause.message !== cause.code) return cause.message;
    if (cause.code === "too_large" || cause.code === "quota_exceeded")
      return "This App's storage is full.";
    if (cause.code === "conflict")
      return "Another window kept changing the saved drafts.";
    return `The host's storage answered ${cause.code}.`;
  }
  return cause instanceof Error ? cause.message : String(cause);
}

export class DraftBackup {
  /** Changes not yet written: a draft to keep, or null to remove. */
  private changes = new Map<string, StoredDraft | null>();
  /** The draft each open tab of this window is keeping. */
  private tabs = new Map<number, string>();
  /** Drafts from before that nobody has restored or discarded: never touched. */
  private held = new Set<string>();
  private loaded: Promise<readonly StoredDraft[]> | undefined;
  private knowsStored = false;
  private writing: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private tooLarge = new Set<string>();
  private failing = false;
  private waiting = new Set<string>();

  constructor(
    private readonly storage: () => AppStorage | null,
    private readonly notify: (notice: NoticeInput) => void,
  ) {}

  /** The drafts left from before, newest first; read once. */
  load(): Promise<readonly StoredDraft[]> {
    const storage = this.storage();
    if (storage === null) return Promise.resolve([]);
    this.loaded ??= this.read(storage).then(
      ({ drafts }) => {
        this.knowsStored = true;
        this.failing = false;
        for (const draft of drafts) this.held.add(draft.id);
        return [...drafts].sort((left, right) => right.at - left.at);
      },
      (cause: unknown) => {
        this.loaded = undefined;
        console.error("Inkcap saved drafts could not be read", cause);
        this.fail(cause);
        return [];
      },
    );
    return this.loaded;
  }

  /** The text of one tab changed; null once it has nothing unsaved. */
  keep(tabKey: number, edits: DraftEdits | null): void {
    if (edits === null) {
      this.forget(tabKey);
      return;
    }
    const previous = this.tabs.get(tabKey);
    // Two untitled drafts may share a name, so each keeps an id of its own.
    const id =
      edits.source !== "draft"
        ? JSON.stringify([edits.source, edits.path])
        : previous !== undefined && untitled.draft.is(previous)
          ? previous
          : untitled.draft.generate();
    if (previous !== undefined && previous !== id)
      this.changes.set(previous, null);
    this.tabs.set(tabKey, id);
    this.changes.set(id, {
      id,
      source: edits.source,
      path: edits.path,
      base: textVersion(edits.saved),
      at: Date.now(),
      text: edits.text,
    });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), writeDelayMs);
  }

  /** Saved or discarded: remove what this tab was keeping, now. */
  forget(tabKey: number): void {
    const id = this.tabs.get(tabKey);
    if (id === undefined) return;
    this.tabs.delete(tabKey);
    this.changes.set(id, null);
    void this.flush();
  }

  /** The person restored this draft into a tab. */
  restored(draft: StoredDraft, tabKey: number): void {
    this.held.delete(draft.id);
    this.changes.delete(draft.id);
    this.tabs.set(tabKey, draft.id);
  }

  discard(draft: StoredDraft): Promise<void> {
    this.held.delete(draft.id);
    this.changes.set(draft.id, null);
    return this.flush();
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.writing = this.writing.then(() => this.write());
    return this.writing;
  }

  /** Write what is waiting before a window goes, without holding it open. */
  settle(): Promise<void> {
    return Promise.race([
      this.flush(),
      new Promise<void>((resolve) => setTimeout(resolve, closeWaitMs)),
    ]);
  }

  private async read(storage: AppStorage) {
    const { member } = await storage.read(draftStorageKey);
    const parsed = record.safeParse(member?.value);
    return {
      drafts: parsed.success ? parsed.data.drafts : [],
      revision: member?.revision ?? null,
    };
  }

  /** One notice until storage answers again, however often it is tried. */
  private fail(cause: unknown): void {
    if (this.failing) return;
    this.failing = true;
    this.notify(
      messageNotice(
        `Unsaved text isn't being backed up. ${failureCause(cause)} Save your files before reloading.`,
        "error",
        { reach: "desktop" },
      ),
    );
  }

  /** Say once that newer typing is not kept while an older draft waits. */
  private warnWaiting(): void {
    for (const [id, draft] of this.changes) {
      if (draft === null || !this.held.has(id) || this.waiting.has(id))
        continue;
      this.waiting.add(id);
      this.notify(
        messageNotice(
          `New edits to ${leafOf(draft.path)} aren't backed up while its earlier draft waits. Open the file again to restore or discard it.`,
          "warning",
          { reach: "desktop" },
        ),
      );
    }
  }

  private async write(): Promise<void> {
    const storage = this.storage();
    if (storage === null || this.changes.size === 0) return;
    await this.load();
    // Writing without knowing what is stored could replace an older draft.
    if (!this.knowsStored) return;
    // An undecided draft keeps its text: newer typing does not replace it.
    this.warnWaiting();
    const changes = new Map(
      [...this.changes].filter(([id]) => !this.held.has(id)),
    );
    if (changes.size === 0) return;
    for (const id of changes.keys()) this.changes.delete(id);
    try {
      for (let attempt = 1; ; attempt++) {
        const { drafts, revision } = await this.read(storage);
        const next = this.fit(drafts, changes);
        try {
          await storage.write({
            key: draftStorageKey,
            scope: "member",
            value: { drafts: next.drafts },
            basedOn: revision,
          });
          // Only now, so a retried write names it once.
          if (next.dropped.length > 0) this.warnDropped(next.dropped);
          break;
        } catch (cause) {
          const lost =
            cause instanceof AppStorageError && cause.code === "conflict";
          if (!lost || attempt === writeAttempts) throw cause;
        }
      }
      this.failing = false;
    } catch (cause) {
      // Keep them for the next write; a newer change wins.
      for (const [id, draft] of changes)
        if (!this.changes.has(id)) this.changes.set(id, draft);
      console.error("Inkcap unsaved drafts could not be kept", cause);
      this.fail(cause);
    }
  }

  private warnDropped(dropped: readonly StoredDraft[]): void {
    this.notify(
      messageNotice(
        `Removed the older unsaved draft of ${dropped.map((draft) => leafOf(draft.path)).join(", ")} to make room. Drafts share ${String(draftStorageByteLimit / 1024)} KB.`,
        "warning",
        { reach: "desktop" },
      ),
    );
  }

  /** Apply the changes within the size limit, dropping the oldest strays first. */
  private fit(
    stored: readonly StoredDraft[],
    changes: ReadonlyMap<string, StoredDraft | null>,
  ) {
    const removed: StoredDraft[] = [];
    let drafts = stored.filter((draft) => changes.get(draft.id) !== null);
    const open = new Set(this.tabs.values());
    for (const [id, draft] of changes) {
      if (draft === null) continue;
      const others = drafts.filter((item) => item.id !== id);
      const strays = others
        .filter((item) => !open.has(item.id) && !this.held.has(item.id))
        .sort((left, right) => left.at - right.at);
      let next = [...others, draft];
      const dropped: StoredDraft[] = [];
      for (const stray of strays) {
        if (sizeOf(next) <= draftStorageByteLimit) break;
        next = next.filter((item) => item !== stray);
        dropped.push(stray);
      }
      if (sizeOf(next) <= draftStorageByteLimit) {
        removed.push(...dropped);
        drafts = next;
        this.tooLarge.delete(id);
      } else if (!this.tooLarge.has(id)) {
        this.tooLarge.add(id);
        this.notify(
          messageNotice(
            `${leafOf(draft.path)} isn't backed up: unsaved drafts share ${String(draftStorageByteLimit / 1024)} KB. Save it before reloading.`,
            "warning",
            { reach: "desktop" },
          ),
        );
      }
    }
    return { drafts, dropped: removed };
  }
}
