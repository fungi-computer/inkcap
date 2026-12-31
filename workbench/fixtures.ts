import { toast } from "@fungi.computer/caps/components/toaster";
import * as z from "zod";
import { appMethods } from "@fungi.computer/agar/backend";
import {
  AppError,
  createCapabilityRegistry,
  inertHostNavigation,
} from "@fungi.computer/agar";
import type {
  AppCommand,
  AppRoot,
  AppCommandHandler,
} from "@fungi.computer/agar";
import {
  computerList,
  computerReadFile,
  computerWriteFile,
} from "@fungi.computer/agar/computer";
import { computerSavedCopyHeader } from "@fungi.computer/agar/computer-contracts";
import { RpcStub, RpcTarget } from "@fungi.computer/capnweb";
import type { WhistleAvailability } from "@fungi.computer/whistle";
import { legacyToastFor } from "@fungi.computer/agar/host-contract";
import { createNoticeCenter } from "@fungi.computer/agar/notices";
import {
  appStorage,
  AppStorageError,
  type AppStorage,
  type AppStorageWrite,
} from "@fungi.computer/agar/storage";
import { textVersion, type StoredDraft } from "../src/draft-backup.js";

export type InkcapScenario =
  | "workspace"
  | "many-files"
  | "paged-files"
  | "images"
  | "videos"
  | "dirty"
  | "empty"
  | "first-run"
  | "saving"
  | "failed-save"
  | "offline-machine"
  /** Each file's first read finds a Computer that cannot be asked. */
  | "saved-copy"
  | "unavailable"
  | "no-computer-selected"
  | "tree-loading"
  | "tree-error"
  | "read-error"
  | "readonly"
  | "activity-error"
  | "changes"
  | "changes-error"
  | "changes-timeout"
  | "changes-failed"
  | "changes-waking"
  | "changes-denied"
  | "changes-empty"
  /** A reload left unsaved text behind for one file. */
  | "unsaved-draft";
export const projectPath = "/field-notes";
/** The member's private App storage for drafts, kept in the story. */
function createDraftStorage(seeded: readonly StoredDraft[] = []): AppStorage {
  let layer: { value: AppStorageWrite["value"]; revision: number } | null =
    seeded.length === 0
      ? null
      : { value: { drafts: [...seeded] }, revision: 1 };
  const refused = () => Promise.reject(new Error("Not used by Inkcap"));
  return {
    read: () =>
      Promise.resolve({
        value: layer?.value ?? null,
        source: layer ? "member" : "none",
        team: null,
        member: layer,
        canWriteTeam: false,
      }),
    write: ({ value, basedOn }) => {
      if ((layer?.revision ?? null) !== basedOn)
        return Promise.reject(new AppStorageError("conflict"));
      layer = {
        value: structuredClone(value),
        revision: (layer?.revision ?? 0) + 1,
      };
      return Promise.resolve({ revision: layer.revision });
    },
    reset: refused,
    claim: refused,
    watch: refused,
  };
}
function leftDraft(
  computerId: string,
  files: ReadonlyMap<string, string>,
): StoredDraft {
  const path = `${projectPath}/src/garden.ts`;
  const saved = files.get(path) ?? "";
  const source = `computer:${computerId}`;
  return {
    id: JSON.stringify([source, path]),
    source,
    path,
    base: textVersion(saved),
    at: Date.UTC(2026, 11, 25, 9, 30),
    text: `${saved}// Water the moss on Friday.\n`,
  };
}
/** A new Computer's workspace: a shell history and folders other Apps made, nothing the person wrote. */
const firstRunFiles = {
  "/workspace/.bash_history": "ls\n",
  "/workspace/.fungi/skills/readme.txt": "internal",
  "/workspace/prints/leaf.png": "",
};
/** A generated-image name far longer than a tab, as Prints saves them. */
const longImageName = "generated-wavy-ergot-tinderbox-sclerotium.svg";
const sampleSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="green"/></svg>';
export const videoClipPath = `${projectPath}/clip.mp4`;
export const oversizedVideoPath = `${projectPath}/oversized.mp4`;
/** Served by the browser proof's route interception; a real CC0 clip never
 * ships inline here. A manual Ladle run without that route falls back to the
 * empty placeholder bytes set below. */
const videoFixtureUrl = "/__inkcap-fixtures__/clip.mp4";
const samples = {
  "/field-notes/src/garden.ts": `export type Plant = {
  name: string;
  light: "morning" | "afternoon";
};

export const garden: Plant[] = [
  { name: "Fern", light: "morning" },
  { name: "Clover", light: "afternoon" },
];

export function welcome(plant: Plant): string {
  return \`A little room for \${plant.name.toLowerCase()}.\`;
}
`,
  "/field-notes/src/theme.css": `:root {
  --leaf: #7ba96c;
  --paper: #f6f1e7;
}

.garden {
  display: grid;
  gap: 1rem;
  background: var(--paper);
}
`,
  "/field-notes/README.md": `# Field notes

A small place for ideas to grow.

## Next up

- Plant something new
- Leave room for the unexpected
- Keep the useful bits
`,
  "/field-notes/package.json":
    '{\n  "name": "field-notes",\n  "private": true\n}\n',
};

/** `git diff HEAD` and untracked additions from a real fixture repository: one modified, one deleted and one new file. */
const changesPatch =
  'diff --git a/src/garden.ts b/src/garden.ts\nindex 33e0ee5..f3c215d 100644\n--- a/src/garden.ts\n+++ b/src/garden.ts\n@@ -6,8 +6,9 @@ export type Plant = {\n export const garden: Plant[] = [\n   { name: "Fern", light: "morning" },\n   { name: "Clover", light: "afternoon" },\n+  { name: "Moss", light: "morning" },\n ];\n \n export function welcome(plant: Plant): string {\n-  return `A little room for ${plant.name.toLowerCase()}.`;\n+  return `A small room for ${plant.name.toLowerCase()}.`;\n }\ndiff --git a/src/theme.css b/src/theme.css\ndeleted file mode 100644\nindex 1ba2d6e..0000000\n--- a/src/theme.css\n+++ /dev/null\n@@ -1,10 +0,0 @@\n-:root {\n-  --leaf: #7ba96c;\n-  --paper: #f6f1e7;\n-}\n-\n-.garden {\n-  display: grid;\n-  gap: 1rem;\n-  background: var(--paper);\n-}\ndiff --git a/src/notes.md b/src/notes.md\nnew file mode 100644\nindex 0000000..91db408\n--- /dev/null\n+++ b/src/notes.md\n@@ -0,0 +1,3 @@\n+# Notes\n+\n+Watering schedule for the new moss.\n';
const changesReply = {
  kind: "changes" as const,
  root: projectPath,
  branch: "main",
  files: [
    { path: "src/garden.ts", status: "modified" as const },
    { path: "src/theme.css", status: "deleted" as const },
    { path: "src/notes.md", status: "untracked" as const },
  ],
  patch: changesPatch,
  truncated: false,
};

/** The backend file methods' input, as the story's backend reads it. */
const fileMethodInput = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  path: z.string().optional(),
  recursive: z.boolean().optional(),
});

/** Native Agar capability implementations; all file bytes stay in this story. */
export function createInkcapFixture(
  scenario: InkcapScenario,
  computerId: string | null = scenario === "no-computer-selected"
    ? null
    : "inkcap-workbench",
  commandSink?: AppRoot["commands"],
  navigation: AppRoot["window"]["navigation"] = inertHostNavigation,
  /** The window's status bar; a story without a shell drops its items. */
  status: Pick<AppRoot["ui"], "reportStatus" | "onStatusAction"> = {
    reportStatus: () => Promise.resolve(),
    onStatusAction: () => () => undefined,
  },
) {
  const files = new Map<string, string>(
    scenario === "empty"
      ? []
      : scenario === "first-run"
        ? Object.entries(firstRunFiles)
        : Object.entries(samples),
  );
  // Folders the person made that hold no file yet.
  const folders = new Set<string>();
  const exists = (path: string) =>
    files.has(path) ||
    folders.has(path) ||
    [...files.keys(), ...folders].some((known) => known.startsWith(`${path}/`));
  /** Move a file or a folder with everything under it, as the Computer does. */
  /** What the Computer answers a move: where it went, or why not. */
  type MoveReply =
    | Readonly<{ error: "not_found" | "conflict" | "invalid" }>
    | Readonly<{ from: string; to: string }>;
  function moveEntry(from: string, to: string): MoveReply {
    if (!exists(from)) return { error: "not_found" };
    if (exists(to)) return { error: "conflict" };
    if (to.startsWith(`${from}/`)) return { error: "invalid" };
    for (const [path, contents] of Array.from(files)) {
      if (path !== from && !path.startsWith(`${from}/`)) continue;
      files.delete(path);
      files.set(`${to}${path.slice(from.length)}`, contents);
    }
    for (const path of Array.from(folders)) {
      if (path !== from && !path.startsWith(`${from}/`)) continue;
      folders.delete(path);
      folders.add(`${to}${path.slice(from.length)}`);
    }
    return { from, to };
  }
  if (
    scenario === "changes" ||
    scenario === "changes-error" ||
    scenario === "changes-timeout" ||
    scenario === "changes-failed" ||
    scenario === "changes-waking" ||
    scenario === "changes-denied"
  ) {
    files.set(
      `${projectPath}/src/garden.ts`,
      (files.get(`${projectPath}/src/garden.ts`) ?? "")
        .replace(
          '  { name: "Clover", light: "afternoon" },\n',
          '  { name: "Clover", light: "afternoon" },\n  { name: "Moss", light: "morning" },\n',
        )
        .replace("A little room for", "A small room for"),
    );
    files.delete(`${projectPath}/src/theme.css`);
    files.set(
      `${projectPath}/src/notes.md`,
      "# Notes\n\nWatering schedule for the new moss.\n",
    );
  }
  // More files than a search reads, and one it passes over for its size.
  if (scenario === "many-files") {
    files.set(`${projectPath}/archive.log`, "room\n".repeat(250_000));
    for (let day = 1; day <= 2_100; day += 1)
      files.set(
        `${projectPath}/logs/day-${String(day).padStart(4, "0")}.txt`,
        `Day ${String(day)}\n`,
      );
  }
  if (scenario === "paged-files") {
    files.clear();
    for (let index = 0; index < 600; index += 1)
      files.set(
        `${projectPath}/prints/generated-${String(index).padStart(4, "0")}-a-quiet-moss-garden-in-the-evening.${index % 2 === 0 ? "mp4" : "png"}`,
        "",
      );
  }
  if (scenario === "images") {
    files.set(
      `${projectPath}/sample.svg`,
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="green"/><script>parent.document.documentElement.dataset.inkcapSvgScript="executed";</script></svg>',
    );
    files.set(`${projectPath}/invalid.svg`, "This is not an SVG image.");
    files.set(`${projectPath}/${longImageName}`, sampleSvg);
  }
  if (scenario === "videos") {
    // Text `files` only tracks listing metadata here; the clip's real bytes
    // are binary and never pass through that string-keyed store.
    files.set(videoClipPath, "");
    files.set(oversizedVideoPath, "");
  }
  /** The browser proof intercepts this same-origin fetch with real clip
   * bytes; anything else (a manual Ladle run) keeps an empty placeholder. */
  async function videoClipBlob(): Promise<Blob> {
    try {
      const response = await fetch(videoFixtureUrl);
      return response.ok ? await response.blob() : new Blob([]);
    } catch {
      return new Blob([]);
    }
  }
  const handlers = new Map<string, AppCommandHandler>();
  const definitions = new Map<string, AppCommand>();
  /** Each command's live availability, read when its key is pressed. */
  const availabilities = new Map<string, () => WhistleAvailability>();
  const menuListeners = new Set<() => void>();
  const announceMenu = () => {
    for (const listener of menuListeners) listener();
  };
  const capabilities = createCapabilityRegistry();
  let beforeClose: (() => boolean | Promise<boolean>) | undefined;
  let denyWrites = scenario === "failed-save";
  // An attached machine is offline: every save is refused.
  let machineOffline = scenario === "offline-machine";
  // Single files a proof denies, so one save of several fails.
  const deniedPaths = new Set<string>();
  // The saving story holds every write open until the story's Finish save
  // button, so a proof acts while a save is in flight without racing a timer.
  let finishSave: () => void = () => undefined;
  const saveGate = new Promise<void>((resolve) => {
    finishSave = resolve;
  });
  const writeDelay = (): Promise<void> =>
    scenario === "saving"
      ? saveGate
      : new Promise<void>((resolve) => setTimeout(resolve, 350));
  const register: typeof capabilities.provide = (contract, value) => {
    if (
      scenario !== "unavailable" &&
      scenario !== "no-computer-selected" &&
      !(scenario === "readonly" && contract.id === computerWriteFile.id)
    )
      capabilities.provide(contract, value);
  };
  register(
    appStorage,
    createDraftStorage(
      scenario === "unsaved-draft" ? [leftDraft(computerId ?? "", files)] : [],
    ),
  );
  // The waking story's Computer does not answer its first read.
  let answered = false;
  // The denied story refuses Git changes until its permission is approved.
  let commandsGranted = scenario !== "changes-denied";
  register(appMethods, {
    call(method, json) {
      if (method === "moveFile" || method === "deleteFile") {
        const input = fileMethodInput.parse(JSON.parse(json));
        if (scenario === "failed-save")
          return Promise.resolve({ error: "not_granted" });
        if (method === "moveFile")
          return Promise.resolve(moveEntry(input.from ?? "", input.to ?? ""));
        const path = input.path ?? "";
        if (!exists(path)) return Promise.resolve({ error: "not_found" });
        if (!files.has(path) && input.recursive !== true)
          return Promise.resolve({ error: "invalid" });
        for (const known of [...files.keys(), ...folders])
          if (known === path || known.startsWith(`${path}/`)) {
            files.delete(known);
            folders.delete(known);
          }
        return Promise.resolve({ path });
      }
      if (method === "gitChanges")
        return scenario === "changes" ||
          (scenario === "changes-waking" && answered) ||
          (scenario === "changes-denied" && commandsGranted)
          ? Promise.resolve(changesReply)
          : scenario === "changes-empty"
            ? Promise.resolve({
                kind: "changes",
                root: projectPath,
                branch: "main",
                files: [],
                patch: "",
                truncated: false,
              })
            : scenario === "changes-waking"
              ? ((answered = true), Promise.resolve({ error: "unavailable" }))
              : scenario === "changes-error"
                ? Promise.resolve({ error: "unavailable" })
                : scenario === "changes-failed"
                  ? Promise.reject(
                      new AppError("The App's backend failed", {
                        code: "HOST_FAILURE",
                        retryable: true,
                        reason: "backend_error",
                        ref: "ref-changes-1",
                      }),
                    )
                  : scenario === "changes-timeout"
                    ? Promise.resolve({ error: "timeout" })
                    : scenario === "changes-denied"
                      ? Promise.resolve({ error: "not_granted" })
                      : Promise.resolve({ kind: "not_repository" });
      if (method !== "documents.opened" && method !== "documents.edited")
        return Promise.reject(new Error("Unused fixture method"));
      return scenario === "activity-error"
        ? Promise.reject(new Error("Controlled activity-recording failure"))
        : Promise.resolve({ recorded: true });
    },
  });
  const listingRequests: { path: string; offset: number }[] = [];
  const listingReplies: (() => void)[] = [];
  let listingsReleased = false;
  register(computerList, {
    list: async ({ path, offset, limit }) => {
      listingRequests.push({ path, offset });
      if (scenario === "paged-files" && offset > 0 && !listingsReleased)
        await new Promise<void>((resolve) => listingReplies.push(resolve));
      if (scenario === "tree-loading") return new Promise(() => undefined);
      if (scenario === "tree-error")
        return Promise.reject(
          new Error(
            "The Computer could not list /field-notes. Reconnect and retry.",
          ),
        );
      const prefix = `${path.replace(/\/$/, "")}/`;
      const entries = new Map<
        string,
        {
          name: string;
          type: "file" | "directory";
          size: number;
          modifiedAt: number;
        }
      >();
      for (const [name, contents] of [
        ...files,
        ...[...folders].map((folder) => [`${folder}/`, ""] as const),
      ]) {
        if (!name.startsWith(prefix) || name === prefix) continue;
        const relative = name.slice(prefix.length);
        const segment = relative.split("/")[0];
        if (segment === "") continue;
        entries.set(segment, {
          name: segment,
          type: relative.includes("/") ? "directory" : "file",
          size: contents.length,
          modifiedAt: 0,
        });
      }
      const listing = [...entries.values()];
      return Promise.resolve({
        path,
        entries: listing.slice(offset, offset + limit),
        nextOffset: offset + limit < listing.length ? offset + limit : null,
      });
    },
  });
  const reads: string[] = [];
  register(computerReadFile, {
    open: ({ path }) => {
      const savedCopy = scenario === "saved-copy" && !reads.includes(path);
      reads.push(path);
      return Promise.resolve(
        new RpcStub(
          new (class extends RpcTarget {
            async response() {
              if (scenario === "videos" && path === oversizedVideoPath)
                return Object.assign(
                  new Response(JSON.stringify({ error: "too_large" }), {
                    headers: { "content-type": "application/json" },
                    status: 413,
                  }),
                  {
                    [Symbol.dispose]() {
                      /* Story response owns no remote resource. */
                    },
                  },
                );
              if (scenario === "videos" && path === videoClipPath)
                return Object.assign(
                  new Response(await videoClipBlob(), {
                    headers: { "content-type": "application/octet-stream" },
                    status: 200,
                  }),
                  {
                    [Symbol.dispose]() {
                      /* Story response owns no remote resource. */
                    },
                  },
                );
              const content = files.get(path);
              return Object.assign(
                new Response(content ?? null, {
                  headers: {
                    "content-type": "application/octet-stream",
                    ...(savedCopy && { [computerSavedCopyHeader]: "1" }),
                  },
                  status:
                    scenario === "read-error"
                      ? 503
                      : content === undefined
                        ? 404
                        : 200,
                }),
                {
                  [Symbol.dispose]() {
                    /* Story response owns no remote resource. */
                  },
                },
              );
            }
            close() {
              /* Native stub lifetime only. */
            }
          })(),
        ),
      );
    },
  });
  // What a real host's read-only folder answers.
  const readOnlyFolder = () =>
    machineOffline
      ? new AppError("Computer operation refused", {
          code: "COMPUTER_MACHINE_UNREACHABLE",
          retryable: false,
        })
      : new AppError("Computer operation refused", {
          code: "FILE_READ_ONLY",
          retryable: false,
        });
  function openWrite(path: string, exclusive: boolean) {
    return new RpcStub(
      new (class extends RpcTarget {
        async write(content: ReadableStream<Uint8Array>) {
          const text = await new Response(content).text();
          await writeDelay();
          if (denyWrites || machineOffline || deniedPaths.has(path))
            throw readOnlyFolder();
          if (exclusive && exists(path))
            throw new AppError("Computer operation refused", {
              code: "FILE_EXISTS",
              retryable: false,
            });
          files.set(path, text);
        }
        close() {
          /* File content is retained by the story, not the handle. */
        }
      })(),
    );
  }
  register(computerWriteFile, {
    replace: async ({ path, expectedContent, content }) => {
      await writeDelay();
      if (denyWrites || machineOffline || deniedPaths.has(path))
        throw readOnlyFolder();
      if (files.get(path) !== expectedContent) return { kind: "conflict" };
      files.set(path, content);
      return {
        kind: "replaced",
        path,
        bytes: new TextEncoder().encode(content).byteLength,
      };
    },
    mkdir: ({ path }) => {
      folders.add(path.replace(/\/+$/u, ""));
      return Promise.resolve();
    },
    open: ({ path }) => Promise.resolve(openWrite(path, false)),
    create: ({ path }) => Promise.resolve(openWrite(path, true)),
  });
  const context: ReturnType<AppRoot["context"]["get"]> = {
    computerId,
    focus: { editing: false, surface: null },
    openRequest: null,
    visibility: "visible",
  };
  const downloads: (
    | { kind: "saveFile"; name: string; text: string }
    | { kind: "downloadFile"; path: string }
  )[] = [];
  const app: AppRoot = {
    notices: createNoticeCenter(),
    capabilities,
    commands: {
      register: async (command, handler, availability) => {
        handlers.set(command.id, handler);
        definitions.set(command.id, command);
        if (availability === undefined) availabilities.delete(command.id);
        else availabilities.set(command.id, availability);
        announceMenu();
        const release = await commandSink?.register(
          command,
          handler,
          availability,
        );
        return () => {
          handlers.delete(command.id);
          if (availabilities.get(command.id) === availability)
            availabilities.delete(command.id);
          if (definitions.get(command.id) === command)
            definitions.delete(command.id);
          announceMenu();
          release?.();
        };
      },
    },
    context: {
      get: () => context,
      subscribe: () => () => undefined,
    },
    lifecycle: { get: () => "connected", subscribe: () => () => undefined },
    theme: { get: () => "latte", subscribe: () => () => undefined },
    identity: {
      appId: "inkcap",
      releaseId: "workbench",
      surfaceId: "inkcap-workbench",
    },
    window: {
      navigation,
      onRecoverUnsavedText: () => () => undefined,
      onBeforeClose: (handler) => {
        beforeClose = handler;
        return () => {
          beforeClose = undefined;
        };
      },
    },
    ui: {
      clearNotice: () => Promise.resolve(),
      onNoticeAction: () => () => undefined,
      openNavigation: () => Promise.resolve(),
      reportStatus: status.reportStatus,
      onStatusAction: status.onStatusAction,
      requestAppPermissions: () => {
        if (scenario !== "changes-denied")
          return Promise.resolve("declined" as const);
        commandsGranted = true;
        return Promise.resolve("granted" as const);
      },
      openTeamBilling: () => Promise.resolve(),
      requestComputerChoice: () => Promise.reject(new Error("No picker")),
      // The browser door: a download is kept here for proofs to read.
      requestBrowserAction: (action) => {
        if (action.kind === "downloadFile") downloads.push(action);
        else if (action.kind === "saveFile")
          downloads.push({
            kind: "saveFile",
            name: action.name,
            text: new TextDecoder().decode(action.bytes),
          });
        else throw new Error("Unexpected browser action");
        return Promise.resolve({ kind: "saved" as const });
      },
      openSetup: () => Promise.resolve("unavailable"),
      openDesktopSettings: () => Promise.resolve(),
      reportAgentSessionSelection: () => Promise.resolve(),
      notify: (notice) => {
        const { message, tone } = legacyToastFor(notice);
        // The real host picks the Caps status dot from the tone.
        if (tone === undefined) toast(message);
        else toast[tone](message);
        return Promise.resolve();
      },
    },
    dispose() {
      /* Story state is released on unmount. */
    },
  };
  return {
    connection: { app },
    computerId,
    files,
    finishSave: () => {
      finishSave();
    },
    allowWrites() {
      denyWrites = false;
      machineOffline = false;
      deniedPaths.clear();
    },
    denyWrite(path: string) {
      deniedPaths.add(path);
    },
    requestClose: () => beforeClose?.(),
    /**
     * Stand in for Agar's App key layer when no host is attached: run the
     * registered commands' `mod+` chords, as the iframe bridge does.
     */
    installKeys(root: HTMLElement): () => void {
      // After the leader (Ctrl/Cmd+K) the next key names a `<leader>x` binding.
      let leader = false;
      const onKeyDown = (event: KeyboardEvent) => {
        if (["Control", "Meta", "Shift", "Alt"].includes(event.key)) return;
        const modded = (event.ctrlKey || event.metaKey) && !event.altKey;
        if (modded && event.key.toLowerCase() === "k") {
          event.preventDefault();
          event.stopPropagation();
          leader = true;
          return;
        }
        const afterLeader = leader;
        leader = false;
        if (!afterLeader && !modded) return;
        const chord = afterLeader
          ? `<leader>${event.key.toLowerCase()}`
          : `mod+${event.shiftKey ? "shift+" : ""}${event.key.toLowerCase()}`;
        for (const [id, command] of definitions) {
          if (!command.projections?.bindings?.values.includes(chord)) continue;
          // The host's key layer owns a bound chord; nothing else sees it.
          event.preventDefault();
          event.stopPropagation();
          // Read availability now, as the iframe bridge does: the registered
          // snapshot lags an edit made just before the key.
          const now = availabilities.get(id)?.() ?? command.availability;
          if (now?.status === "unavailable") return;
          void handlers.get(id)?.({
            origin: "keyboard",
            signal: new AbortController().signal,
          });
          return;
        }
      };
      root.addEventListener("keydown", onKeyDown, { capture: true });
      return () => {
        root.removeEventListener("keydown", onKeyDown, { capture: true });
      };
    },
    /** Browser handoffs, oldest first; saved files carry a path, never bytes. */
    downloads: () => [...downloads],
    listingRequests: () => [...listingRequests],
    finishListings: () => {
      listingsReleased = true;
      for (const reply of listingReplies.splice(0)) reply();
    },
    /** Every file read asked for, in order. */
    reads: (): readonly string[] => reads,
    /** Stand in for the host's command palette: run any command by id. */
    async runCommand(id: string) {
      const command = definitions.get(id);
      if (!command) throw new Error(`No command ${id} is registered.`);
      if (command.availability?.status === "unavailable")
        throw new Error(command.availability.reason);
      await handlers.get(id)?.({
        origin: "palette",
        signal: new AbortController().signal,
      });
    },
    /**
     * Stand in for the host's File menu: the registered commands that project
     * a menu item, in order, with the availability each one reports.
     */
    fileMenu() {
      return [...definitions.values()]
        .filter((command) => command.projections?.menu !== undefined)
        .sort(
          (a, b) =>
            (a.projections?.menu?.order ?? 0) -
            (b.projections?.menu?.order ?? 0),
        )
        .map((command) => ({
          id: command.id,
          title: command.title,
          enabled: command.availability?.status !== "unavailable",
        }));
    },
    onFileMenuChange(listener: () => void): () => void {
      menuListeners.add(listener);
      return () => {
        menuListeners.delete(listener);
      };
    },
    async runMenuItem(id: string) {
      const command = definitions.get(id);
      if (command?.availability?.status === "unavailable") return;
      await handlers.get(id)?.({
        origin: "menu",
        signal: new AbortController().signal,
      });
    },
    async open(path: string) {
      const handler = handlers.get("open-file");
      if (!handler)
        throw new Error("Inkcap's open-file command is not registered.");
      await handler({
        origin: "programmatic",
        arguments: { computerId, path },
        signal: new AbortController().signal,
      });
    },
  };
}
