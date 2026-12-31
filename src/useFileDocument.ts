import type { AppBrowserActionRefusal } from "@fungi.computer/agar";
import { AppError } from "@fungi.computer/agar/errors";
import {
  noticeLine,
  typedFailureNotice,
  type NoticeInput,
} from "@fungi.computer/agar/notices";
import { useEffect, useRef, useState } from "react";
import { acknowledgeSave, editDraft, isDirty } from "./draft.js";
import { FileSaveRefused, type CurrentText } from "./file-source.js";

/** `changed`: the file is no longer the one these edits were made to. */
export type RestoredText = Readonly<{ contents: string; changed: boolean }>;

export type DocumentTarget = {
  revision: number;
  closed: boolean;
  dirty: boolean;
  saving: boolean;
};

const downloadReasons = {
  "no-user-gesture": "Click Download while Inkcap is in focus.",
  "too-large":
    "Saving prepared bytes supports up to 32 MiB. Save the file on your Computer, then use its Download action.",
  "invalid-request": "The host could not read the download request.",
  unavailable: "This host does not support downloads.",
  denied: "The download was not allowed.",
  busy: "The host is busy with another request.",
} satisfies Record<AppBrowserActionRefusal["reason"], string>;

/** Only the host's closed refusal reasons are safe to show. */
export class DownloadRefused extends Error {
  constructor(reason: AppBrowserActionRefusal["reason"]) {
    super(downloadReasons[reason]);
  }
}

const kept = "Your edits are still here.";

/** A failed save as a notice: what failed is the title, why is the cause. */
function documentFailure(what: string, cause: unknown): NoticeInput {
  return typedFailureNotice(what, cause, { after: kept, reach: "desktop" });
}

function saveFailure(
  name: string,
  local: boolean,
  cause: unknown,
): NoticeInput {
  const what = local ? `Couldn't download ${name}` : `Couldn't save ${name}`;
  return cause instanceof DownloadRefused || cause instanceof FileSaveRefused
    ? {
        tone: "error",
        title: what,
        cause: `${cause.message} ${kept}`,
        reach: "desktop",
      }
    : documentFailure(what, cause);
}

function leafOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

/** Where Save As landed, or that something already has the name. */
export type SaveAsAnswer =
  Readonly<{ kind: "saved"; path: string }> | Readonly<{ kind: "exists" }>;
/** Writes a file under another name; only `replace` may overwrite one. */
export type SaveAsWrite = (
  path: string,
  contents: string,
  replace: boolean,
) => Promise<SaveAsAnswer>;
/** `exists` wrote nothing and waits for a Replace; `failed` was announced. */
export type SaveAsOutcome = "saved" | "exists" | "failed";

export function useFileDocument({
  path,
  initial,
  local,
  onSaveAs,
  onPathChange,
  onStatus,
  onFailure,
  write,
  overwrite,
  readCurrent,
  target,
  syncConflict = false,
  restored,
}: {
  path: string;
  initial: string;
  local: boolean;
  onSaveAs?: SaveAsWrite;
  onPathChange?: (path: string) => void;
  onStatus: (dirty: boolean, saving: boolean) => void;
  /** Told a fixed sentence when a save or conflict action fails; the host toasts it. */
  onFailure: (failure: NoticeInput) => void;
  write: (contents: string, expectedContent: string) => Promise<void>;
  overwrite: (contents: string) => Promise<void>;
  readCurrent: () => Promise<CurrentText>;
  target?: DocumentTarget;
  syncConflict?: boolean;
  /** Unsaved text brought back over `initial`, the file as it reads now. */
  restored?: RestoredText;
}) {
  const draft = useRef({
    saved: initial,
    contents: restored?.contents ?? initial,
  });
  const currentPath = useRef(path);
  // The Explorer renamed or moved this file: the document follows it.
  const givenPath = useRef(path);
  if (givenPath.current !== path) {
    givenPath.current = path;
    currentPath.current = path;
  }
  const writeRef = useRef(write);
  const overwriteRef = useRef(overwrite);
  const readRef = useRef(readCurrent);
  const saveAsRef = useRef(onSaveAs);
  const pathChangeRef = useRef(onPathChange);
  const statusRef = useRef(onStatus);
  const failureRef = useRef(onFailure);
  const targetRef = useRef(target);
  writeRef.current = write;
  overwriteRef.current = overwrite;
  readRef.current = readCurrent;
  saveAsRef.current = onSaveAs;
  pathChangeRef.current = onPathChange;
  statusRef.current = onStatus;
  failureRef.current = onFailure;
  targetRef.current = target;

  const [dirty, setDirty] = useState(false);
  const [contents, setContents] = useState(restored?.contents ?? initial);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(restored?.changed ?? false);
  const conflicting = useRef(restored?.changed ?? false);
  const externalConflict = useRef(syncConflict);
  externalConflict.current = syncConflict;
  function markConflict(value: boolean): void {
    conflicting.current = value;
    setConflict(value);
  }
  const [comparison, setComparison] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [imageError, setImageError] = useState(false);
  const busy = useRef(false);
  const reported = useRef({ dirty: false, saving: false });

  function report(nextDirty: boolean, nextSaving: boolean): void {
    setDirty(nextDirty);
    setSaving(nextSaving);
    const currentTarget = targetRef.current;
    if (currentTarget) {
      currentTarget.revision += 1;
      currentTarget.dirty = nextDirty;
      currentTarget.saving = nextSaving;
    }
    if (
      reported.current.dirty !== nextDirty ||
      reported.current.saving !== nextSaving
    ) {
      reported.current = { dirty: nextDirty, saving: nextSaving };
      statusRef.current(nextDirty, nextSaving);
    }
  }

  // Restored text is unsaved from the start; tell the workbench once.
  useEffect(() => {
    if (restored) report(isDirty(draft.current) || conflicting.current, false);
  }, []);

  function edit(contents: string): void {
    draft.current = editDraft(draft.current, contents);
    // The editor keeps its live contents without using workbench status updates
    // to rerender the tree and every sibling tab on each keystroke.
    setContents(contents);
    report(
      isDirty(draft.current) || conflicting.current,
      reported.current.saving,
    );
  }

  /**
   * Save writes the file. A failure is announced to the host unless the caller
   * owns the close request and reports it, so each failure has one place.
   */
  async function save({
    announce = true,
  }: { announce?: boolean } = {}): Promise<boolean> {
    if (busy.current || conflict || externalConflict.current) return false;
    // Save stays available while typing, before the host receives dirty status.
    // An already saved document is a successful no-op.
    if (!isDirty(draft.current)) return true;
    busy.current = true;
    report(true, true);
    const written = draft.current.contents;
    try {
      await writeRef.current(written, draft.current.saved);
      draft.current = acknowledgeSave(draft.current, written);
      report(isDirty(draft.current) || conflicting.current, true);
      return true;
    } catch (cause) {
      if (cause instanceof AppError && cause.code === "CANCELLED") return false;
      if (cause instanceof AppError && cause.code === "CONFLICT") {
        markConflict(true);
        setComparison(null);
        return false;
      }
      console.error("Inkcap save failed", cause);

      const failure = saveFailure(leafOf(currentPath.current), local, cause);
      if (announce) failureRef.current(failure);
      throw new Error(noticeLine(failure), { cause });
    } finally {
      busy.current = false;
      report(isDirty(draft.current) || conflicting.current, false);
    }
  }

  async function keepMine(): Promise<boolean> {
    if ((!conflict && !externalConflict.current) || busy.current) return false;
    busy.current = true;
    report(true, true);
    const written = draft.current.contents;
    try {
      await overwriteRef.current(written);
      draft.current = acknowledgeSave(draft.current, written);
      markConflict(false);
      setComparison(null);
      return true;
    } catch (cause) {
      if (cause instanceof AppError && cause.code === "CANCELLED") return false;
      console.error("Inkcap explicit overwrite failed", cause);
      failureRef.current(
        documentFailure(
          `Couldn't replace ${leafOf(currentPath.current)}`,
          cause,
        ),
      );
      return false;
    } finally {
      busy.current = false;
      report(isDirty(draft.current) || conflicting.current, false);
    }
  }

  async function readConflict(reload: boolean): Promise<boolean> {
    if ((!conflict && !externalConflict.current) || busy.current) return false;
    busy.current = true;
    setResolving(true);
    const revision = targetRef.current?.revision;
    const before = draft.current.contents;
    const typed = () =>
      draft.current.contents !== before ||
      targetRef.current?.revision !== revision;
    let reading = true;
    try {
      const theirs = await readRef.current();
      reading = false;
      if (targetRef.current?.closed) return false;
      if (!reload) {
        setComparison(theirs.contents);
        return true;
      }
      if (typed()) {
        failureRef.current({
          tone: "error",
          title: `Couldn't reload ${leafOf(currentPath.current)}`,
          cause: `You kept typing. ${kept}`,
          reach: "desktop",
        });
        return false;
      }
      await theirs.adopt?.();
      if (targetRef.current?.closed) return false;
      // Typing while the saved copy went stays on screen, as an unsaved edit.
      const newer = typed();
      draft.current = {
        saved: theirs.contents,
        contents: newer ? draft.current.contents : theirs.contents,
      };
      markConflict(false);
      setComparison(null);
      if (!newer) {
        setContents(theirs.contents);
        setReloadVersion((version) => version + 1);
      }
      report(newer, false);
      return true;
    } catch (cause) {
      console.error("Inkcap conflict read failed", cause);
      const action = reading ? "read" : "reload";
      failureRef.current(
        documentFailure(
          `Couldn't ${action} ${leafOf(currentPath.current)}`,
          cause,
        ),
      );
      return false;
    } finally {
      busy.current = false;
      setResolving(false);
    }
  }

  async function saveAs(
    nextPath: string,
    replace: boolean,
  ): Promise<SaveAsOutcome> {
    const normalizedPath = nextPath.trim();
    if (!local && normalizedPath === currentPath.current) {
      try {
        return (await save()) ? "saved" : "failed";
      } catch (cause) {
        console.error("Inkcap could not save to the current path", cause);
        return "failed";
      }
    }
    if (!normalizedPath || normalizedPath.endsWith("/") || busy.current)
      return "failed";
    busy.current = true;
    report(true, true);
    const written = draft.current.contents;
    try {
      if (!saveAsRef.current) throw new Error("Save As is unavailable");
      const answer = await saveAsRef.current(normalizedPath, written, replace);
      if (answer.kind === "exists") return "exists";
      const acceptedPath = answer.path;
      draft.current = acknowledgeSave(draft.current, written);
      currentPath.current = acceptedPath;
      markConflict(false);
      setComparison(null);
      pathChangeRef.current?.(acceptedPath);
      report(isDirty(draft.current) || conflicting.current, true);
      return "saved";
    } catch (cause) {
      if (cause instanceof AppError && cause.code === "CANCELLED")
        return "failed";
      console.error("Inkcap save failed", cause);

      failureRef.current(saveFailure(leafOf(normalizedPath), local, cause));
      return "failed";
    } finally {
      busy.current = false;
      report(isDirty(draft.current) || conflicting.current, false);
    }
  }

  return {
    currentPath: currentPath.current,
    contents,
    /** The file's text as last read or saved: what unsaved edits are against. */
    savedContents: draft.current.saved,
    /** The text on screen now, whether or not it is saved. */
    text: () => draft.current.contents,
    inConflict: () => conflicting.current || externalConflict.current,
    dirty,
    saving,
    conflict: conflict || syncConflict,
    comparison,
    resolving,
    reloadVersion,
    keepMine,
    compare: () => readConflict(false),
    reloadTheirs: () => readConflict(true),
    closeComparison: () => {
      setComparison(null);
    },
    imageError,
    setImageError,
    edit,
    save,
    saveAs,
  };
}
