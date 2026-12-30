import { DownloadRefused } from "./useFileDocument.js";
import { failureMessage } from "@fungi.computer/agar/errors";
import { documentIdentitySchema } from "./document-activity-contract.js";
import * as Redacted from "effect/Redacted";
import { recordDocumentActivity } from "./document-activity.js";
import {
  useAppContext,
  useComputerId,
  useHostNavigation,
  useStore,
} from "@fungi.computer/agar/react";
import { queryKeys } from "@fungi.computer/agar/query";
import { useQueryClient } from "@tanstack/react-query";
import type { AppRoot } from "@fungi.computer/agar";
import { AppError } from "@fungi.computer/agar/errors";
import { readFilesLocation } from "@fungi.computer/agar/roles/files";
import {
  computerList,
  type ComputerFileReplacementInput,
  replaceComputerFileIfUnchanged,
} from "@fungi.computer/agar/computer";
import { useCallback, useEffect, useRef, useState } from "react";
import { createTabHistory, visitTab, withoutTab } from "./tab-history.js";
import { useInkcapCommands } from "./commands.js";
import type { InkcapFileAction, InkcapTabAction } from "./command-catalog.js";
import type { InkcapOpenFileInput, InkcapSaveBinding } from "./commands.js";
import type { TreeRequest } from "./InkcapFileTree.js";
import { movedPath, type TreeMove } from "./useInkcapTreeModel.js";
import { saveAllFiles } from "./save-all.js";
import {
  copyText,
  createTextFile,
  entryName,
  FileOperationError,
  relativePath,
  writeTextFile,
} from "./file-operations.js";
import { downloadFile } from "./file-transfer.js";
import { computerWriteFile } from "@fungi.computer/agar/computer";
import { readOpenedFile } from "./open-file.js";
import { computerHomePath } from "./computer-home.js";
import { binaryPreviewKind, type OpenTarget } from "./read-for-open.js";
import { InkcapView, type InkcapViewModel } from "./InkcapView.js";
import type { OpenedFile } from "./open-file.js";
import type { InkcapFileSource } from "./file-source.js";
import { messageNotice, type NoticeInput } from "@fungi.computer/agar/notices";
import { textVersion, type StoredDraft } from "./draft-backup.js";
import { useDraftOffer } from "./use-draft-offer.js";
import type { RestoredText } from "./useFileDocument.js";
import { repositoryFileLimitLabel } from "./file-source.js";

export type InkcapContext = {
  computerId: string | null;
  computerName: string | null;
  projectPath: string;
};
export type Connection = {
  app: AppRoot;
  source?: InkcapFileSource;
};
export type InkcapFileOperations = Readonly<{
  read: (
    app: AppRoot,
    path: string,
    signal: AbortSignal,
    target?: OpenTarget,
  ) => Promise<OpenedFile>;
  replace: (
    app: AppRoot,
    input: ComputerFileReplacementInput,
    signal: AbortSignal,
  ) => Promise<void>;
  write: (
    app: AppRoot,
    path: string,
    contents: string,
    signal: AbortSignal,
  ) => Promise<void>;
  /** Write a new file; `exists` means something has that name and was kept. */
  create: (
    app: AppRoot,
    path: string,
    contents: string,
    signal: AbortSignal,
  ) => Promise<"created" | "exists">;
}>;
export type Tab = {
  tabKey: number;
  path: string;
  initial: string;
  dirty: boolean;
  target: OpenTarget & { dirty: boolean; saving: boolean };
  connection: Connection | null;
  computerId: string | null;
  previewUrl?: string;
  previewKind?: "image" | "video";
  /** Its file was deleted here with edits unsaved; the Explorer can't show it. */
  deleted?: boolean;
  /** Read while its Computer could not be asked: it may hold a newer file. */
  savedCopy?: boolean;
  /** Unsaved text brought back into this tab. */
  restored?: RestoredText;
};
/** Where a draft's file lives, as its backup names it. */
function draftSource(
  connection: Connection | null,
  computerId: string | null,
): string {
  if (connection === null) return "draft";
  return connection.source?.kind === "repository"
    ? `repo:${connection.source.id}`
    : `computer:${computerId ?? ""}`;
}
type PendingFileOpen = {
  promise: Promise<void>;
  tabKey?: number;
};

/**
 * The connected Computer's name. An explicit handoff names its own Computer;
 * otherwise the host's App context names the Computer this window is on.
 */
export function windowComputerName(
  handoff: Pick<InkcapContext, "computerId" | "computerName">,
  computerId: string | null,
  hostName: string | null,
): string | null {
  if (computerId === null) return null;
  if (handoff.computerId === computerId && handoff.computerName !== null)
    return handoff.computerName;
  return hostName;
}

const defaultContext: InkcapContext = {
  computerId: null,
  computerName: null,
  projectPath: computerHomePath,
};

function conflictBeforeClose(path: string): string {
  return `${entryName(path)} changed since you opened it. Choose Keep mine, Reload theirs or Compare, then close it.`;
}

const liveFileOperations: InkcapFileOperations = {
  read: (app, path, signal, target) =>
    readOpenedFile(app, path, signal, target),
  replace: async (app, input, signal) => {
    await replaceComputerFileIfUnchanged(app.capabilities, input, { signal });
  },
  create: createTextFile,
  write: writeTextFile,
};

function isConnectionUsable(connection: Connection): boolean {
  const state = connection.app.lifecycle.get();
  return (
    state !== "disposing" && state !== "disposed" && state !== "disconnected"
  );
}

function canApplyRead(
  signal: AbortSignal,
  selected: Connection,
  replaceKey: number | undefined,
  current: Connection | null,
  computerId: string | null,
): boolean {
  return (
    !signal.aborted &&
    isConnectionUsable(selected) &&
    (selected.source?.kind === "repository" ||
      selected.app.context.get().computerId === computerId) &&
    (replaceKey !== undefined || current === selected)
  );
}

function selectOpenTarget(
  path: string,
  replaceKey: number | undefined,
  tabs: readonly Tab[],
  current: Connection | null,
): {
  selected: Connection;
  replacement: Tab | undefined;
  existing: Tab | undefined;
} | null {
  const replacement =
    replaceKey === undefined
      ? undefined
      : tabs.find((tab) => tab.tabKey === replaceKey);
  const selected = replacement?.connection ?? current;
  if (!selected || !isConnectionUsable(selected)) return null;
  const computerId =
    selected.source?.kind === "repository"
      ? null
      : selected.app.context.get().computerId;
  if (
    replacement &&
    selected.source?.kind !== "repository" &&
    replacement.computerId !== computerId
  )
    return null;
  const existing = tabs.find(
    (tab) =>
      tab.path === path &&
      tab.connection === selected &&
      tab.computerId === computerId,
  );
  if (replaceKey !== undefined && !replacement) return null;
  return { selected, replacement, existing };
}

function applyOpenedFile(
  result: OpenedFile,
  path: string,
  selected: Connection,
  replacement: Tab | undefined,
  revision: number | undefined,
  replaceKey: number | undefined,
  report: (message: string) => void,
  removeReplacement: (tab: Tab | undefined, key: number) => void,
  add: (
    path: string,
    initial: string,
    connection: Connection,
    savedCopy: boolean,
    previewUrl?: string,
    previewKind?: "image" | "video",
  ) => void,
): void {
  const error = openedFileError(result, path, replacement, revision);
  if (error) {
    report(error);
    return;
  }
  if (replaceKey !== undefined) removeReplacement(replacement, replaceKey);
  if (result.kind === "image" || result.kind === "video")
    add(
      path,
      "",
      selected,
      result.savedCopy === true,
      URL.createObjectURL(result.blob),
      result.kind,
    );
  if (result.kind === "text")
    add(path, result.contents, selected, result.savedCopy === true);
}

/** The tab moved on while it was read: typed in, or closed. */
function superseded(
  result: OpenedFile,
  replacement: Tab | undefined,
  revision: number | undefined,
): boolean {
  return (
    result.kind === "changed" ||
    result.kind === "closed" ||
    (replacement !== undefined &&
      (replacement.target.closed || replacement.target.revision !== revision))
  );
}

function openedFileError(
  result: OpenedFile,
  path: string,
  replacement: Tab | undefined,
  revision: number | undefined,
): string | undefined {
  if (result.kind === "changed" || result.kind === "closed") {
    return result.kind === "changed"
      ? "Reopen cancelled because this tab changed during the read. Your edits remain open."
      : "Reopen cancelled because this tab was closed.";
  }
  const replacementChanged =
    replacement !== undefined && replacement.target.revision !== revision;
  if (replacement?.target.closed || replacementChanged) {
    return replacementChanged
      ? "Reopen cancelled because this tab changed during the read. Your edits remain open."
      : "Reopen cancelled because this tab was closed.";
  }
  if (result.kind === "invalid-text") {
    return `The file ${path} is not valid UTF-8 text. Existing edits remain open.`;
  }
  return undefined;
}

export function useInkcapWorkbench({
  connection,
  context = defaultContext,
  files = liveFileOperations,
}: {
  connection: Connection | null;
  context?: InkcapContext;
  files?: InkcapFileOperations;
}) {
  const queryClient = useQueryClient();
  function sourceFor(selected: Connection): InkcapFileSource {
    return (
      selected.source ?? {
        kind: "computer",
        id: selected.app.context.get().computerId ?? "",
        label: "Computer",
        read: (path, signal, target) =>
          files.read(selected.app, path, signal, target),
        replace: (path, content, expectedContent, signal) =>
          files.replace(
            selected.app,
            { path, content, expectedContent },
            signal,
          ),
        write: (path, contents, signal) =>
          files.write(selected.app, path, contents, signal),
        create: (path, contents, signal) =>
          files.create(selected.app, path, contents, signal),
      }
    );
  }
  const computerId = useComputerId(connection?.app);
  const hostContext = useAppContext(connection?.app);
  const openRequest = hostContext?.openRequest;
  const receivedRequests = useRef(new Set<string>());
  const selectedContext = connection
    ? {
        ...context,
        computerId,
        computerName: windowComputerName(
          context,
          computerId,
          hostContext?.computerName ?? null,
        ),
      }
    : context;
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [history, setHistory] = useState(createTabHistory);
  const {
    current: active,
    canGoBack,
    canGoForward,
  } = useStore(history) ?? history.get();
  // Closing a tab swaps the history, so late callers read the live one.
  const historyRef = useRef(history);
  historyRef.current = history;
  useHostNavigation(connection?.app.window.navigation, {
    canGoBack,
    canGoForward,
    onBack: () => historyRef.current.back(),
    onForward: () => historyRef.current.forward(),
  });
  const activate = useCallback((key: number) => {
    visitTab(historyRef.current, key);
  }, []);
  const [closing, setClosing] = useState<number | null>(null);
  const [windowClosing, setWindowClosing] = useState(false);
  const [windowCloseSaving, setWindowCloseSaving] = useState(false);
  const [downloadedFile, setDownloadedFile] = useState<{
    tabKey: number;
    name: string;
  } | null>(null);
  const tabsRef = useRef<Tab[]>([]);
  const sequence = useRef(0);
  const reads = useRef(new Set<AbortController>());
  const opening = useRef(new Map<string, PendingFileOpen>());
  const current = useRef(connection);
  const activeRef = useRef<number | null>(null);
  const saveBindings = useRef(new Map<number, InkcapSaveBinding>());
  const [, setSaveBindingRevision] = useState(0);
  const openFileRef = useRef<(input: InkcapOpenFileInput) => Promise<void>>(
    () =>
      Promise.reject(
        new Error("Inkcap is not ready to open a handed-off file."),
      ),
  );
  const windowClosePending = useRef<{
    promise: Promise<boolean>;
    resolve: (accepted: boolean) => void;
  } | null>(null);
  activeRef.current = active;

  useEffect(() => {
    current.current = connection;
    const unsubscribe = connection?.app.lifecycle.subscribe((state) => {
      if (
        state === "disposing" ||
        state === "disposed" ||
        state === "disconnected"
      ) {
        if (current.current === connection) current.current = null;
      }
    });
    return () => unsubscribe?.();
  }, [connection, computerId]);

  useEffect(
    () => () => {
      windowClosePending.current?.resolve(false);
      windowClosePending.current = null;
      current.current = null;
      saveBindings.current.clear();
      for (const reader of reads.current) reader.abort();
      reads.current.clear();
    },
    [],
  );

  const reportFailure = useCallback(
    (failure: NoticeInput): void => {
      const app = current.current?.app ?? connection?.app;
      if (!app) {
        console.error("Inkcap action failed without an App host", failure);
        return;
      }
      void app.ui.notify(failure).catch((cause: unknown) => {
        console.error("Inkcap failure toast failed", cause);
      });
    },
    [connection],
  );
  const report = useCallback(
    (message: string): void => {
      reportFailure(messageNotice(message, "error", { reach: "desktop" }));
    },
    [reportFailure],
  );

  const notifySuccess = (message: string): void => {
    void current.current?.app.ui
      .notify(messageNotice(message, "success", { reach: "desktop" }))
      .catch((cause: unknown) => {
        console.error("Inkcap toast failed", cause);
      });
  };

  const {
    backup,
    offered,
    settle: settleDraft,
    postpone: postponeDraft,
    askAgain,
  } = useDraftOffer(
    connection?.app,
    connection === null ? null : draftSource(connection, computerId),
    reportFailure,
  );
  const [restoring, setRestoring] = useState(false);

  /** Files closed this session, newest last, for Reopen Closed Editor. */
  const [closedFiles, setClosedFiles] = useState<
    readonly Readonly<{ path: string; computerId: string }>[]
  >([]);
  /** Open tabs and closed files follow what the Explorer moved or renamed. */
  const followMoves = useCallback(
    (moves: readonly TreeMove[]) => {
      const selected = current.current;
      setTabs((items) =>
        items.map((tab) => {
          if (tab.connection !== selected || tab.computerId !== computerId)
            return tab;
          const path = movedPath(tab.path, moves);
          return path === tab.path ? tab : { ...tab, path };
        }),
      );
      setClosedFiles((items) =>
        items.map((item) =>
          item.computerId === computerId
            ? { ...item, path: movedPath(item.path, moves) }
            : item,
        ),
      );
    },
    [computerId],
  );
  /** Tabs of a deleted file or folder close, unless they hold unsaved edits. */
  const followDelete = useCallback(
    (path: string) => {
      const selected = current.current;
      setClosedFiles((items) =>
        items.filter(
          (item) =>
            item.computerId !== computerId ||
            (item.path !== path && !item.path.startsWith(`${path}/`)),
        ),
      );
      for (const tab of tabsRef.current)
        if (
          tab.connection === selected &&
          tab.computerId === computerId &&
          (tab.path === path || tab.path.startsWith(`${path}/`))
        ) {
          if (tab.target.dirty || tab.target.saving) {
            setTabs((items) =>
              items.map((item) =>
                item.tabKey === tab.tabKey ? { ...item, deleted: true } : item,
              ),
            );
            continue;
          }
          tab.target.closed = true;
          if (tab.previewUrl) URL.revokeObjectURL(tab.previewUrl);
          setTabs((items) =>
            items.filter((item) => item.tabKey !== tab.tabKey),
          );
          setHistory((items) => withoutTab(items, tab.tabKey));
        }
    },
    [computerId],
  );

  tabsRef.current = tabs;
  useEffect(() => {
    // Keep a completed read joined until React has committed its new tab.
    for (const [key, pending] of opening.current) {
      if (tabs.some((tab) => tab.tabKey === pending.tabKey))
        opening.current.delete(key);
    }
  }, [tabs]);
  useEffect(
    () => () => {
      for (const tab of tabsRef.current)
        if (tab.previewUrl) URL.revokeObjectURL(tab.previewUrl);
    },
    [],
  );

  const add = useCallback(
    (
      path: string,
      initial: string,
      selected: Connection | null,
      previewUrl?: string,
      previewKind?: "image" | "video",
      focus = true,
      savedCopy = false,
      restored?: RestoredText,
    ) => {
      const tabKey = ++sequence.current;
      const computerId =
        selected?.source?.kind === "repository"
          ? null
          : (selected?.app.context.get().computerId ?? null);
      setTabs((existing) => [
        ...existing,
        {
          tabKey,
          path,
          initial,
          connection: selected,
          computerId,
          previewUrl,
          previewKind,
          savedCopy,
          restored,
          dirty: false,
          target: { revision: 0, closed: false, dirty: false, saving: false },
        },
      ]);
      askAgain(draftSource(selected, computerId), path);
      if (focus) activate(tabKey);
      return tabKey;
    },
    [activate, askAgain],
  );
  const newDraft = useCallback(() => {
    add(`Untitled ${String(sequence.current + 1)}`, "", null);
  }, [add]);
  const focusedSave = useCallback(() => {
    const tabKey = activeRef.current;
    return tabKey === null ? undefined : saveBindings.current.get(tabKey);
  }, []);
  const [browseRequest, setBrowseRequest] = useState(0);
  const browseFiles = useCallback(() => {
    setBrowseRequest((count) => count + 1);
  }, []);
  const [searchRequest, setSearchRequest] = useState(0);
  const searchFiles = useCallback(() => {
    setSearchRequest((count) => count + 1);
  }, []);
  const [quickOpenRequest, setQuickOpenRequest] = useState(0);
  const quickOpen = useCallback(() => {
    setQuickOpenRequest((count) => count + 1);
  }, []);
  const [treeRequest, setTreeRequest] = useState<TreeRequest | null>(null);
  const treeSequence = useRef(0);
  const activeTab = tabs.find((tab) => tab.tabKey === active);
  /** A tab's file on the Explorer's Computer, or null for drafts and other sources. */
  const computerFileOf = (tab: Tab): string | null =>
    connection &&
    tab.connection === connection &&
    !connection.source &&
    tab.computerId === computerId
      ? tab.path
      : null;
  // Explorer actions act on the open Computer file, as VS Code's do.
  const activeComputerFile = activeTab ? computerFileOf(activeTab) : null;
  const explorerUnavailable =
    !connection || connection.source
      ? "Choose a Computer to work with its files."
      : computerId === null
        ? "Choose a Computer to work with its files."
        : !connection.app.capabilities.has(computerList)
          ? "Inkcap isn't allowed to list this Computer's files."
          : undefined;
  const activeFileUnavailable =
    activeComputerFile === null
      ? "Open a file from this Computer first."
      : undefined;
  /** Run one Explorer action on `path`, the open file unless a tab names another. */
  const fileAction = (
    action: InkcapFileAction,
    path: string | null = activeComputerFile,
  ): void => {
    if (action === "download") {
      const app = connection?.app;
      if (path === null || !app) return;
      downloadFile(app, path).then(
        (message) => {
          notifySuccess(message);
        },
        (cause: unknown) => {
          report(
            cause instanceof FileOperationError
              ? cause.message
              : `Couldn't download ${entryName(path)}.`,
          );
        },
      );
      return;
    }
    if (action === "copy-path" || action === "copy-relative-path") {
      if (path === null) return;
      const relative = action === "copy-relative-path";
      copyText(relative ? relativePath(path, context.projectPath) : path).then(
        () => {
          notifySuccess(`Copied ${relative ? "relative path" : "path"}`);
        },
        (cause: unknown) => {
          report(
            cause instanceof FileOperationError
              ? cause.message
              : "Couldn't copy the path.",
          );
        },
      );
      return;
    }
    if (
      (action === "rename" || action === "delete" || action === "duplicate") &&
      !connection?.app.capabilities.has(computerWriteFile)
    ) {
      report("Inkcap isn't allowed to change files on this Computer.");
      return;
    }
    browseFiles();
    treeSequence.current += 1;
    // Rename, delete, duplicate and reveal act on the open file; the rest
    // act on the Explorer's own selection.
    const onOpenFile =
      action === "rename" ||
      action === "delete" ||
      action === "duplicate" ||
      action === "reveal";
    setTreeRequest(
      onOpenFile && path !== null
        ? { kind: action, sequence: treeSequence.current, path }
        : { kind: action, sequence: treeSequence.current },
    );
  };
  /** Tab keys by last use, oldest first, as an editor's recent list orders them. */
  const [visited, setVisited] = useState<readonly number[]>([]);
  useEffect(() => {
    if (active === null) return;
    setVisited((keys) => [...keys.filter((key) => key !== active), active]);
  }, [active]);
  const reopenable = closedFiles.some(
    (entry) => entry.computerId === computerId,
  );
  // Go to file leads with files closed lately, then the open ones by last use.
  const recentFiles = [
    ...closedFiles
      .filter((entry) => entry.computerId === computerId)
      .map((entry) => entry.path)
      .reverse(),
    ...[...visited]
      .reverse()
      .map((key) => tabs.find((tab) => tab.tabKey === key))
      .map((tab) => (tab ? computerFileOf(tab) : null))
      .filter((path): path is string => path !== null),
  ];
  const dirtyFiles = tabs.filter(
    (tab) => tab.dirty && computerFileOf(tab) !== null,
  ).length;
  /** Close these tabs as VS Code does: clean ones go, the first unsaved one asks. */
  function closeTabs(keys: readonly number[]): void {
    let asked = false;
    for (const tab of tabsRef.current.filter((item) =>
      keys.includes(item.tabKey),
    )) {
      if (tab.target.dirty || tab.target.saving) {
        if (!asked && !tab.target.saving) {
          activate(tab.tabKey);
          setClosing(tab.tabKey);
          asked = true;
        }
        continue;
      }
      close(tab.tabKey);
    }
  }
  function tabAction(action: InkcapTabAction, tabKey?: number): void {
    const all = tabsRef.current;
    const at = all.findIndex(
      (tab) => tab.tabKey === (tabKey ?? activeRef.current),
    );
    const keys = (tabs: readonly Tab[]) => tabs.map((tab) => tab.tabKey);
    switch (action) {
      case "close":
        if (at >= 0) closeTabs([all[at].tabKey]);
        return;
      case "close-others":
        closeTabs(keys(all.filter((_, index) => index !== at)));
        return;
      case "close-right":
        if (at >= 0) closeTabs(keys(all.slice(at + 1)));
        return;
      case "close-saved":
        closeTabs(keys(all.filter((tab) => !tab.target.dirty)));
        return;
      case "close-all":
        closeTabs(keys(all));
        return;
      case "reopen-closed":
        reopenClosed();
        return;
      case "save-all":
        void saveAll();
        return;
    }
  }
  function reopenClosed(): void {
    const entry = closedFiles
      .filter((item) => item.computerId === computerId)
      .at(-1);
    if (entry === undefined) return;
    setClosedFiles((items) => items.filter((item) => item !== entry));
    void open(entry.path);
  }
  /** Save every changed Computer file; one notice names each that failed. */
  async function saveAll(): Promise<void> {
    const failed = await saveAllFiles(
      tabsRef.current.flatMap((tab) => {
        const binding = saveBindings.current.get(tab.tabKey);
        return binding === undefined ||
          !tab.target.dirty ||
          computerFileOf(tab) === null
          ? []
          : [
              {
                name: entryName(tab.path),
                save: async () => {
                  if (await binding.save({ announce: false })) return "saved";
                  return binding.inConflict() ? "conflict" : "busy";
                },
              },
            ];
      }),
    );
    if (failed !== null) report(failed);
  }
  useInkcapCommands(connection?.app ?? null, {
    newDraft,
    browseFiles,
    quickOpen,
    searchFiles,
    save: focusedSave,
    openFile: (input) => openFileRef.current(input),
    fileAction,
    activeFileUnavailable,
    explorerUnavailable,
    tabAction,
    tabsUnavailable: tabs.length === 0 ? "No files are open." : undefined,
    reopenUnavailable: reopenable ? undefined : "No closed file to reopen.",
    saveAllUnavailable:
      dirtyFiles > 0 ? undefined : "No open file has unsaved changes.",
  });
  function revoke(tab: Tab): void {
    if (tab.previewUrl) URL.revokeObjectURL(tab.previewUrl);
  }
  function removeReplacement(replacement: Tab | undefined, tabKey: number) {
    if (!replacement) return;
    replacement.target.closed = true;
    revoke(replacement);
    setTabs((items) => items.filter((item) => item.tabKey !== tabKey));
    setHistory((items) => withoutTab(items, tabKey));
  }

  /** Nobody waits for this after a save: the file is written, and a failure is its own notice. */
  async function recordActivity(
    selected: Connection,
    intendedComputer: string | null,
    path: string,
    activity: "opened" | "edited",
  ) {
    if (selected.source?.kind === "repository" || intendedComputer === null)
      return;
    const recorded = await recordDocumentActivity(
      selected.app,
      intendedComputer,
      path,
      activity,
    );
    if (
      current.current === selected &&
      selected.app.context.get().computerId === intendedComputer &&
      isConnectionUsable(selected)
    ) {
      if (!recorded)
        void selected.app.ui
          .notify(
            messageNotice(
              "Recent files didn't update. The save worked, but the Recent files list could not record it.",
              "warning",
              { reach: "desktop" },
            ),
          )
          .catch((cause: unknown) => {
            console.error("Inkcap recent files toast failed", cause);
          });
    }
  }

  async function open(path: string, replaceKey?: number, background = false) {
    const target = selectOpenTarget(
      path,
      replaceKey,
      tabsRef.current,
      current.current,
    );
    if (!target) return;
    const { selected, replacement, existing } = target;
    const selectedComputer =
      selected.source?.kind === "repository"
        ? null
        : selected.app.context.get().computerId;
    if (existing && replaceKey === undefined) {
      activate(existing.tabKey);
      return;
    }
    if (replaceKey !== undefined && !replacement) return;
    const openKey = `${selected.app.identity.surfaceId}:${selected.source?.id ?? selectedComputer ?? ""}:${path}`;
    const pending = opening.current.get(openKey);
    if (pending) return pending.promise;
    const revision = replacement?.target.revision;
    let complete: () => void = () => undefined;
    const pendingOpen: PendingFileOpen = {
      promise: new Promise<void>((resolve) => {
        complete = resolve;
      }),
    };
    opening.current.set(openKey, pendingOpen);
    const controller = new AbortController();
    reads.current.add(controller);
    try {
      const result = await sourceFor(selected).read(
        path,
        controller.signal,
        replacement?.target,
      );
      if (
        !canApplyRead(
          controller.signal,
          selected,
          replaceKey,
          current.current,
          selectedComputer,
        )
      )
        return;
      const applied = !openedFileError(result, path, replacement, revision);
      // The same text as on screen: keep the editor, its caret and its undo.
      if (
        applied &&
        replacement &&
        result.kind === "text" &&
        saveBindings.current.get(replacement.tabKey)?.text() === result.contents
      ) {
        markSavedCopy(replacement, result.savedCopy === true);
        return;
      }
      applyOpenedFile(
        result,
        path,
        selected,
        replacement,
        revision,
        replaceKey,
        // A background reopen nobody asked for has nothing to tell them.
        // A reread nobody asked for, overtaken by the person, says nothing.
        background && superseded(result, replacement, revision)
          ? () => undefined
          : report,
        removeReplacement,
        (path, initial, selected, savedCopy, previewUrl, previewKind) => {
          pendingOpen.tabKey = add(
            path,
            initial,
            selected,
            previewUrl,
            previewKind,
            !background || activeRef.current === replaceKey,
            savedCopy,
          );
        },
      );
      if (!background && applied)
        await recordActivity(selected, selectedComputer, path, "opened");
    } catch (cause) {
      // Leaving the App aborts reads; a cancelled read is not a failure, and a
      // report then would land after the window is gone.
      if (controller.signal.aborted) return;
      console.error("Inkcap file read failed", cause);
      report(
        cause instanceof AppError && cause.code === "FILE_TOO_LARGE"
          ? selected.source?.kind === "repository"
            ? `This repository file is over ${repositoryFileLimitLabel}, the most Inkcap can edit from Bonsai. Edit it on a Computer. Existing edits remain open.`
            : binaryPreviewKind(path)
              ? "This file is too large to preview in Inkcap. Choose a smaller file. Existing edits remain open."
              : "This file is too large to edit in Inkcap: text files open up to 4 MB. Existing edits remain open."
          : `${failureMessage(`Could not read ${path}`, cause)} Existing edits remain open.`,
      );
    } finally {
      reads.current.delete(controller);
      if (
        pendingOpen.tabKey === undefined &&
        opening.current.get(openKey) === pendingOpen
      )
        opening.current.delete(openKey);
      complete();
    }
  }

  function markSavedCopy(tab: Tab, savedCopy: boolean): void {
    setTabs((items) =>
      items.map((item) =>
        item.tabKey === tab.tabKey && item.savedCopy !== savedCopy
          ? { ...item, savedCopy }
          : item,
      ),
    );
  }

  openFileRef.current = async ({ computerId, path }) => {
    if (current.current?.source?.kind === "repository")
      throw new Error("Open Computer file handoffs in the Computer source.");
    if (current.current?.app.context.get().computerId !== computerId)
      throw new Error(
        "That file is on a different Computer. Choose that Computer first.",
      );
    await open(path);
  };

  function close(tabKey: number, discard = false): void {
    const tab = tabs.find((item) => item.tabKey === tabKey);
    if (!tab) return;
    if (tab.target.saving) {
      report(
        "Wait for this save to finish before closing. Your edits remain open.",
      );
      return;
    }
    if (tab.target.dirty && !discard) {
      setClosing(tabKey);
      return;
    }
    tab.target.closed = true;
    backup.forget(tab.tabKey);
    revoke(tab);
    const closedPath = computerFileOf(tab);
    if (closedPath !== null && computerId !== null)
      setClosedFiles((items) =>
        [...items, { path: closedPath, computerId }].slice(-20),
      );
    setClosing((request) => (request === tabKey ? null : request));
    setTabs((items) => items.filter((item) => item.tabKey !== tabKey));
    setHistory((items) => withoutTab(items, tabKey));
  }

  useEffect(() => {
    if (!connection || openRequest?.kind !== "navigate") return;
    const location = readFilesLocation(openRequest.params);
    // Repository locations open in the repository editor (InkcapEntry).
    if (location === null || "repository" in location) return;
    const requestKey = JSON.stringify([
      connection.app.identity.surfaceId,
      openRequest.requestId,
    ]);
    if (receivedRequests.current.has(requestKey)) return;
    receivedRequests.current.add(requestKey);
    if (receivedRequests.current.size > 64) {
      const oldest = receivedRequests.current.values().next().value;
      if (oldest !== undefined) receivedRequests.current.delete(oldest);
    }
    const target = documentIdentitySchema.safeParse({
      computerId,
      path: location.path,
    });
    if (!target.success || connection.source?.kind === "repository") {
      report("That file isn't on this Computer. Choose the Computer it is on.");
      return;
    }
    let active = true;
    void openFileRef.current(target.data).catch((cause: unknown) => {
      // A request superseded or torn down with the App has no one to tell.
      if (!active) return;
      console.error(
        "Inkcap Recent File could not be opened",
        Redacted.make(cause),
      );
      if (current.current === connection)
        report(
          "This Recent File could not be opened. Your existing documents remain open.",
        );
    });
    return () => {
      active = false;
    };
  }, [connection, computerId, openRequest, report]);

  async function withSource<T>(
    selected: Connection,
    intendedComputer: string | null,
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (!isConnectionUsable(selected))
      throw new Error(`${selected.source?.label ?? "Computer"} disconnected`);
    if (
      selected.source?.kind !== "repository" &&
      (intendedComputer === null ||
        selected.app.context.get().computerId !== intendedComputer)
    ) {
      const message =
        "Select this file's original Computer before saving or reloading. Your edits remain open.";
      report(message);
      throw new Error(message);
    }
    const controller = new AbortController();
    reads.current.add(controller);
    try {
      return await operation(controller.signal);
    } finally {
      reads.current.delete(controller);
    }
  }

  function write(
    selected: Connection,
    intendedComputer: string | null,
    path: string,
    contents: string,
  ): Promise<void> {
    return withSource(selected, intendedComputer, async (signal) => {
      await sourceFor(selected).write(path, contents, signal);
      void recordActivity(selected, intendedComputer, path, "edited");
    });
  }

  /** Save under a name nothing has yet: the source itself refuses a taken one. */
  function create(
    selected: Connection,
    intendedComputer: string | null,
    path: string,
    contents: string,
  ): Promise<"created" | "exists"> {
    return withSource(selected, intendedComputer, async (signal) => {
      const outcome = await sourceFor(selected).create(path, contents, signal);
      if (outcome === "created")
        void recordActivity(selected, intendedComputer, path, "edited");
      return outcome;
    });
  }

  async function download(
    tab: Tab,
    path: string,
    contents: string,
  ): Promise<void> {
    const app = current.current?.app;
    if (!app) throw new Error("Download requires a connected App host.");
    const leaf = path.split("/").at(-1) ?? path;
    const name = /\.[^.]+$/.test(leaf) ? leaf : `${leaf}.txt`;
    const outcome = await app.ui.requestBrowserAction({
      kind: "saveFile",
      name,
      mime: "text/plain;charset=utf-8",
      bytes: new TextEncoder().encode(contents),
    });
    if (outcome.kind === "refused") throw new DownloadRefused(outcome.reason);
    if (outcome.kind !== "saved")
      throw new Error("The App host did not accept this download.");
    setDownloadedFile({ tabKey: tab.tabKey, name });
  }

  function reopen(tab: Tab, options: { background?: boolean } = {}): void {
    const selected = tab.connection;
    if (!selected) return;
    if (tab.target.saving) {
      report("Wait for this save to finish before reopening.");
      return;
    }
    if (tab.target.dirty) {
      report("Save your edits before reopening this file.");
      return;
    }
    if (!isConnectionUsable(selected)) {
      report("Computer disconnected. Existing edits remain open.");
      return;
    }
    if (
      selected.source?.kind !== "repository" &&
      selected.app.context.get().computerId !== tab.computerId
    ) {
      report(
        "Select this file's original Computer before reopening. Existing edits remain open.",
      );
      return;
    }
    void open(tab.path, tab.tabKey, options.background);
  }

  /** Open the draft's file with its unsaved text; nothing is written. */
  async function restoreDraft(draft: StoredDraft): Promise<void> {
    const name = entryName(draft.path);
    const bring = (
      path: string,
      initial: string,
      selected: Connection | null,
      savedCopy: boolean,
      changed: boolean,
    ) => {
      const tabKey = add(
        path,
        initial,
        selected,
        undefined,
        undefined,
        true,
        savedCopy,
        { contents: draft.text, changed },
      );
      backup.restored(draft, tabKey);
      settleDraft(draft);
    };
    const selected = current.current;
    if (draft.source === "draft") {
      bring(draft.path, "", null, false, false);
      return;
    }
    if (!selected) return;
    const computer =
      selected.source?.kind === "repository"
        ? null
        : selected.app.context.get().computerId;
    const openKey = `${selected.app.identity.surfaceId}:${selected.source?.id ?? computer ?? ""}:${draft.path}`;
    const pending = opening.current.get(openKey);
    await pending?.promise;
    const existing = tabsRef.current.find(
      (tab) =>
        tab.path === draft.path &&
        tab.connection === selected &&
        tab.computerId === computer,
    );
    if (existing?.target.dirty) {
      postponeDraft(draft);
      report(
        `${name} has newer unsaved edits open. Save or close it, then open it again to restore.`,
      );
      return;
    }
    const controller = new AbortController();
    reads.current.add(controller);
    try {
      const result = await sourceFor(selected).read(
        draft.path,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.kind !== "text")
        throw new Error("It is no longer a text file.");
      const stale = existing?.tabKey ?? pending?.tabKey;
      if (stale !== undefined) {
        if (existing) existing.target.closed = true;
        setTabs((items) => items.filter((item) => item.tabKey !== stale));
        setHistory((items) => withoutTab(items, stale));
      }
      const changed =
        result.contents !== draft.text &&
        textVersion(result.contents) !== draft.base;
      bring(
        draft.path,
        result.contents,
        selected,
        result.savedCopy === true,
        changed,
      );
      if (changed)
        report(
          `${name} changed after these edits were made. Compare before you choose what to keep.`,
        );
    } catch (cause) {
      if (controller.signal.aborted) return;
      console.error("Inkcap draft restore failed", cause);
      if (cause instanceof AppError && cause.code === "FILE_NOT_FOUND") {
        bring(name, "", null, false, false);
        report(
          `${name} no longer exists. Your text is open as a new draft; save it to keep it.`,
        );
        return;
      }
      postponeDraft(draft);
      report(
        `${failureMessage(`Couldn't restore ${name}`, cause)} The draft is kept; open the file to try again.`,
      );
    } finally {
      reads.current.delete(controller);
    }
  }

  const selectedConnection = connection;
  const canList =
    selectedConnection?.app.capabilities.has(computerList) ?? false;
  const onSaveBinding = useCallback(
    (tabKey: number, binding: InkcapSaveBinding | undefined) => {
      if (binding) saveBindings.current.set(tabKey, binding);
      else saveBindings.current.delete(tabKey);
      // Publish availability when the editor mounts, before the first edit.
      setSaveBindingRevision((revision) => revision + 1);
    },
    [],
  );
  const finishWindowClose = useCallback((accepted: boolean) => {
    const pending = windowClosePending.current;
    windowClosePending.current = null;
    setWindowClosing(false);
    setWindowCloseSaving(false);
    pending?.resolve(accepted);
  }, []);
  const requestWindowClose = useCallback(
    (mode?: "automatic"): Promise<boolean> => {
      if (mode === "automatic")
        return Promise.resolve(
          !windowClosePending.current &&
            !tabsRef.current.some(
              ({ target }) => target.dirty || target.saving,
            ),
        );
      const pending = windowClosePending.current;
      if (pending) return pending.promise;
      if (!tabsRef.current.some((tab) => tab.target.dirty))
        return Promise.resolve(true);
      if (tabsRef.current.some((tab) => tab.target.saving)) {
        report("Wait for the current save to finish before closing Inkcap.");
        return Promise.resolve(false);
      }
      let resolve!: (accepted: boolean) => void;
      const promise = new Promise<boolean>((complete) => {
        resolve = complete;
      });
      windowClosePending.current = { promise, resolve };
      setWindowClosing(true);
      return promise;
    },
    [report],
  );
  const saveAndCloseWindow = useCallback(async (): Promise<void> => {
    if (!windowClosePending.current || windowCloseSaving) return;
    setWindowCloseSaving(true);
    try {
      for (const tab of tabsRef.current.filter((item) => item.target.dirty)) {
        const binding = saveBindings.current.get(tab.tabKey);
        if (!binding)
          throw new Error("A dirty document is unavailable to save.");
        // A draft has no place yet: closing waits for the person to choose one.
        if (tab.connection === null) {
          if (!(await binding.saveAs())) {
            setWindowCloseSaving(false);
            return;
          }
        } else await binding.save({ announce: false });
        if (binding.inConflict()) {
          // Close the dialog, or the choice that can save stays behind it.
          activate(tab.tabKey);
          finishWindowClose(false);
          report(conflictBeforeClose(tab.path));
          return;
        }
        if (tab.target.dirty)
          throw new Error(
            "A document still has unsaved changes. Review it before closing.",
          );
        backup.forget(tab.tabKey);
      }
      // The window may be gone before a later write could run.
      await backup.settle();
      finishWindowClose(true);
    } catch (cause) {
      console.error("Inkcap could not save all documents", cause);
      report(
        cause instanceof Error
          ? `${cause.message} Inkcap remains open.`
          : "The file wasn't saved, and we don't know why. Inkcap stays open; try Save again.",
      );
      setWindowCloseSaving(false);
    }
  }, [activate, backup, finishWindowClose, report, windowCloseSaving]);
  useEffect(
    () =>
      connection?.app.window.onRecoverUnsavedText(() =>
        tabsRef.current.flatMap((tab) => {
          const binding = saveBindings.current.get(tab.tabKey);
          if (binding === undefined && tab.target.dirty)
            throw new Error(
              `The unsaved editor for ${tab.path} is unavailable.`,
            );
          const text = binding?.unsavedText();
          return text === null || text === undefined
            ? []
            : [{ title: tab.path, text }];
        }),
      ),
    [connection?.app],
  );
  return {
    connection,
    selectedConnection,
    canList,
    context: selectedContext,
    downloadedFile,
    tabs,
    active,
    closing,
    windowClosing,
    windowCloseSaving,
    requestWindowClose,
    onSaveWindowClose: () => {
      void saveAndCloseWindow();
    },
    onDiscardWindowClose: () => {
      for (const tab of tabsRef.current)
        if (tab.target.dirty) backup.forget(tab.tabKey);
      void backup.settle().then(() => {
        finishWindowClose(true);
      });
    },
    onCancelWindowClose: () => {
      finishWindowClose(false);
    },
    onNewDraft: newDraft,
    browseRequest,
    quickOpenRequest,
    searchRequest,
    onSearchFiles: searchFiles,
    treeRequest,
    onTreeMoved: followMoves,
    onTreeDeleted: followDelete,
    onTreeRequestHandled: () => {
      setTreeRequest(null);
    },
    onTabAction: tabAction,
    onTabFileAction: (action, tab) => {
      fileAction(action, computerFileOf(tab));
    },
    tabFile: computerFileOf,
    recentFiles,
    onChooseComputer: () => {
      const app = current.current?.app;
      if (!app) {
        report("The Computer picker requires a connected App host.");
        return;
      }
      void app.ui.requestComputerChoice().catch((cause: unknown) => {
        console.error("Inkcap Computer choice failed", Redacted.make(cause));
        report(
          failureMessage("The Computer picker could not be opened", cause),
        );
      });
    },
    onOpenFile: (path) => open(path),
    onActivate: activate,
    onClose: (tabKey) => {
      close(tabKey);
    },
    onSaveClose: (tabKey) => {
      const binding = saveBindings.current.get(tabKey);
      if (!binding) {
        report("This document is no longer available to save.");
        return;
      }
      void binding.save({ announce: false }).then(
        (saved) => {
          if (saved || !binding.inConflict()) return;
          // Close the dialog, or the choice that can save stays behind it.
          setClosing(null);
          activate(tabKey);
          const tab = tabsRef.current.find((item) => item.tabKey === tabKey);
          report(conflictBeforeClose(tab?.path ?? "This file"));
        },
        (cause: unknown) => {
          report(
            cause instanceof Error
              ? cause.message
              : "The save failed and no reason was given. Your document remains open.",
          );
        },
      );
    },
    onDiscardClose: (tabKey) => {
      close(tabKey, true);
    },
    draftOffer: closing === null && !windowClosing ? offered : null,
    draftRestoring: restoring,
    onRestoreDraft: (draft) => {
      setRestoring(true);
      void restoreDraft(draft).finally(() => {
        setRestoring(false);
      });
    },
    onDiscardDraft: (draft) => {
      settleDraft(draft);
      void backup.discard(draft);
    },
    onPostponeDraft: postponeDraft,
    onUnsaved: (tab, edits) => {
      backup.keep(
        tab.tabKey,
        edits && {
          ...edits,
          source: draftSource(tab.connection, tab.computerId),
        },
      );
    },
    onDownload: (tab, contents) => download(tab, tab.path, contents),
    onCancelClose: () => {
      setClosing(null);
    },
    onReopen: reopen,
    onSaveAs: async (tab, nextPath, contents, replace) => {
      const selected = tab.connection ?? current.current;
      if (
        !selected ||
        (selected.source?.kind !== "repository" &&
          selected.app.context.get().computerId === null)
      ) {
        await download(tab, nextPath, contents);
        return "saved";
      }
      const intendedComputer =
        selected.source?.kind === "repository"
          ? null
          : tab.connection
            ? tab.computerId
            : selected.app.context.get().computerId;
      const treeKey = queryKeys.of(selected.app, "tree");
      if (replace) await write(selected, intendedComputer, nextPath, contents);
      else if (
        (await create(selected, intendedComputer, nextPath, contents)) ===
        "exists"
      )
        return "exists";
      void queryClient.invalidateQueries({ queryKey: treeKey });
      if (!tab.connection)
        setTabs((items) =>
          items.map((item) =>
            item.tabKey === tab.tabKey
              ? { ...item, connection: selected, computerId: intendedComputer }
              : item,
          ),
        );
      return "saved";
    },
    onPathChange: (tab, nextPath) => {
      setTabs((items) =>
        items.map((item) =>
          item.tabKey === tab.tabKey ? { ...item, path: nextPath } : item,
        ),
      );
    },
    onStatus: (tab, dirty, saving) => {
      if (dirty)
        setDownloadedFile((current) =>
          current?.tabKey === tab.tabKey ? null : current,
        );
      setTabs((items) =>
        items.map((item) =>
          // Saving writes the file again, so the Explorer can show it.
          item.tabKey === tab.tabKey
            ? { ...item, dirty, deleted: item.deleted === true && dirty }
            : item,
        ),
      );
      if (closing === tab.tabKey && !dirty && !saving) close(tab.tabKey);
    },
    onSaveBinding,
    onActionFailed: reportFailure,
    onSaved: (name, downloaded) => {
      void current.current?.app.ui
        .notify(
          messageNotice(
            `${downloaded ? "Downloaded" : "Saved"} ${name}`,
            "success",
            { reach: "desktop" },
          ),
        )
        .catch((cause: unknown) => {
          console.error("Inkcap save toast failed", cause);
        });
    },
    onWrite: async (tab, contents, expectedContent) => {
      const selected = tab.connection;
      if (!selected) {
        await download(tab, tab.path, contents);
        return;
      }
      await withSource(selected, tab.computerId, async (signal) => {
        const source = sourceFor(selected);
        try {
          await source.replace(tab.path, contents, expectedContent, signal);
        } catch (cause) {
          if (!(cause instanceof AppError) || cause.code !== "FILE_NOT_FOUND")
            throw cause;
          // Deleted since it was opened: put it back, never over a newer file.
          if ((await source.create(tab.path, contents, signal)) === "exists")
            throw new AppError("Computer file changed since it was opened", {
              code: "CONFLICT",
              retryable: false,
            });
          void queryClient.invalidateQueries({
            queryKey: queryKeys.of(selected.app, "tree"),
          });
        }
        // A save compares with what the Computer holds now.
        markSavedCopy(tab, false);
        void recordActivity(selected, tab.computerId, tab.path, "edited");
      });
    },
    onOverwrite: async (tab, contents) => {
      if (!tab.connection) {
        await download(tab, tab.path, contents);
        return;
      }
      await write(tab.connection, tab.computerId, tab.path, contents);
      markSavedCopy(tab, false);
    },
    onReadCurrent: async (tab) => {
      const selected = tab.connection;
      if (!selected || tab.target.closed)
        throw new Error(
          `File is no longer open on ${selected?.source?.label ?? "a Computer"}`,
        );
      return withSource(selected, tab.computerId, async (signal) => {
        const result = await sourceFor(selected).read(tab.path, signal);
        if (
          signal.aborted ||
          tab.target.closed ||
          !isConnectionUsable(selected) ||
          (selected.source?.kind !== "repository" &&
            selected.app.context.get().computerId !== tab.computerId)
        ) {
          throw new Error(
            `The original ${selected.source?.label ?? "Computer"} is no longer available`,
          );
        }
        if (result.kind !== "text")
          throw new Error(
            `The ${selected.source?.label ?? "Computer"} file could not be read as text`,
          );
        markSavedCopy(tab, result.savedCopy === true);
        return { contents: result.contents };
      });
    },
  } satisfies InkcapViewModel;
}

/** What a host that may swap this editor for another needs: the same
 * save/discard/cancel consultation the App window close already uses. */
export type InkcapEditorHandle = Readonly<{
  requestWindowClose: () => Promise<boolean>;
}>;

export function InkcapApp({
  connection,
  context = defaultContext,
  onReady,
}: {
  connection: Connection | null;
  context?: InkcapContext;
  onReady?: (handle: InkcapEditorHandle) => void;
}): React.JSX.Element {
  const model = useInkcapWorkbench({ connection, context });
  useEffect(() => {
    if (!connection) return;
    return connection.app.window.onBeforeClose(model.requestWindowClose);
  }, [connection, model.requestWindowClose]);
  useEffect(() => {
    onReady?.({ requestWindowClose: model.requestWindowClose });
  }, [onReady, model.requestWindowClose]);
  return <InkcapView model={model} />;
}
