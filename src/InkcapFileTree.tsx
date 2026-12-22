import { FailureLine } from "@fungi.computer/caps/components/failure-line";
import {
  describeAppError,
  typedFailureMessage,
} from "@fungi.computer/agar/errors";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { FileTree } from "@pierre/trees/react";
import { useQuery } from "@tanstack/react-query";
import { appMethods } from "@fungi.computer/agar/backend";
import type { AppRoot } from "@fungi.computer/agar";
import { CountBadge } from "@fungi.computer/caps/components/count-badge";
import { Disclosure } from "@fungi.computer/caps/components/disclosure";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  computerWriteFile,
  createComputerFile,
  createComputerFolder,
  listComputerFiles,
} from "@fungi.computer/agar/computer";
import {
  FilePlus2,
  FolderOpen,
  FolderPlus,
  ChevronsDownUp,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  TREE_ROW_HEIGHT_PX,
  isInsideRoot,
  plainPath,
  useInkcapTreeModel,
  type TreeMove,
} from "./useInkcapTreeModel.js";
import { EntryMenu, type MenuAnchor } from "./EntryMenu.js";
import { DeleteDialog } from "./DeleteDialog.js";
import { MoveEntryDialog } from "./MoveEntryDialog.js";
import {
  copyText,
  deleteEntry,
  duplicateFile,
  entryName,
  FileOperationError,
  moveEntry,
  relativePath,
} from "./file-operations.js";
import { downloadFile, uploadFiles, uploadMessage } from "./file-transfer.js";
import {
  bindingText,
  deleteKeyText,
  isDeleteKey,
  SEARCH_FILES_BINDING,
} from "./platform-keys.js";
import { directoryWithin, resolveComputerPath } from "./tree-path.js";
import { CreateEntryDialog, type EntryLocation } from "./CreateEntryDialog.js";
import { ChangesAccess } from "./ChangesAccess.js";
import { ChangesPanel } from "./ChangesPanel.js";
import { ChangesRefused, changesQuery } from "./changes-query.js";
import { ChangesFailure } from "./ChangesFailure.js";
import { messageNotice } from "@fungi.computer/agar/notices";

const nameTaken = "That name already exists in this directory.";

/** A file action asked for from outside the tree: the palette or a tab. */
export type TreeRequest = Readonly<{
  kind:
    | "rename"
    | "delete"
    | "duplicate"
    | "collapse"
    | "reveal"
    | "new-file"
    | "new-folder";
  /** The file the action is for; the tree's selection when absent. */
  path?: string;
  /** Changes with every request, so the same action can be asked twice. */
  sequence: number;
}>;

/** What the rest of Inkcap must follow after the tree changed a file. */
export type TreeChanges = Readonly<{
  /** Files and folders that moved or were renamed. */
  onMoved?: (moves: readonly TreeMove[]) => void;
  /** A file or folder that was deleted. */
  onDeleted?: (path: string) => void;
  /** The tree took the request; it must not run again on a rebuilt tree. */
  onRequestHandled?: () => void;
}>;

export function InkcapFileTree({
  app,
  onOpenFile,
  onOpenDiff,
  activeDiff = null,
  activePath,
  rootPath = "/",
  rootLabel = "Computer",
  onSelectPath,
  creationRequest = null,
  onCreationRequestHandled,
  rowHeight = TREE_ROW_HEIGHT_PX,
  request = null,
  changes: follow = {},
  onMoveDialogOpen,
  onSearch,
}: {
  /** The enclosing Files sheet closes before the move picker opens. */
  onMoveDialogOpen?: () => void;
  /** Open Find in Files, from the Explorer header as VS Code's Search view. */
  onSearch?: () => void;
  app: AppRoot;
  /** A file action the palette or a tab asked for. */
  request?: TreeRequest | null;
  changes?: TreeChanges;
  rowHeight?: number;
  activePath: string | null;
  rootPath?: string;
  /** The Computer or workspace's real name, shown on the Explorer root row. */
  rootLabel?: string;
  onOpenFile: (path: string) => void;
  /** Open one changed file's diff in the editor area. */
  onOpenDiff?: (path: string) => void;
  /** The changed file whose diff tab is showing. */
  activeDiff?: string | null;
  onSelectPath?: (path: string) => void;
  /** Open the create dialog from outside the tree, such as the empty editor. */
  creationRequest?: {
    kind: "file" | "folder";
    name?: string;
    /** Create the named entry now instead of asking for its name. */
    immediate?: boolean;
  } | null;
  onCreationRequestHandled?: () => void;
}): React.JSX.Element {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const canWrite =
    app.capabilities.has(computerWriteFile) && app.capabilities.has(appMethods);
  const tree = useInkcapTreeModel({
    app,
    rootPath,
    rootLabel,
    rowHeight,
    activePath,
    onOpenFile,
    canWrite,
    onMove: (moves) => {
      void commitMoves(moves);
    },
    onContextMenu: (item, context) => {
      setMenu({ item, anchor: context.anchorRect, close: context.close });
    },
    onContextMenuClose: () => {
      setMenu(null);
    },
    onRefused: (message) => {
      notify(message, "error");
    },
    onSelectPath: (path) => {
      setSelectedPath(path);
      onSelectPath?.(path);
    },
  });
  // The native tree owns scrolling and virtual rows; the existing query owner
  // deduplicates pages and retains them across refreshes and remounts.
  const { model, loadNearEnd } = tree;
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    // Pierre mounts its host in a child layout update. Cached listings may
    // never update the parent again, so bind after that commit.
    const frame = window.requestAnimationFrame(() => {
      const container = model.getFileTreeContainer();
      const scroller = container?.shadowRoot?.querySelector<HTMLElement>(
        "[data-file-tree-virtualized-scroll]",
      );
      if (!scroller || !container) return;
      const titleRow = (event: Event) => {
        const row = event
          .composedPath()
          .find(
            (target): target is HTMLElement =>
              target instanceof HTMLElement &&
              target.dataset.itemPath !== undefined,
          );
        // Virtual rows can be replaced on hover. Keep the native tooltip on the
        // stable shadow host, which owns the hovered row's full name.
        container.title = row?.dataset.itemPath
          ? entryName(row.dataset.itemPath)
          : "";
      };
      const clearTitle = () => {
        container.title = "";
      };
      container.addEventListener("pointerover", titleRow, true);
      container.addEventListener("pointermove", titleRow, true);
      container.addEventListener("pointerleave", clearTitle);
      container.addEventListener("focusin", titleRow, true);
      const checkViewport = () => {
        loadNearEnd(
          Math.ceil((scroller.scrollTop + scroller.clientHeight) / rowHeight) +
            4,
        );
      };
      scroller.addEventListener("scroll", checkViewport, { passive: true });
      const browser: Partial<Pick<typeof globalThis, "ResizeObserver">> =
        globalThis;
      const resize = browser.ResizeObserver
        ? new browser.ResizeObserver(checkViewport)
        : undefined;
      resize?.observe(scroller);
      const unsubscribe = model.subscribe(checkViewport);
      checkViewport();
      cleanup = () => {
        container.removeEventListener("pointerover", titleRow, true);
        container.removeEventListener("pointermove", titleRow, true);
        container.removeEventListener("pointerleave", clearTitle);
        container.removeEventListener("focusin", titleRow, true);
        scroller.removeEventListener("scroll", checkViewport);
        resize?.disconnect();
        unsubscribe();
      };
    });
    return () => {
      window.cancelAnimationFrame(frame);
      cleanup?.();
    };
  }, [model, loadNearEnd, rowHeight]);
  const [creation, setCreation] = useState<EntryLocation | null>(null);
  const [moving, setMoving] = useState<{
    path: string;
    folder: boolean;
  } | null>(null);
  const [deleting, setDeleting] = useState<{
    path: string;
    folder: boolean;
  } | null>(null);
  const [menu, setMenu] = useState<{
    item: { path: string; kind: "file" | "directory"; name: string };
    anchor: MenuAnchor;
    close: (options?: { restoreFocus?: boolean }) => void;
  } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  function notify(message: string, tone: "error" | "success"): void {
    void app.ui
      .notify(messageNotice(message, tone, { reach: "desktop" }))
      .catch((cause: unknown) => {
        console.error("Inkcap file toast failed", cause);
      });
  }
  function failed(cause: unknown, fallback: string): void {
    console.error("Inkcap file action failed", cause);
    notify(
      cause instanceof FileOperationError
        ? cause.message
        : `${fallback}: ${describeAppError(cause).message}`,
      "error",
    );
  }
  /** Commit moves the tree already shows; put back any the Computer refused. */
  async function commitMoves(moves: readonly TreeMove[]): Promise<void> {
    const done: TreeMove[] = [];
    for (const move of moves) {
      const moved = await moveEntry(app, move.from, move.to).then(
        () => true,
        (cause: unknown) => {
          tree.revertMoves([move]);
          failed(cause, `Couldn't move ${entryName(move.from)}`);
          return false;
        },
      );
      if (moved) done.push(move);
    }
    noteMoves(done);
  }
  /** Open tabs and cached folder listings follow only committed moves. */
  function noteMoves(moves: readonly TreeMove[]): void {
    if (moves.length === 0) return;
    for (const move of moves) tree.forgetEntry(move.from, move.folder);
    follow.onMoved?.(moves);
    tree.reloadRoot();
  }
  // Upload… asks the browser for files; the folder waits here meanwhile.
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadFolder = useRef(rootPath);
  function startUpload(path: string): void {
    uploadFolder.current = directoryWithin(path, rootPath);
    uploadInput.current?.click();
  }
  function upload(folder: string, files: readonly File[]): void {
    if (files.length === 0) return;
    if (!canWrite) {
      notify("Inkcap isn't allowed to change files on this Computer.", "error");
      return;
    }
    uploadFiles(app, folder, files).then(
      (outcome) => {
        for (const path of outcome.uploaded) tree.noteCreated(path);
        // A failed write may still have landed; show what the folder holds.
        if (outcome.failed.length > 0) tree.reloadRoot();
        notify(
          uploadMessage(outcome, folder),
          outcome.uploaded.length > 0 && outcome.failed.length === 0
            ? "success"
            : "error",
        );
      },
      (cause: unknown) => {
        failed(cause, "Couldn't upload");
      },
    );
  }
  function download(path: string): void {
    downloadFile(app, path).then(
      () => {
        notify(`Downloaded ${entryName(path)}`, "success");
      },
      (cause: unknown) => {
        failed(cause, `Couldn't download ${entryName(path)}`);
      },
    );
  }
  /** Ask before deleting a row inside the Explorer root; never the root or above. */
  function askDelete(row: string): void {
    const path = plainPath(row);
    if (!isInsideRoot(rootPath, path)) return;
    setDeleting({
      path,
      folder: row.endsWith("/") || tree.kindOf(row) === "directory",
    });
  }
  async function remove(path: string, folder: boolean): Promise<void> {
    await deleteEntry(app, path, folder);
    tree.forgetEntry(path, folder);
    follow.onDeleted?.(path);
    if (!folder) tree.reloadRoot();
  }
  function duplicate(path: string): Promise<void> {
    return duplicateFile(app, path).then(
      (copy) => {
        tree.noteCreated(copy);
        onOpenFile(copy);
      },
      (cause: unknown) => {
        failed(cause, `Couldn't duplicate ${entryName(path)}`);
      },
    );
  }
  function copy(text: string, what: string): void {
    copyText(text).then(
      () => {
        notify(`Copied ${what}`, "success");
      },
      (cause: unknown) => {
        failed(cause, "Couldn't copy");
      },
    );
  }
  /** Rename in place, as F2 does: the row becomes an input. */
  function rename(path: string): void {
    const row =
      path.endsWith("/") || tree.kindOf(path) === "directory"
        ? `${plainPath(path)}/`
        : path;
    if (!tree.startRenaming(row))
      notify(
        `Couldn't rename ${entryName(path)}: open its folder in Explorer first.`,
        "error",
      );
  }

  const [reviewing, setReviewing] = useState(false);
  const canReadChanges = app.capabilities.has(appMethods);
  const changes = useQuery(changesQuery(canReadChanges ? app : null, rootPath));
  const repository = changes.data?.kind === "changes" ? changes.data : null;
  // Refused for want of a grant: the row below asks for it, so no toast.
  const needsAccess =
    changes.isError && changes.error.code === "CAPABILITY_DENIED";
  const [approving, setApproving] = useState(false);
  function refresh(): void {
    tree.reloadRoot();
    if (canReadChanges) void changes.refetch();
  }
  function approveChanges(): void {
    setApproving(true);
    app.ui
      .requestAppPermissions({
        computers: ["computer.readFile", "computer.execute"],
      })
      .then((outcome) => {
        setApproving(false);
        if (outcome === "granted") void changes.refetch();
      })
      .catch((cause: unknown) => {
        setApproving(false);
        void app.ui
          .notify(
            messageNotice(describeAppError(cause).message, "error", {
              reach: "desktop",
            }),
          )
          .catch((toastCause: unknown) => {
            console.error("Inkcap changes toast failed", toastCause);
          });
      });
  }
  function startCreation(kind: "file" | "folder", path: string): void {
    setCreation({ kind, directory: directoryWithin(path, rootPath) });
  }

  useEffect(() => {
    if (!creationRequest) return;
    const request: EntryLocation = {
      kind: creationRequest.kind,
      directory: directoryWithin(selectedPath ?? `${rootPath}/`, rootPath),
    };
    if (creationRequest.name !== undefined) request.name = creationRequest.name;
    if (
      creationRequest.immediate === true &&
      creationRequest.name !== undefined
    )
      void createNow(request, creationRequest.name);
    else setCreation(request);
    onCreationRequestHandled?.();
  }, [creationRequest, onCreationRequestHandled, rootPath, selectedPath]);

  const handledRequest = useRef<number | null>(null);
  useEffect(() => {
    if (!request || handledRequest.current === request.sequence) return;
    handledRequest.current = request.sequence;
    follow.onRequestHandled?.();
    const path = request.path ?? selectedPath ?? activePath;
    switch (request.kind) {
      case "collapse":
        tree.collapseAll();
        return;
      case "new-file":
      case "new-folder":
        startCreation(
          request.kind === "new-file" ? "file" : "folder",
          path ?? `${rootPath}/`,
        );
        return;
      case "reveal":
        if (activePath) tree.reveal(activePath);
        return;
      default:
        break;
    }
    if (!path || !canWrite) return;
    if (request.kind === "rename") rename(path);
    else if (request.kind === "delete") askDelete(path);
    else void duplicate(path);
    // The request is the trigger; the tree reads the rest at that moment.
  }, [request]);
  // Row shortcuts leave text inputs alone and share the menu action owners.
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!canWrite || event.isComposing) return;
      const path = event.composedPath();
      if (
        path.some(
          (node) =>
            node instanceof HTMLElement &&
            (node.isContentEditable ||
              node instanceof HTMLInputElement ||
              node instanceof HTMLTextAreaElement),
        )
      )
        return;
      const focused = tree.focusedRow();
      if (!focused) return;
      const container = tree.model.getFileTreeContainer();
      if (
        event.key === "F2" &&
        container !== undefined &&
        path.includes(container)
      ) {
        event.preventDefault();
        event.stopPropagation();
        rename(focused);
        return;
      }
      if (!isDeleteKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
      askDelete(focused);
    };
    element.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      element.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  });

  /** A suggestion creates its file at once, or opens the one already there. */
  async function createNow(
    request: EntryLocation,
    entryName: string,
  ): Promise<void> {
    const failure = await createEntry(request, entryName);
    if (failure === nameTaken)
      onOpenFile(resolveComputerPath(entryName, request.directory));
    else if (failure !== undefined) setCreation(request);
  }

  async function createEntry(
    creation: EntryLocation,
    entryName: string,
  ): Promise<string | undefined> {
    const path = resolveComputerPath(entryName, creation.directory);
    try {
      let offset: number | null = 0;
      while (offset !== null) {
        const requestedOffset = offset;
        const page = await listComputerFiles(app.capabilities, {
          path: creation.directory,
          limit: 256,
          offset: requestedOffset,
        });
        if (page.entries.some((entry) => entry.name === entryName)) {
          return nameTaken;
        }
        if (page.nextOffset !== null && page.nextOffset <= requestedOffset) {
          return "Could not verify that name is available.";
        }
        offset = page.nextOffset;
      }
      if (creation.kind === "folder") {
        await createComputerFolder(app.capabilities, { path });
        tree.noteCreated(`${path}/`);
      } else {
        const outcome = await createComputerFile(
          app.capabilities,
          { path, content: new Blob([]) },
          {},
        );
        if (outcome === "exists") return nameTaken;
        tree.noteCreated(path);
        onOpenFile(path);
      }
      return undefined;
    } catch (cause) {
      return cause instanceof Error
        ? describeAppError(cause).message
        : `Couldn't create ${creation.kind}. Check Computer write access.`;
    }
  }
  /** The row menu, in VS Code's order and words. */
  function entryMenuGroups(item: { path: string; kind: "file" | "directory" }) {
    const path = plainPath(item.path);
    const file = item.kind === "file";
    const writable = canWrite && isInsideRoot(rootPath, path);
    return [
      file
        ? [
            {
              label: "Open",
              onSelect: () => {
                onOpenFile(path);
              },
            },
            {
              label: "Download",
              onSelect: () => {
                download(path);
              },
            },
          ]
        : [],
      [
        {
          label: "New File…",
          disabled: !canWrite,
          onSelect: () => {
            startCreation("file", item.path);
          },
        },
        {
          label: "New Folder…",
          disabled: !canWrite,
          onSelect: () => {
            startCreation("folder", item.path);
          },
        },
        {
          label: "Upload…",
          disabled: !canWrite,
          onSelect: () => {
            startUpload(item.path);
          },
        },
      ],
      [
        {
          label: "Copy Path",
          onSelect: () => {
            copy(path, "path");
          },
        },
        {
          label: "Copy Relative Path",
          onSelect: () => {
            copy(relativePath(path, rootPath), "relative path");
          },
        },
      ],
      [
        ...(file
          ? [
              {
                label: "Duplicate",
                disabled: !writable,
                onSelect: () => {
                  void duplicate(path);
                },
              },
            ]
          : []),
        {
          label: "Rename…",
          shortcut: "F2",
          disabled: !writable,
          onSelect: () => {
            rename(item.path);
          },
        },
        {
          label: "Move…",
          disabled: !writable,
          onSelect: () => {
            onMoveDialogOpen?.();
            setMoving({ path, folder: !file });
          },
        },
        {
          label: "Delete",
          shortcut: deleteKeyText(),
          destructive: true,
          disabled: !writable,
          onSelect: () => {
            askDelete(item.path);
          },
        },
      ],
    ];
  }
  const style: CSSProperties & Record<`--${string}`, string> = {
    flex: "1",
    "--trees-item-height": `${String(rowHeight)}px`,
    // Rows sit on the Stipe grid: a 4px gutter, and row content starting at
    // 8px so the tree lines up with the Explorer header above it.
    "--trees-padding-inline-override": "var(--spacing-xs)",
    "--trees-item-margin-x-override": "0px",
    "--trees-item-padding-x-override": "var(--spacing-xs)",
    "--trees-item-row-gap-override": "var(--spacing-xs)",
    "--trees-bg-override": "var(--ink-chrome)",
    "--trees-fg-override": "var(--color-base-content)",
    "--trees-bg-muted-override": "var(--ink-hover)",
    "--trees-selected-bg-override": "var(--ink-selected)",
    "--trees-border-radius-override": "3px",
    "--trees-font-family-override": "var(--font-sans)",
    "--trees-font-size-override": "13px",
  };
  return (
    <aside
      className="inkcap-tree"
      aria-label="File tree"
      ref={host}
      // Files dropped from the desktop land in the folder under the pointer.
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(event) => {
        if (event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        const row = event.nativeEvent
          .composedPath()
          .find(
            (target): target is HTMLElement =>
              target instanceof HTMLElement &&
              target.dataset.itemPath !== undefined,
          );
        upload(
          directoryWithin(row?.dataset.itemPath ?? `${rootPath}/`, rootPath),
          Array.from(event.dataTransfer.files),
        );
      }}
    >
      <input
        ref={uploadInput}
        type="file"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          upload(uploadFolder.current, files);
        }}
      />
      <div className="inkcap-tree-toolbar">
        <span>
          <FolderOpen aria-hidden="true" />{" "}
          <span className="inkcap-tree-title">Explorer</span>
        </span>
        <span className="inkcap-tree-actions">
          <IconButton
            icon={<FilePlus2 />}
            aria-label="New File…"
            title="New File…"
            variant="ghost"
            size="responsive"
            disabled={!canWrite}
            onClick={() => {
              startCreation("file", selectedPath ?? `${rootPath}/`);
            }}
          />
          <IconButton
            icon={<FolderPlus />}
            aria-label="New Folder…"
            title="New Folder…"
            variant="ghost"
            size="responsive"
            disabled={!canWrite}
            onClick={() => {
              startCreation("folder", selectedPath ?? `${rootPath}/`);
            }}
          />
          {onSearch ? (
            <IconButton
              icon={<Search />}
              aria-label="Find in Files"
              title={`Find in Files (${bindingText(SEARCH_FILES_BINDING)})`}
              variant="ghost"
              size="responsive"
              onClick={onSearch}
            />
          ) : null}
          <IconButton
            icon={<ChevronsDownUp />}
            aria-label="Collapse Folders in Explorer"
            title="Collapse Folders in Explorer"
            variant="ghost"
            size="responsive"
            onClick={tree.collapseAll}
          />
          <IconButton
            icon={<RefreshCw />}
            aria-label="Refresh Explorer"
            title="Refresh Explorer"
            variant="ghost"
            size="responsive"
            disabled={tree.busy || changes.isFetching}
            onClick={refresh}
          />
        </span>
      </div>
      {repository !== null ? (
        <Disclosure
          className="inkcap-changes"
          size="row"
          open={reviewing}
          onOpenChange={setReviewing}
          summary="Changes"
          trailing={<CountBadge count={repository.files.length} />}
        >
          <ChangesPanel
            files={repository.files}
            patch={repository.patch}
            truncated={repository.truncated}
            activeDiff={activeDiff}
            rowHeight={rowHeight}
            onOpenDiff={(path) => {
              onOpenDiff?.(path);
            }}
          />
        </Disclosure>
      ) : changes.data?.kind === "git_missing" ? (
        <p className="inkcap-tree-note">Install Git to see changes</p>
      ) : needsAccess ? (
        <ChangesAccess pending={approving} onApprove={approveChanges} />
      ) : changes.isError ? (
        <ChangesFailure
          short={
            changes.error instanceof ChangesRefused
              ? changes.error.short
              : describeAppError(changes.error).message
          }
          full={
            changes.error.detail === undefined
              ? typedFailureMessage("Changes unavailable", changes.error)
              : `Changes unavailable: ${changes.error.detail}`
          }
          onRetry={
            changes.error.retryable
              ? () => {
                  void changes.refetch();
                }
              : undefined
          }
        />
      ) : null}
      {tree.error && (
        <FailureLine message={tree.error} onRetry={tree.reloadRoot} />
      )}
      {tree.rootEmpty ? <p className="inkcap-tree-note">Empty folder</p> : null}
      <div className="inkcap-tree-files">
        <FileTree
          model={tree.model}
          style={style}
          onClickCapture={(event) => {
            if (
              event.button !== 0 ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            const path = event.nativeEvent.composedPath();
            const row = path.findIndex(
              (node) =>
                node instanceof HTMLElement &&
                node.dataset.itemPath !== undefined,
            );
            if (
              row < 0 ||
              path
                .slice(0, row)
                .some(
                  (node) =>
                    node instanceof HTMLElement &&
                    node.matches(
                      'button, input, textarea, [contenteditable="true"], [role="button"]',
                    ),
                )
            )
              return;
            const element = path[row];
            const file =
              element instanceof HTMLElement ? element.dataset.itemPath : null;
            if (!file || file.endsWith("/")) return;
            const selected = tree.model.getSelectedPaths();
            // A selected row can still be inactive after a drag or rename.
            // Explicit activation opens it even without a selection change.
            if (selected.length === 1 && selected[0] === file) onOpenFile(file);
          }}
        />
        {tree.busy && !tree.rootEmpty ? (
          <p role="status" className="inkcap-tree-note">
            Loading files…
          </p>
        ) : null}
      </div>
      {menu ? (
        <EntryMenu
          label={`${menu.item.name} actions`}
          anchor={menu.anchor}
          onClose={() => {
            menu.close({ restoreFocus: false });
            setMenu(null);
          }}
          groups={entryMenuGroups(menu.item)}
        />
      ) : null}
      {moving ? (
        <MoveEntryDialog
          key={moving.path}
          path={moving.path}
          app={app}
          rootPath={rootPath}
          rootLabel={rootLabel}
          onMove={async (to) => {
            await moveEntry(app, moving.path, to);
            noteMoves([{ from: moving.path, to, folder: moving.folder }]);
          }}
          onFailed={(cause) => {
            failed(cause, `Couldn't move ${entryName(moving.path)}`);
          }}
          onClose={() => {
            setMoving(null);
          }}
        />
      ) : null}
      <DeleteDialog
        path={deleting?.path ?? null}
        folder={deleting?.folder ?? false}
        location={rootLabel}
        onDelete={(path) => remove(path, deleting?.folder ?? false)}
        onFailed={(cause) => {
          failed(cause, `Couldn't delete ${entryName(deleting?.path ?? "")}`);
        }}
        onClose={() => {
          setDeleting(null);
        }}
      />
      <CreateEntryDialog
        creation={creation}
        rootPath={rootPath}
        onCreate={createEntry}
        onClose={() => {
          setCreation(null);
        }}
      />
    </aside>
  );
}
