import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFileTree } from "@pierre/trees/react";
import { useQueryClient } from "@tanstack/react-query";
import type { ComputerListing } from "@fungi.computer/agar/computer";
import { entryName, parentOf } from "./file-operations.js";
import type {
  ContextMenuItem as FileTreeContextMenuItem,
  ContextMenuOpenContext as FileTreeContextMenuOpenContext,
} from "@pierre/trees";
import type { AppRoot } from "@fungi.computer/agar";
import {
  createComputerTreeSyncState,
  directoryQuery,
  isHiddenEntry,
  resetComputerTree,
  revealParents,
  syncComputerTree,
  useComputerTreePages,
} from "@fungi.computer/agar/computer-tree";
import { describeAppError } from "@fungi.computer/agar/errors";
import * as Redacted from "effect/Redacted";

export const TREE_ROW_HEIGHT_PX = 24;

/** One move the tree already showed: the person renamed or dragged a row. */
export type TreeMove = Readonly<{ from: string; to: string; folder: boolean }>;

/** A tree path without a folder's trailing slash. */
export function plainPath(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/u, "") : path;
}

/**
 * Whether a row is inside the Explorer root: what may be renamed, moved or
 * deleted. The root itself and every folder above it never are.
 */
export function isInsideRoot(root: string, path: string): boolean {
  const folder = plainPath(root);
  const plain = plainPath(path);
  return folder === "/" ? plain !== "/" : plain.startsWith(`${folder}/`);
}

/** Pierre's own refusal of a rename or drop, in the words Inkcap's toasts use. */
export function treeRefusal(verb: "rename" | "move", error: string): string {
  const taken = /"([^"]+)" already exists/u.exec(error)?.[1];
  if (taken === undefined) return `Couldn't ${verb}: ${error}`;
  const plain = plainPath(taken);
  const slash = plain.lastIndexOf("/");
  return `Couldn't ${verb}: ${plain.slice(slash + 1)} already exists in ${plain.slice(0, slash) || "/"}.`;
}

/** Where `path` is after these moves; itself when none of them moved it. */
export function movedPath(path: string, moves: readonly TreeMove[]): string {
  for (const move of moves) {
    if (path === move.from) return move.to;
    if (move.folder && path.startsWith(`${move.from}/`))
      return `${move.to}${path.slice(move.from.length)}`;
  }
  return path;
}

/** The moves a drop made: each dragged row into the target folder. */
export function dropMoves(
  draggedPaths: readonly string[],
  targetDirectory: string,
): readonly TreeMove[] {
  const folder = plainPath(targetDirectory);
  return draggedPaths.flatMap((path) => {
    const from = plainPath(path);
    const name = from.split("/").at(-1) ?? from;
    const to = `${folder === "/" ? "" : folder}/${name}`;
    return to === from ? [] : [{ from, to, folder: path.endsWith("/") }];
  });
}

export function useInkcapTreeModel({
  app,
  rootPath,
  rootLabel = "Computer",
  activePath,
  onOpenFile,
  onSelectPath,
  onMove,
  canWrite = false,
  onContextMenu,
  onContextMenuClose,
  onRefused,
  rowHeight = TREE_ROW_HEIGHT_PX,
  foldersOnly = false,
}: {
  /** A row's menu opened (right-click, Shift+F10 or its hover button). */
  onContextMenu?: (
    item: FileTreeContextMenuItem,
    context: FileTreeContextMenuOpenContext,
  ) => void;
  onContextMenuClose?: () => void;
  /** The tree refused a rename or drop before asking the Computer. */
  onRefused?: (message: string) => void;
  /** The tree already shows these moves; the owner commits or reverts them. */
  onMove?: (moves: readonly TreeMove[]) => void;
  /** Whether rows can be renamed and dragged. */
  canWrite?: boolean;
  /** The move destination picker lists folders without file actions. */
  foldersOnly?: boolean;
  app: AppRoot;
  rowHeight?: number;
  rootPath: string;
  /** The Computer or workspace's real name, shown on the Explorer root row. */
  rootLabel?: string;
  activePath: string | null;
  onOpenFile: (path: string) => void;
  onSelectPath?: (path: string) => void;
}) {
  const client = useQueryClient();
  const { scope, snapshot, focusedPath, requestPage, reload, forget } =
    useComputerTreePages({ app, rootPath, activePath });
  // Retain the operation's Computer and grant scope across an asynchronous move.
  const directoryPrefix = directoryQuery(app, rootPath).queryKey.slice(0, -2);
  const moved = useRef(new Set<string>());
  const selectingForRename = useRef(false);
  const selectingForDrag = useRef<string | null>(null);
  // A move's selection arrives within a turn; forget it after that so a later
  // click on the same row opens it.
  const noteMoved = (path: string) => {
    moved.current.add(path);
    setTimeout(() => moved.current.delete(path), 250);
  };
  const callbacks = useRef({
    activePath,
    onRefused,
    onContextMenu,
    onContextMenuClose,
    onOpenFile,
    onSelectPath,
    rootLabel,
    onMove,
    canWrite,
    rootPath,
  });
  callbacks.current = {
    activePath,
    onRefused,
    onContextMenu,
    onContextMenuClose,
    onOpenFile,
    onSelectPath,
    rootLabel,
    onMove,
    canWrite,
    rootPath,
  };
  // Only rows inside the Explorer root move; the root row and its parents stay.
  const insideRoot = (path: string) =>
    isInsideRoot(callbacks.current.rootPath, path);
  // Pierre owns a long-lived model; its event handler delegates to the current scope.
  const loadDirectory = useRef(requestPage);
  loadDirectory.current = requestPage;
  const { model } = useFileTree({
    paths: [],
    itemHeight: rowHeight,
    icons: {
      set: "complete",
      spriteSheet:
        '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="0" height="0"><symbol id="inkcap-video" viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor"/><path d="m6 5 5 3-5 3Z" fill="currentColor"/></symbol></svg>',
      byFileExtension: { mp4: "inkcap-video", webm: "inkcap-video" },
    },
    initialExpansion: 2,
    flattenEmptyDirectories: false,
    // Right-click, Shift+F10 or the row's hover button open the same menu.
    composition: foldersOnly
      ? {}
      : {
          contextMenu: {
            enabled: true,
            triggerMode: "both",
            buttonVisibility: "when-needed",
            onOpen: (item, context) => {
              callbacks.current.onContextMenu?.(item, context);
            },
            onClose: () => {
              callbacks.current.onContextMenuClose?.();
            },
          },
        },
    renaming: {
      canRename: ({ path }) => callbacks.current.canWrite && insideRoot(path),
      onError: (error) => {
        callbacks.current.onRefused?.(treeRefusal("rename", error));
      },
      onRename: ({ sourcePath, destinationPath, isFolder }) => {
        noteMoved(destinationPath);
        callbacks.current.onMove?.([
          {
            from: plainPath(sourcePath),
            to: plainPath(destinationPath),
            folder: isFolder,
          },
        ]);
      },
    },
    dragAndDrop: {
      canDrag: (paths) => {
        const allowed =
          callbacks.current.canWrite && paths.every((path) => insideRoot(path));
        // Pierre selects an unselected source immediately after admitting its
        // drag. That selection prepares a move; it must not open the editor.
        selectingForDrag.current = allowed
          ? (paths.find((path) => !model.getSelectedPaths().includes(path)) ??
            null)
          : null;
        return allowed;
      },
      canDrop: ({ target }) =>
        target.kind === "directory" &&
        target.directoryPath !== null &&
        (plainPath(target.directoryPath) ===
          plainPath(callbacks.current.rootPath) ||
          insideRoot(target.directoryPath)),
      onDropError: (error) => {
        callbacks.current.onRefused?.(treeRefusal("move", error));
      },
      onDropComplete: ({ draggedPaths, target }) => {
        if (target.directoryPath === null) return;
        const moves = dropMoves(draggedPaths, target.directoryPath);
        for (const move of moves) noteMoved(move.to);
        if (moves.length > 0) callbacks.current.onMove?.(moves);
      },
    },
    // Pierre's FileTree model is constructed once; read the live root label
    // through the same ref the selection handler uses to avoid a stale close.
    renderRowDecoration: ({ row }) =>
      row.path === "/" ? { text: callbacks.current.rootLabel } : null,
    unsafeCSS:
      '[data-item-section="content"] { display: flex; align-items: center; }' +
      '[data-item-path="/"] [data-item-section="decoration"] { justify-content: flex-start; color: inherit; }' +
      // Caps' touch size for text fields cannot reach into the shadow root.
      "@media (pointer: coarse) { [data-item-rename-input] { font-size: var(--caps-touch-field-size); } }",
    onSelectionChange(selected) {
      const path = selected[0];
      const dragSource = selectingForDrag.current;
      selectingForDrag.current = null;
      if (!path) return;
      callbacks.current.onSelectPath?.(path);
      if (path.endsWith("/")) loadDirectory.current(path, 0);
      // Revealing the active tab selects its row; that is not a navigation.
      // Decide now: a turn later a newer open may already be active, and
      // this row would take the tab back from it.
      else if (
        path !== callbacks.current.activePath &&
        path !== dragSource &&
        !selectingForRename.current
      )
        // A row the person just renamed or dropped is selected by the move;
        // its tab follows the move, so it is not opened again. The move's
        // callback may come after this selection, so decide a turn later.
        setTimeout(() => {
          if (moved.current.delete(path)) return;
          callbacks.current.onOpenFile(path);
        }, 0);
    },
  });
  const listings = useMemo(
    () =>
      foldersOnly
        ? snapshot.listings.map((page) => ({
            ...page,
            listing: {
              ...page.listing,
              entries: page.listing.entries.filter(
                (entry) => entry.type === "directory",
              ),
            },
          }))
        : snapshot.listings,
    [foldersOnly, snapshot.listings],
  );
  const treeState = useRef(createComputerTreeSyncState());
  const revealed = useRef<string | null>(null);
  const liveScope = useRef<typeof scope | null>(scope);
  useLayoutEffect(() => {
    liveScope.current = scope;
    return () => {
      liveScope.current = null;
    };
  }, [scope]);
  useLayoutEffect(() => {
    resetComputerTree(model, treeState.current);
    revealed.current = null;
  }, [model, scope, foldersOnly]);
  useLayoutEffect(() => {
    revealed.current = null;
    for (const path of model.getSelectedPaths()) {
      if (!path.endsWith("/") && path !== activePath)
        model.getItem(path)?.deselect();
    }
  }, [activePath, model]);
  useLayoutEffect(() => {
    if (snapshot.listings.length === 0) revealed.current = null;
    syncComputerTree(model, listings, treeState.current);
    const pickerRoot = rootPath === "/" ? "/" : `${plainPath(rootPath)}/`;
    if (foldersOnly && !model.getItem(pickerRoot))
      model.batch([{ type: "add", path: pickerRoot }]);
    if (!activePath || revealed.current === activePath) return;
    const ancestors = revealParents(activePath, rootPath);
    if (!ancestors.every((parent) => treeState.current.known.has(parent)))
      return;
    for (const parent of ancestors) {
      const directory = model.getItem(parent);
      if (directory && "expand" in directory) directory.expand();
    }
    const item = model.getItem(activePath);
    if (item) {
      revealed.current = activePath;
      item.select();
      model.scrollToPath(activePath, { focus: false });
    }
  }, [
    activePath,
    model,
    rootPath,
    scope,
    snapshot.listings,
    listings,
    foldersOnly,
  ]);
  useEffect(() => {
    if (snapshot.failure)
      console.error(
        "Inkcap directory listing failed",
        Redacted.make(snapshot.failure),
      );
  }, [snapshot.failure]);
  // The destination-folder picker also uses this model, with an explicit pager.
  const latest = snapshot.listings
    .filter(({ request }) => request.path === focusedPath)
    .sort((left, right) => left.request.offset - right.request.offset)
    .at(-1)?.listing;
  const page = {
    path: latest?.path ?? focusedPath,
    next: latest?.nextOffset ?? null,
  };
  const loadNext = () => {
    if (page.next !== null) requestPage(page.path, page.next);
  };
  // The root directory was listed in full and holds nothing yet.
  const rootEmpty = snapshot.listings.some(
    ({ request, listing }) =>
      request.path === rootPath &&
      request.offset === 0 &&
      listing.entries.length === 0 &&
      listing.nextOffset === null,
  );
  const reloadRoot = reload;
  /**
   * Show an entry this window just created, by the same rule the listing
   * applies, then re-read the listing so the root's empty note and every
   * page agree with the Computer.
   */
  const noteCreated = (path: string) => {
    const name = path.split("/").filter(Boolean).at(-1) ?? "";
    if (!isHiddenEntry({ name, type: "" }) && !model.getItem(path))
      model.batch([{ type: "add", path }]);
    reloadRoot();
  };
  /** Keep a committed removal's cached pages, native rows and path memory
   * together, so stale pages cannot resurrect it or hide a later move back. */
  const forgetEntry = (path: string, folder: boolean) => {
    const row = `${plainPath(path)}${folder ? "/" : ""}`;
    // All cached offsets of the source's parent use the maintained page key.
    client.setQueriesData<ComputerListing>(
      {
        queryKey: directoryPrefix,
        predicate: ({ queryKey }) =>
          queryKey[directoryPrefix.length] === parentOf(path),
      },
      (listing) =>
        listing && {
          ...listing,
          entries: listing.entries.filter(
            (entry) => entry.name !== entryName(path),
          ),
        },
    );
    if (liveScope.current !== scope) return;
    if (model.getItem(row)) model.remove(row, { recursive: folder });
    for (const known of treeState.current.known) {
      if (known === row || (folder && known.startsWith(row)))
        treeState.current.known.delete(known);
    }
    if (folder) forget(path);
  };
  /** Put rows back where the Computer still has them, after a refused move. */
  const revertMoves = (moves: readonly TreeMove[]) => {
    for (const move of [...moves].reverse()) {
      const suffix = move.folder ? "/" : "";
      if (model.getItem(`${move.to}${suffix}`))
        model.move(`${move.to}${suffix}`, `${move.from}${suffix}`);
    }
  };
  /** Collapse every folder below the Explorer root, as editors' Collapse All does. */
  const collapseAll = () => {
    const keep = new Set(
      revealParents(`${plainPath(rootPath)}/x`, rootPath).map(
        (path) => `${plainPath(path)}/`,
      ),
    );
    keep.add("/");
    const rows = model.getVisibleRows(0, model.getVisibleCount());
    for (const row of [...rows].reverse()) {
      if (row.kind !== "directory" || !row.isExpanded || keep.has(row.path))
        continue;
      const item = model.getItem(row.path);
      if (item && "collapse" in item) item.collapse();
    }
  };
  /** Page expanded folders as their last loaded row approaches the viewport.
   * Selection is independent: scrolling must also finish an unselected folder.
   * Agar owns request deduplication, errors and Computer/grant scope changes. */
  const loadNearEnd = (lastVisibleIndex: number) => {
    if (snapshot.busy || snapshot.failure) return;
    const latest = new Map<
      string,
      { offset: number; listing: ComputerListing }
    >();
    for (const { request, listing } of snapshot.listings) {
      if ((latest.get(request.path)?.offset ?? -1) < request.offset)
        latest.set(request.path, { offset: request.offset, listing });
    }
    const rows = model.getVisibleRows(0, model.getVisibleCount());
    for (const [path, { listing }] of latest) {
      if (listing.nextOffset === null) continue;
      const folder = path === "/" ? "/" : `${plainPath(path)}/`;
      const directory = rows.find((row) => row.path === folder);
      if (!directory?.isExpanded) continue;
      let end = directory.index;
      for (const row of rows) if (row.path.startsWith(folder)) end = row.index;
      if (end <= lastVisibleIndex) requestPage(path, listing.nextOffset);
    }
  };
  return {
    model,
    page,
    loadNext,
    error: snapshot.failure
      ? `${describeAppError(snapshot.failure).message} Your open files remain available.`
      : "",
    busy: snapshot.busy,
    rootEmpty,
    reloadRoot,
    forgetEntry,
    noteCreated,
    loadNearEnd,
    revertMoves,
    collapseAll,
    // Pierre selects the row synchronously when rename starts. That selection
    // is an editing intent; opening the file would steal the rename input's focus.
    startRenaming: (path: string) => {
      selectingForRename.current = true;
      try {
        return model.startRenaming(path);
      } finally {
        selectingForRename.current = false;
      }
    },
    kindOf: (path: string): "file" | "directory" | null => {
      if (model.getItem(`${plainPath(path)}/`)) return "directory";
      return model.getItem(path) ? "file" : null;
    },
    /** Show a file in the tree and move keyboard focus to it. */
    reveal: (path: string) => {
      for (const parent of revealParents(path, rootPath)) {
        const directory = model.getItem(`${plainPath(parent)}/`);
        if (directory && "expand" in directory) directory.expand();
      }
      model.scrollToPath(path, { focus: true, offset: "center" });
    },
    focusedRow: () => model.getFocusedPath(),
  };
}
