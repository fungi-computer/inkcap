import { useAppHeaderRef } from "@fungi.computer/caps/components/app-header";
import type { CurrentText } from "./file-source.js";
import { useQuery } from "@tanstack/react-query";
import { describeAppError } from "@fungi.computer/agar/errors";
import { FailureLine } from "@fungi.computer/caps/components/failure-line";
import { directoryQuery } from "@fungi.computer/agar/computer-tree";
import { computerWriteFile } from "@fungi.computer/agar/computer";
import {
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  CopyX,
  FileCode2,
  FileDiff,
  FilePlus2,
  ListX,
  PanelLeft,
  Search,
  X,
} from "lucide-react";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { EditorLoading } from "./editor-loading.js";
import { Button } from "@fungi.computer/caps/components/button";
import { CountBadge } from "@fungi.computer/caps/components/count-badge";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { InkcapEmptyState, type EmptyStateAction } from "./InkcapEmptyState.js";
import { QuickOpen, type QuickOpenSource } from "./QuickOpen.js";
import { SearchFiles } from "./SearchFiles.js";
import type { TextReveal } from "./FileTab.js";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@fungi.computer/caps/components/tabs";
import { DiffTab, diffTabValue } from "./DiffTab.js";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@fungi.computer/caps/components/dialog";
import { useWindowStatus } from "@fungi.computer/agar/react";
import {
  messageNotice,
  typedFailureNotice,
  type NoticeInput,
} from "@fungi.computer/agar/notices";
import {
  directoryForTreePath,
  directoryWithin,
  resolveComputerPath,
} from "./tree-path.js";
import { repositoryFilePath } from "@fungi.computer/agar/roles/files";
import type { FileSaveResult } from "@fungi.computer/agar/roles/files";
import {
  TAB_ACTION_LEADER_KEYS,
  type InkcapTabAction,
} from "./command-catalog.js";
import { type InkcapSaveBinding } from "./commands.js";
import { useUnsavedPageGuard } from "@fungi.computer/agar/react";
import { DraftOffer } from "./DraftOffer.js";
import type { StoredDraft } from "./draft-backup.js";
import type { Connection, InkcapContext, Tab } from "./InkcapApp.js";
import { languageLabel } from "./language-label.js";
import { TREE_ROW_HEIGHT_PX, type TreeMove } from "./useInkcapTreeModel.js";
import type { TreeRequest } from "./InkcapFileTree.js";
import {
  bindingKeys,
  leaderChordText,
  leaderKeys,
  leaderText,
  QUICK_OPEN_BINDING,
} from "./platform-keys.js";
import { EntryMenu, type MenuAnchor } from "./EntryMenu.js";

const FileTab = lazy(async () => {
  const module = await import("./FileTab.js");
  return { default: module.FileTab };
});

const InkcapFileTree = lazy(async () => {
  const module = await import("./InkcapFileTree.js");
  return { default: module.InkcapFileTree };
});

export type InkcapViewModel = {
  fileTree?: (
    onOpenFile: (path: string) => void,
    narrow: boolean,
  ) => React.ReactNode;
  sourceLabel?: string;
  connection: Connection | null;
  selectedConnection: Connection | null;
  canList: boolean;
  context: InkcapContext;
  // A load failure the host cannot toast away (repository snapshot); action
  // failures are host toasts.
  error?: string;
  downloadedFile: { tabKey: number; name: string } | null;
  repositoryStatus?: string;
  repositoryStates?: ReadonlyMap<string, FileSaveResult>;
  tabs: Tab[];
  active: number | null;
  closing: number | null;
  windowClosing: boolean;
  windowCloseSaving: boolean;
  requestWindowClose: (mode?: "automatic") => Promise<boolean>;
  onSaveWindowClose: () => void;
  onDiscardWindowClose: () => void;
  onCancelWindowClose: () => void;
  onNewDraft: () => void;
  /** Counts File, Open File requests; each one reveals Explorer. */
  browseRequest: number;
  /** Counts Go to File requests; each one opens quick open. */
  quickOpenRequest: number;
  /** Asks to open Find in Files; a new number opens it. */
  searchRequest?: number;
  onSearchFiles?: () => void;
  /** An Explorer file action the palette asked for. */
  treeRequest?: TreeRequest | null;
  /** Open tabs follow files the Explorer moved or renamed. */
  onTreeMoved?: (moves: readonly TreeMove[]) => void;
  /** Open tabs follow a file the Explorer deleted. */
  onTreeDeleted?: (path: string) => void;
  onTreeRequestHandled?: () => void;
  /** Run a tab action, such as Close Others, on one tab or the active one. */
  onTabAction?: (action: InkcapTabAction, tabKey?: number) => void;
  /** Copy a tab's path or reveal it in the Explorer. */
  onTabFileAction?: (
    action: "copy-path" | "copy-relative-path" | "reveal" | "download",
    tab: Tab,
  ) => void;
  /** Files opened lately on this Computer, newest first, for Go to file. */
  recentFiles?: readonly string[];
  /** A tab's file on the Explorer's Computer, or null for a draft. */
  tabFile?: (tab: Tab) => string | null;
  /** The files of a source that is not a Computer folder (a repository), by path. */
  listedFiles?: readonly string[];
  onChooseComputer: () => void;
  onOpenFile: (path: string) => Promise<void>;
  onActivate: (tabKey: number) => void;
  onClose: (tabKey: number) => void;
  onSaveClose: (tabKey: number) => void;
  onDiscardClose: (tabKey: number) => void;
  onCancelClose: () => void;
  /** Unsaved text from before, waiting for the person's choice. */
  draftOffer?: StoredDraft | null;
  draftRestoring?: boolean;
  onRestoreDraft?: (draft: StoredDraft) => void;
  onDiscardDraft?: (draft: StoredDraft) => void;
  onPostponeDraft?: (draft: StoredDraft) => void;
  /** A tab's unsaved text changed; null once it has none. */
  onUnsaved?: (
    tab: Tab,
    edits: Readonly<{ path: string; text: string; saved: string }> | null,
  ) => void;
  /** Download the text on screen, for a file that cannot be saved. */
  onDownload?: (tab: Tab, contents: string) => Promise<void>;
  onReopen: (tab: Tab) => void;
  /** Save under another name; without `replace` a taken name answers `exists`. */
  onSaveAs: (
    tab: Tab,
    path: string,
    contents: string,
    replace: boolean,
  ) => Promise<"saved" | "exists">;
  onPathChange: (tab: Tab, path: string) => void;
  onStatus: (tab: Tab, dirty: boolean, saving: boolean) => void;
  onSaveBinding: (
    tabKey: number,
    binding: InkcapSaveBinding | undefined,
  ) => void;
  onSaved: (name: string, downloaded: boolean) => void;
  /** What failed and why, from an open file, for the host toast. */
  onActionFailed: (failure: NoticeInput) => void;
  onWrite: (
    tab: Tab,
    contents: string,
    expectedContent: string,
  ) => Promise<void>;
  onOverwrite: (tab: Tab, contents: string) => Promise<void>;
  onReadCurrent: (tab: Tab) => Promise<CurrentText>;
};

export function InkcapView({
  model,
}: {
  model: InkcapViewModel;
}): React.JSX.Element {
  const headerRef = useAppHeaderRef();
  // A reload or a closed browser tab asks first while anything is unsaved.
  useUnsavedPageGuard(model.tabs.some((tab) => tab.dirty));
  const [explorerChoice, setExplorerChoice] = useState<boolean | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  // Whether the tab strip scrolls: then some open files are off-screen.
  const [tabsOverflow, setTabsOverflow] = useState(false);
  const [tabMenu, setTabMenu] = useState<{
    tab: Tab;
    anchor: MenuAnchor;
  } | null>(null);
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !("ResizeObserver" in globalThis)) return;
    const measure = () => {
      setNarrow(element.clientWidth <= 576);
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const [treeLoadRequested, setTreeLoadRequested] = useState(false);
  // Changed files open as diff tabs beside the file tabs; one is shown at a time.
  const [diffs, setDiffs] = useState<string[]>([]);
  const [activeDiff, setActiveDiff] = useState<string | null>(null);
  const diffScope = `${model.selectedConnection?.app.identity.surfaceId ?? ""}:${model.context.computerId ?? ""}:${model.context.projectPath}`;
  useEffect(() => {
    setDiffs([]);
    setActiveDiff(null);
  }, [diffScope]);
  const diffApp = model.selectedConnection?.app ?? null;
  const openDiff = (path: string): void => {
    setDiffs((current) =>
      current.includes(path) ? current : [...current, path],
    );
    setActiveDiff(path);
    setFilesOpen(false);
  };
  const closeDiff = (path: string): void => {
    setDiffs((current) => current.filter((candidate) => candidate !== path));
    setActiveDiff((current) => (current === path ? null : current));
  };
  const [selectedTreePath, setSelectedTreePath] = useState<string | null>(null);
  const canBrowseFiles =
    model.canList &&
    model.selectedConnection !== null &&
    model.context.computerId !== null &&
    !model.selectedConnection.source;
  const listing = useQuery(
    directoryQuery(
      canBrowseFiles ? (model.selectedConnection?.app ?? null) : null,
      model.context.projectPath,
    ),
  );
  const savedFiles =
    listing.data?.entries.filter((entry) => entry.type === "file") ?? [];
  // A Computer with nothing in it yet gets the whole window for the first
  // file; the column opens once there is something to browse. An explicit
  // toggle always wins.
  const nothingToBrowse =
    canBrowseFiles &&
    model.tabs.length === 0 &&
    (listing.isPending ||
      (listing.isSuccess && listing.data.entries.length === 0));
  const explorer = explorerChoice ?? !nothingToBrowse;
  const setExplorer = (next: boolean | ((value: boolean) => boolean)): void => {
    setExplorerChoice(typeof next === "function" ? next(explorer) : next);
  };
  const handledBrowse = useRef(model.browseRequest);
  useEffect(() => {
    if (handledBrowse.current === model.browseRequest) return;
    handledBrowse.current = model.browseRequest;
    if (narrow) setFilesOpen(true);
    else setExplorerChoice(true);
  }, [model.browseRequest, narrow]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const quickOpenApp = canBrowseFiles
    ? model.selectedConnection?.app
    : undefined;
  const quickOpenSource = useMemo<QuickOpenSource | null>(() => {
    if (model.listedFiles !== undefined)
      return { kind: "listed", paths: model.listedFiles };
    return quickOpenApp
      ? { kind: "computer", app: quickOpenApp, root: model.context.projectPath }
      : null;
  }, [model.listedFiles, quickOpenApp, model.context.projectPath]);
  const [searchOpen, setSearchOpen] = useState(false);
  const handledSearch = useRef(model.searchRequest);
  useEffect(() => {
    if (handledSearch.current === model.searchRequest) return;
    handledSearch.current = model.searchRequest;
    if (!quickOpenSource) return;
    setPaletteOpen(false);
    setSearchOpen(true);
  }, [model.searchRequest, quickOpenSource]);
  // A search result opens its file with the match selected.
  const [reveal, setReveal] = useState<
    (TextReveal & Readonly<{ path: string }>) | null
  >(null);
  const handledQuickOpen = useRef(model.quickOpenRequest);
  useEffect(() => {
    if (handledQuickOpen.current === model.quickOpenRequest) return;
    handledQuickOpen.current = model.quickOpenRequest;
    if (quickOpenSource) setPaletteOpen(true);
  }, [model.quickOpenRequest, quickOpenSource]);
  const repository = model.selectedConnection?.source?.kind === "repository";
  const canCreateFile =
    model.canList &&
    model.selectedConnection !== null &&
    model.context.computerId !== null &&
    !model.selectedConnection.source &&
    model.selectedConnection.app.capabilities.has(computerWriteFile);
  const [creationRequest, setCreationRequest] = useState<{
    kind: "file" | "folder";
    name?: string;
    immediate?: boolean;
  } | null>(null);
  const openFiles = (): void => {
    setTreeLoadRequested(true);
    if (narrow) setFilesOpen(true);
    else setExplorer(true);
  };
  // Open file finds a file by name; the Files column stays one click away.
  const openFileAction: EmptyStateAction = {
    label: "Open file",
    onSelect: () => {
      if (quickOpenSource) setPaletteOpen(true);
      else openFiles();
    },
    keys:
      narrow || !quickOpenSource ? undefined : bindingKeys(QUICK_OPEN_BINDING),
  };
  // A named file is created as chosen; without a name the person types one.
  const startNewFile = (name?: string): void => {
    openFiles();
    setCreationRequest(
      name === undefined
        ? { kind: "file" }
        : { kind: "file", name, immediate: true },
    );
  };
  const id = useId();
  const explorerDirectory = (tab: Tab): string =>
    selectedTreePath &&
    model.selectedConnection &&
    (tab.connection === null || tab.connection === model.selectedConnection)
      ? directoryWithin(selectedTreePath, model.context.projectPath)
      : tab.path.startsWith("/")
        ? directoryForTreePath(tab.path)
        : model.context.projectPath;
  const downloadsFor = (tab: Tab): boolean => {
    const target = tab.connection ?? model.selectedConnection;
    return (
      !target ||
      (target.source?.kind !== "repository" &&
        target.app.context.get().computerId === null)
    );
  };
  const saveAsDirectory = (tab: Tab): string | null => {
    const target = tab.connection ?? model.selectedConnection;
    if (!target) return null;
    const directory = explorerDirectory(tab);
    return target.source?.kind === "repository"
      ? directory.replace(/^\/+/u, "") || null
      : directory;
  };
  const savePath = (tab: Tab, path: string): string => {
    const directory = explorerDirectory(tab);
    return (tab.connection ?? model.selectedConnection)?.source?.kind ===
      "repository"
      ? repositoryFilePath.parse(path.trim())
      : tab.connection || model.selectedConnection
        ? resolveComputerPath(path, directory)
        : path.trim();
  };
  const computer =
    model.sourceLabel ?? model.context.computerName ?? "Computer";
  const dirty = model.tabs.filter((tab) => tab.dirty).length;
  // The shell's window status bar shows these beside the window's Computer.
  // A failure the host cannot toast away (a repository snapshot) is one toast.
  const noticeApp = (model.selectedConnection ?? model.connection)?.app;
  useEffect(() => {
    if (!model.error || !noticeApp) return;
    void noticeApp.ui
      .notify(messageNotice(model.error, "error", { reach: "desktop" }))
      .catch((cause: unknown) => {
        console.error("Inkcap error toast failed", cause);
      });
  }, [model.error, noticeApp]);
  const active = model.tabs.find((tab) => tab.tabKey === model.active);
  const focusedPath = active?.path;
  const saveStatus = dirty
    ? `${String(dirty)} unsaved`
    : model.downloadedFile?.tabKey === model.active
      ? `Downloaded ${model.downloadedFile.name}`
      : (model.repositoryStatus ??
        (model.tabs.length ? "All changes saved" : null));
  useWindowStatus(model.connection?.app, [
    ...(focusedPath === undefined
      ? []
      : [{ kind: "text" as const, id: "path", text: focusedPath }]),
    ...(model.tabs.length === 0
      ? []
      : [
          {
            kind: "text" as const,
            id: "documents",
            priority: "low" as const,
            text: `${String(model.tabs.length)} ${model.tabs.length === 1 ? "open file" : "open files"}`,
          },
        ]),
    ...(saveStatus === null
      ? []
      : [
          {
            kind: "text" as const,
            id: "save",
            text: saveStatus,
            end: true,
          },
        ]),
    // An image or video preview has no language to name.
    ...(focusedPath === undefined || active?.previewKind !== undefined
      ? []
      : [
          {
            kind: "text" as const,
            id: "language",
            priority: "low" as const,
            text: languageLabel(focusedPath),
            end: true,
          },
        ]),
  ]);
  // A strip with more tabs than room scrolls. Keep the open file's tab, with
  // its close button, fully inside the strip by the shortest scroll that rests
  // on a whole tab's edge; a neighbour that does not fit hides whole, and the
  // edge fade says the strip scrolls. Mark which sides hide tabs so CSS fades
  // only those. A phone hides the strip behind the file switcher. Tab widths
  // settle after first paint (fonts, names), so a resize of
  // the strip or any tab repeats it.
  useEffect(() => {
    const strip = root.current?.querySelector<HTMLElement>(".inkcap-tabs");
    if (!strip) return;
    const mark = () => {
      const max = strip.scrollWidth - strip.clientWidth;
      strip.toggleAttribute("data-overflow-start", strip.scrollLeft > 1);
      strip.toggleAttribute("data-overflow-end", strip.scrollLeft < max - 1);
      setTabsOverflow(max > 1);
    };
    // Rest only on a whole tab's edge. A strip that scrolls gets just enough
    // room after its last tab to bring that tab's edge to the start, so the
    // tab before it can always hide whole, close button and all.
    const padTail = () => {
      const tabs = Array.from(
        strip.querySelectorAll<HTMLElement>('[role="tab"]'),
      );
      const firstTab = tabs.at(0);
      const lastTab = tabs.at(-1);
      const lastClose = lastTab?.nextElementSibling;
      let tail = "";
      if (firstTab && lastTab && lastClose instanceof HTMLElement) {
        const content =
          lastClose.offsetLeft + lastClose.offsetWidth - firstTab.offsetLeft;
        const lastWidth =
          lastClose.offsetLeft + lastClose.offsetWidth - lastTab.offsetLeft;
        if (content > strip.clientWidth)
          tail = `${String(Math.max(0, strip.clientWidth - lastWidth))}px`;
      }
      strip.style.paddingInlineEnd = tail;
    };
    const reveal = () => {
      padTail();
      const tab = strip.querySelector<HTMLElement>('[aria-selected="true"]');
      const first = strip.firstElementChild;
      const close = tab?.nextElementSibling;
      if (tab && first instanceof HTMLElement && close instanceof HTMLElement) {
        const left = tab.offsetLeft - first.offsetLeft;
        const right = close.offsetLeft + close.offsetWidth - first.offsetLeft;
        if (left < strip.scrollLeft) strip.scrollLeft = left;
        else if (right > strip.scrollLeft + strip.clientWidth) {
          // Land on a whole tab's edge, never mid-tab: a cut tab may show only
          // its close button.
          const need = right - strip.clientWidth;
          const edges = Array.from(
            strip.querySelectorAll<HTMLElement>('[role="tab"]'),
          )
            .map((child) => child.offsetLeft - first.offsetLeft)
            .filter((edge) => edge >= need && edge <= left);
          strip.scrollLeft = edges[0] ?? left;
        }
      }
      mark();
    };
    reveal();
    strip.addEventListener("scroll", mark, { passive: true });
    const observer =
      "ResizeObserver" in globalThis ? new ResizeObserver(reveal) : null;
    observer?.observe(strip);
    for (const child of strip.children) observer?.observe(child);
    return () => {
      strip.removeEventListener("scroll", mark);
      observer?.disconnect();
    };
  }, [model.active, model.tabs.length, narrow, activeDiff, diffs.length]);
  useEffect(() => {
    setSelectedTreePath(null);
  }, [
    model.selectedConnection?.app.identity.surfaceId,
    model.context.computerId,
    model.context.projectPath,
  ]);
  useEffect(() => {
    if (
      explorer &&
      model.selectedConnection &&
      model.context.computerId !== null &&
      model.canList
    )
      setTreeLoadRequested(true);
  }, [
    explorer,
    model.canList,
    model.context.computerId,
    model.selectedConnection,
  ]);
  const openFile = (path: string): void => {
    model.onOpenFile(path).catch((cause: unknown) => {
      model.onActionFailed(
        typedFailureNotice("The file could not be opened", cause, {
          reach: "desktop",
        }),
      );
    });
  };
  const fileTree = model.fileTree?.((path) => {
    openFile(path);
    setFilesOpen(false);
  }, narrow) ?? (
    <FileTreePane
      model={model}
      narrow={narrow}
      treeLoadRequested={treeLoadRequested}
      active={active}
      computer={computer}
      onOpenFile={(path) => {
        setActiveDiff(null);
        openFile(path);
        setFilesOpen(false);
      }}
      onOpenDiff={openDiff}
      activeDiff={activeDiff}
      onSelectPath={setSelectedTreePath}
      creationRequest={creationRequest}
      onCreationRequestHandled={() => {
        setCreationRequest(null);
      }}
      onDismissExplorerDialog={() => {
        setFilesOpen(false);
      }}
    />
  );
  return (
    <main
      ref={root}
      className="inkcap-app"
      data-narrow={narrow ? "" : undefined}
      aria-label="Inkcap editor"
      onKeyDown={(event) => {
        // Native editor events cross its shadow root with a custom-element target.
        // Keep text entry out of surrounding workbench/host keyboard shortcuts.
        if (
          event.nativeEvent
            .composedPath()
            .some(
              (node) => node instanceof HTMLElement && node.isContentEditable,
            )
        ) {
          event.stopPropagation();
        }
      }}
    >
      {searchOpen && quickOpenSource ? (
        <SearchFiles
          source={quickOpenSource}
          onClose={() => {
            setSearchOpen(false);
          }}
          onOpenMatch={(path, match) => {
            setActiveDiff(null);
            openFile(path);
            setReveal((last) => ({
              path,
              line: match.line,
              character: match.character,
              sequence: (last?.sequence ?? 0) + 1,
            }));
          }}
        />
      ) : null}
      {paletteOpen && quickOpenSource ? (
        <QuickOpen
          source={quickOpenSource}
          recent={model.recentFiles}
          onClose={() => {
            setPaletteOpen(false);
          }}
          onOpenFile={(path) => {
            setActiveDiff(null);
            openFile(path);
          }}
        />
      ) : null}
      <div className="inkcap-work" data-explorer={explorer}>
        {narrow ? null : (
          <div
            className="inkcap-explorer"
            id={`${id}-explorer`}
            hidden={!explorer}
          >
            {fileTree}
          </div>
        )}
        <Tabs
          className="inkcap-editors"
          value={
            activeDiff !== null
              ? diffTabValue(activeDiff)
              : model.active === null
                ? ""
                : String(model.active)
          }
          onValueChange={(value) => {
            const diff = diffs.find(
              (candidate) => diffTabValue(candidate) === value,
            );
            if (diff !== undefined) {
              setActiveDiff(diff);
              return;
            }
            setActiveDiff(null);
            const tab = model.tabs.find(
              (candidate) => String(candidate.tabKey) === value,
            );
            if (tab) model.onActivate(tab.tabKey);
          }}
        >
          <div className="inkcap-tab-bar" ref={headerRef}>
            {narrow ? (
              <Dialog open={filesOpen} onOpenChange={setFilesOpen}>
                <DialogTrigger
                  render={
                    <Button
                      size="sm"
                      variant="ghost"
                      className="inkcap-files-button"
                    >
                      <PanelLeft aria-hidden="true" />
                      <span className="sr-only">Files</span>
                    </Button>
                  }
                />
                <DialogContent className="inkcap-explorer-dialog">
                  <DialogHeader>
                    <DialogTitle>Files</DialogTitle>
                    <DialogDescription>
                      {`Browse files on ${
                        model.sourceLabel ??
                        (!model.selectedConnection ||
                        model.context.computerId === null
                          ? "your Computer"
                          : computer)
                      }.`}
                    </DialogDescription>
                  </DialogHeader>
                  {fileTree}
                  <DialogFooter>
                    <DialogClose render={<Button variant="outline" />}>
                      Close
                    </DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                className="inkcap-explorer-toggle inkcap-files-button"
                title={explorer ? "Hide file explorer" : "Show file explorer"}
                aria-expanded={explorer}
                aria-controls={`${id}-explorer`}
                onClick={() => {
                  setExplorer((value) => !value);
                }}
              >
                <PanelLeft aria-hidden="true" />
                <span className="sr-only">Files</span>
              </Button>
            )}
            {narrow && (model.tabs.length > 0 || diffs.length > 0) ? (
              <FileSwitcher
                tabs={model.tabs}
                diffs={diffs}
                active={model.active}
                activeDiff={activeDiff}
                onActivate={(tab) => {
                  setActiveDiff(null);
                  model.onActivate(tab.tabKey);
                }}
                onActivateDiff={setActiveDiff}
                onClose={(tab) => {
                  model.onClose(tab.tabKey);
                }}
                onCloseDiff={closeDiff}
                onCloseOthers={(tab) => {
                  model.onTabAction?.("close-others", tab.tabKey);
                }}
                onCloseAll={() => {
                  model.onTabAction?.("close-all");
                }}
                onNewDraft={model.onNewDraft}
              />
            ) : null}
            <TabsList
              className="inkcap-tabs gap-0"
              aria-label="Editor tabs"
              // A phone lists open files in the switcher alone, so assistive
              // tech meets one list, never two.
              hidden={narrow}
              aria-hidden={narrow ? true : undefined}
            >
              {model.tabs.map((tab) => (
                <Fragment key={tab.tabKey}>
                  <TabsTrigger
                    className="inkcap-tab inkcap-tab-file"
                    value={String(tab.tabKey)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setTabMenu({
                        tab,
                        anchor: {
                          top: event.clientY,
                          left: event.clientX,
                          width: 0,
                          height: 0,
                        },
                      });
                    }}
                    onAuxClick={(event) => {
                      // A middle click closes a tab, as in every editor.
                      if (event.button !== 1) return;
                      event.preventDefault();
                      model.onClose(tab.tabKey);
                    }}
                    title={
                      tab.connection?.source
                        ? `${tab.path} · ${tab.connection.source.label}`
                        : tab.path
                    }
                  >
                    <FileCode2 aria-hidden="true" />
                    <span>{tab.path.split("/").at(-1)}</span>
                    {tab.dirty ? (
                      <span
                        className="inkcap-dirty"
                        aria-label="Unsaved changes"
                      />
                    ) : null}
                  </TabsTrigger>
                  <IconButton
                    size="responsive"
                    variant="ghost"
                    icon={<X />}
                    aria-label={`Close ${tab.path}`}
                    title="Close"
                    onClick={() => {
                      model.onClose(tab.tabKey);
                    }}
                  />
                </Fragment>
              ))}
              {diffs.map((path) => (
                <Fragment key={path}>
                  <TabsTrigger
                    className="inkcap-tab"
                    value={diffTabValue(path)}
                    title={`Changes to ${path}`}
                    aria-label={`Changes to ${path}`}
                  >
                    <FileDiff aria-hidden="true" />
                    <span>{path.split("/").at(-1)} (changes)</span>
                  </TabsTrigger>
                  <IconButton
                    size="responsive"
                    variant="ghost"
                    icon={<X />}
                    aria-label={`Close changes to ${path}`}
                    onClick={() => {
                      closeDiff(path);
                    }}
                  />
                </Fragment>
              ))}
            </TabsList>
            <div className="inkcap-tab-actions">
              {tabsOverflow && !narrow ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        size="sm"
                        variant="ghost"
                        className="inkcap-tab-list"
                        aria-label={`Open files, ${String(model.tabs.length + diffs.length)}`}
                        title="Open files"
                      >
                        <CountBadge
                          count={model.tabs.length + diffs.length}
                          aria-hidden="true"
                        />
                        <ChevronDown aria-hidden="true" />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="inkcap-menu">
                    <DropdownMenuRadioGroup
                      value={
                        activeDiff !== null
                          ? `diff:${activeDiff}`
                          : `tab:${String(model.active)}`
                      }
                    >
                      {model.tabs.map((tab) => (
                        <DropdownMenuRadioItem
                          key={tab.tabKey}
                          value={`tab:${String(tab.tabKey)}`}
                          title={tab.path}
                          closeOnClick
                          onSelect={() => {
                            setActiveDiff(null);
                            model.onActivate(tab.tabKey);
                          }}
                        >
                          {tab.path.split("/").at(-1)}
                        </DropdownMenuRadioItem>
                      ))}
                      {diffs.map((path) => (
                        <DropdownMenuRadioItem
                          key={`diff:${path}`}
                          value={`diff:${path}`}
                          title={`Changes to ${path}`}
                          closeOnClick
                          onSelect={() => {
                            setActiveDiff(path);
                          }}
                        >
                          {path.split("/").at(-1)} (changes)
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
              {narrow && quickOpenSource ? (
                <IconButton
                  size="responsive"
                  variant="ghost"
                  icon={<Search />}
                  aria-label="Go to file"
                  title="Go to file"
                  onClick={() => {
                    setPaletteOpen(true);
                  }}
                />
              ) : null}
              {/* A phone with files open offers New draft in the switcher. */}
              {narrow && model.tabs.length + diffs.length > 0 ? null : (
                <IconButton
                  size="responsive"
                  icon={<FilePlus2 />}
                  aria-label="New draft"
                  title={`New draft (${leaderText()}, then N)`}
                  onClick={model.onNewDraft}
                />
              )}
              <span className="inkcap-menu-slot" ref={setMenuSlot} />
            </div>
          </div>
          {diffApp
            ? diffs.map((path) => (
                <DiffTab
                  key={path}
                  app={diffApp}
                  rootPath={model.context.projectPath}
                  path={path}
                  narrow={narrow}
                  onOpenFile={(file) => {
                    setActiveDiff(null);
                    openFile(file);
                  }}
                />
              ))
            : null}
          {model.tabs.map((tab) => (
            <Suspense
              key={tab.tabKey}
              fallback={
                activeDiff === null && model.active === tab.tabKey ? (
                  <EditorLoading />
                ) : null
              }
            >
              <FileTab
                path={tab.path}
                reveal={reveal?.path === tab.path ? reveal : undefined}
                initial={tab.initial}
                active={model.active === tab.tabKey}
                menuSlot={menuSlot}
                narrow={narrow}
                local={tab.connection === null}
                savable={
                  tab.connection === null || isConnectionUsable(tab.connection)
                }
                sourceLabel={
                  (tab.connection ?? model.selectedConnection)?.source?.kind ===
                  "repository"
                    ? (tab.connection ?? model.selectedConnection)?.source
                        ?.label
                    : undefined
                }
                previewUrl={tab.previewUrl}
                previewKind={tab.previewKind}
                savedCopy={tab.savedCopy === true}
                target={tab.target}
                restored={tab.restored}
                onUnsaved={(edits) => {
                  model.onUnsaved?.(tab, edits);
                }}
                onDownload={
                  tab.connection?.source?.kind === "repository" &&
                  model.onDownload
                    ? (contents) =>
                        model.onDownload?.(tab, contents) ?? Promise.resolve()
                    : undefined
                }
                syncConflict={
                  tab.connection?.source !== undefined &&
                  model.repositoryStates?.get(
                    `${tab.connection.source.id}:${tab.path}`,
                  )?.kind === "conflict"
                }
                tabKey={tab.tabKey}
                onSaveBinding={model.onSaveBinding}
                onReopen={
                  tab.connection === null
                    ? undefined
                    : () => {
                        model.onReopen(tab);
                      }
                }
                saveAsDirectory={saveAsDirectory(tab)}
                downloads={downloadsFor(tab)}
                onSaved={model.onSaved}
                onFailure={model.onActionFailed}
                onSaveAs={async (path, contents, replace) => {
                  const acceptedPath = savePath(tab, path);
                  return (await model.onSaveAs(
                    tab,
                    acceptedPath,
                    contents,
                    replace,
                  )) === "exists"
                    ? { kind: "exists" }
                    : { kind: "saved", path: acceptedPath };
                }}
                onPathChange={(path) => {
                  model.onPathChange(tab, path);
                }}
                onStatus={(dirty, saving) => {
                  model.onStatus(tab, dirty, saving);
                }}
                write={(contents, expectedContent) =>
                  model.onWrite(tab, contents, expectedContent)
                }
                overwrite={(contents) => model.onOverwrite(tab, contents)}
                readCurrent={() => model.onReadCurrent(tab)}
              />
            </Suspense>
          ))}
          {model.tabs.length === 0 &&
          diffs.length === 0 &&
          listing.isError &&
          (!explorer || (narrow && !filesOpen)) ? (
            <FailureLine
              message={describeAppError(listing.error).message}
              onRetry={() => {
                void listing.refetch();
              }}
            />
          ) : model.tabs.length === 0 && diffs.length === 0 ? (
            <InkcapEmptyState
              title={
                repository
                  ? "Open a repository file"
                  : savedFiles.length > 0
                    ? "Open a saved file"
                    : !canCreateFile
                      ? "Write a draft"
                      : "Start your first file"
              }
              description={
                repository
                  ? "Browse the repository to choose a file to edit."
                  : savedFiles.length > 0
                    ? "Your files are saved here. Choose one to keep working."
                    : !canCreateFile
                      ? canBrowseFiles
                        ? "This folder is read-only. Open a file or write a draft."
                        : "Drafts stay in this window until you save them."
                      : "Write notes or code and save them here."
              }
              actions={
                repository
                  ? [openFileAction]
                  : [
                      ...(canCreateFile
                        ? [
                            {
                              label: "New file",
                              onSelect: () => {
                                startNewFile();
                              },
                            },
                          ]
                        : []),
                      {
                        label: "New draft",
                        onSelect: model.onNewDraft,
                        keys: narrow ? undefined : [...leaderKeys(), "N"],
                      },
                      ...(canBrowseFiles ? [openFileAction] : []),
                    ]
              }
              filesLabel={
                savedFiles.length > 0 ? "In this folder" : "Start with"
              }
              files={
                repository
                  ? []
                  : savedFiles.length > 0
                    ? savedFiles.slice(0, 6).map((entry) => ({
                        name: entry.name,
                        onSelect: () => {
                          openFile(
                            resolveComputerPath(
                              entry.name,
                              model.context.projectPath,
                            ),
                          );
                        },
                      }))
                    : canCreateFile
                      ? ["notes.md", "todo.md", "ideas.md"].map((name) => ({
                          name,
                          onSelect: () => {
                            startNewFile(name);
                          },
                        }))
                      : []
              }
            />
          ) : null}
        </Tabs>
      </div>
      {tabMenu ? (
        <EntryMenu
          anchor={tabMenu.anchor}
          label={`${tabMenu.tab.path.split("/").at(-1) ?? ""} tab actions`}
          groups={tabMenuGroups(model, tabMenu.tab)}
          onClose={() => {
            setTabMenu(null);
          }}
        />
      ) : null}
      <DraftOffer
        draft={model.draftOffer ?? null}
        busy={model.draftRestoring === true}
        onRestore={() => {
          if (model.draftOffer) model.onRestoreDraft?.(model.draftOffer);
        }}
        onDiscard={() => {
          if (model.draftOffer) model.onDiscardDraft?.(model.draftOffer);
        }}
        onLater={() => {
          if (model.draftOffer) model.onPostponeDraft?.(model.draftOffer);
        }}
      />
      <UnsavedDialog
        open={model.windowClosing || model.closing !== null}
        all={model.windowClosing}
        reviewWhileSaving={
          model.windowClosing
            ? model.tabs.some(
                (tab) =>
                  tab.connection === null ||
                  tab.connection.source?.kind === "repository",
              )
            : model.tabs.some(
                (tab) =>
                  tab.tabKey === model.closing &&
                  tab.connection?.source?.kind === "repository",
              )
        }
        busy={
          model.windowCloseSaving ||
          model.tabs.some(
            (tab) => tab.tabKey === model.closing && tab.target.saving,
          )
        }
        onSave={
          model.windowClosing
            ? model.onSaveWindowClose
            : () => {
                if (model.closing !== null) model.onSaveClose(model.closing);
              }
        }
        onDiscard={
          model.windowClosing
            ? model.onDiscardWindowClose
            : () => {
                if (model.closing !== null) model.onDiscardClose(model.closing);
              }
        }
        onCancel={
          model.windowClosing ? model.onCancelWindowClose : model.onCancelClose
        }
      />
    </main>
  );
}

/** The Explorer pane: loading, denied-access, or the real file tree. */
function FileTreePane({
  model,
  narrow,
  treeLoadRequested,
  active,
  computer,
  onOpenFile,
  onOpenDiff,
  activeDiff,
  onSelectPath,
  creationRequest,
  onCreationRequestHandled,
  onDismissExplorerDialog,
}: {
  model: InkcapViewModel;
  narrow: boolean;
  treeLoadRequested: boolean;
  active: Tab | undefined;
  computer: string;
  onOpenFile: (path: string) => void;
  onOpenDiff: (path: string) => void;
  activeDiff: string | null;
  onSelectPath: (path: string) => void;
  creationRequest: {
    kind: "file" | "folder";
    name?: string;
    immediate?: boolean;
  } | null;
  onCreationRequestHandled: () => void;
  onDismissExplorerDialog: () => void;
}): React.JSX.Element {
  // A moved folder leaves its expanded listings stale; a new tree re-reads them.
  if (
    !model.selectedConnection ||
    model.context.computerId === null ||
    !model.canList
  )
    return (
      <EmptyState
        className="inkcap-tree inkcap-access"
        aria-label="File tree"
        variant="quiet"
        title={
          !model.selectedConnection
            ? "No Computer connected"
            : model.context.computerId === null
              ? "No Computer selected"
              : "Files unavailable"
        }
        description={
          !model.selectedConnection || model.context.computerId === null
            ? "Pick a Computer with the Computer picker to browse its files. You can still write a draft."
            : "File access isn't granted. Your open documents remain available."
        }
        actions={
          model.connection && model.context.computerId === null ? (
            <Button
              className="whitespace-nowrap"
              size="sm"
              variant="outline"
              onClick={() => {
                onDismissExplorerDialog();
                model.onChooseComputer();
              }}
            >
              Choose Computer
            </Button>
          ) : undefined
        }
      />
    );
  if (!treeLoadRequested)
    return (
      <LoadingState
        className="inkcap-tree inkcap-access inkcap-tree-loading"
        message="Loading files"
        size="sm"
        framed={false}
      />
    );
  return (
    <Suspense
      fallback={
        <LoadingState
          className="inkcap-tree inkcap-access inkcap-tree-loading"
          message="Loading files"
          size="sm"
          framed={false}
        />
      }
    >
      <InkcapFileTree
        key={`${model.selectedConnection.app.identity.surfaceId}:${model.context.computerId}:${model.context.projectPath}:${String(narrow)}`}
        request={model.treeRequest ?? null}
        onMoveDialogOpen={onDismissExplorerDialog}
        onSearch={model.onSearchFiles}
        changes={{
          onMoved: model.onTreeMoved,
          onDeleted: model.onTreeDeleted,
          onRequestHandled: model.onTreeRequestHandled,
        }}
        rowHeight={narrow ? 44 : TREE_ROW_HEIGHT_PX}
        app={model.selectedConnection.app}
        rootPath={model.context.projectPath}
        rootLabel={computer}
        activePath={
          active?.connection === model.selectedConnection &&
          active.computerId === model.context.computerId &&
          active.deleted !== true
            ? active.path
            : null
        }
        onOpenFile={onOpenFile}
        onOpenDiff={onOpenDiff}
        activeDiff={activeDiff}
        onSelectPath={onSelectPath}
        creationRequest={creationRequest}
        onCreationRequestHandled={onCreationRequestHandled}
      />
    </Suspense>
  );
}

function isConnectionUsable(connection: Connection): boolean {
  const state = connection.app.lifecycle.get();
  return (
    state !== "disposing" && state !== "disposed" && state !== "disconnected"
  );
}

function UnsavedDialog({
  open,
  all,
  busy,
  reviewWhileSaving,
  onSave,
  onDiscard,
  onCancel,
}: {
  open: boolean;
  all: boolean;
  busy: boolean;
  reviewWhileSaving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      open={open && !(reviewWhileSaving && busy)}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {all ? "Close Inkcap with unsaved changes" : "Unsaved changes"}
          </DialogTitle>
          <DialogDescription>
            {all
              ? "Save your changed documents before closing Inkcap?"
              : "Save your changes before closing this document?"}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onDiscard}>
            Discard
          </Button>
          <Button
            size="sm"
            onClick={onSave}
            loading={busy}
            loadingLabel="Saving…"
          >
            {all ? "Save all" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A phone has room for one name: the open file's, whole, on a button that
 * lists every open file and diff, with New draft and Close beside them.
 */
function FileSwitcher({
  tabs,
  diffs,
  active,
  activeDiff,
  onActivate,
  onActivateDiff,
  onClose,
  onCloseDiff,
  onCloseOthers,
  onCloseAll,
  onNewDraft,
}: {
  tabs: readonly Tab[];
  diffs: readonly string[];
  active: Tab["tabKey"] | null;
  activeDiff: string | null;
  onActivate: (tab: Tab) => void;
  onActivateDiff: (path: string) => void;
  onClose: (tab: Tab) => void;
  onCloseDiff: (path: string) => void;
  onCloseOthers: (tab: Tab) => void;
  onCloseAll: () => void;
  onNewDraft: () => void;
}): React.JSX.Element {
  const open = tabs.find((tab) => tab.tabKey === active);
  const name =
    activeDiff !== null
      ? (activeDiff.split("/").at(-1) ?? activeDiff)
      : (open?.path.split("/").at(-1) ?? "");
  const count = tabs.length + diffs.length;
  const unsaved = open?.dirty === true && activeDiff === null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="sm"
            variant="ghost"
            className="inkcap-file-switcher"
            // The full path, as the tab it stands in for carries it.
            title={
              activeDiff !== null
                ? `Changes to ${activeDiff}`
                : open?.connection?.source
                  ? `${open.path} · ${open.connection.source.label}`
                  : open?.path
            }
            aria-label={`${name}${activeDiff !== null ? " (changes)" : ""}${unsaved ? ", unsaved" : ""}, ${String(count)} open ${count === 1 ? "file" : "files"}`}
          >
            {activeDiff !== null ? (
              <FileDiff aria-hidden="true" />
            ) : (
              <FileCode2 aria-hidden="true" />
            )}
            <span className="inkcap-file-switcher-name">{name}</span>
            {activeDiff !== null ? (
              <span className="inkcap-file-switcher-note">(changes)</span>
            ) : null}
            {unsaved ? (
              <span className="inkcap-dirty" aria-hidden="true" />
            ) : null}
            {count > 1 ? <CountBadge count={count} aria-hidden="true" /> : null}
            <ChevronDown aria-hidden="true" />
          </Button>
        }
      />
      <DropdownMenuContent
        align="start"
        className="inkcap-menu inkcap-file-switcher-menu"
      >
        <DropdownMenuRadioGroup
          value={
            activeDiff !== null ? `diff:${activeDiff}` : `tab:${String(active)}`
          }
        >
          {tabs.map((tab) => (
            <DropdownMenuRadioItem
              key={tab.tabKey}
              value={`tab:${String(tab.tabKey)}`}
              title={tab.path}
              closeOnClick
              // The dot is drawn; the words are what assistive tech reads.
              aria-label={
                tab.dirty
                  ? `${tab.path.split("/").at(-1) ?? tab.path}, unsaved`
                  : undefined
              }
              onSelect={() => {
                onActivate(tab);
              }}
            >
              {tab.path.split("/").at(-1)}
              {tab.dirty ? (
                <span className="inkcap-dirty" aria-hidden="true" />
              ) : null}
            </DropdownMenuRadioItem>
          ))}
          {diffs.map((path) => (
            <DropdownMenuRadioItem
              key={`diff:${path}`}
              value={`diff:${path}`}
              title={`Changes to ${path}`}
              closeOnClick
              onSelect={() => {
                onActivateDiff(path);
              }}
            >
              {path.split("/").at(-1)} (changes)
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onNewDraft}>
          <FilePlus2 aria-hidden="true" /> New Draft
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            if (activeDiff !== null) onCloseDiff(activeDiff);
            else if (open) onClose(open);
          }}
        >
          <X aria-hidden="true" /> Close {name}
          {activeDiff !== null ? " (changes)" : ""}
        </DropdownMenuItem>
        {tabs.length > 1 && open && activeDiff === null ? (
          <DropdownMenuItem
            onSelect={() => {
              onCloseOthers(open);
            }}
          >
            <CopyX aria-hidden="true" /> Close Others
          </DropdownMenuItem>
        ) : null}
        {tabs.length > 0 ? (
          <DropdownMenuItem onSelect={onCloseAll}>
            <ListX aria-hidden="true" /> Close All
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A tab's menu in VS Code's words and order. */
function tabMenuGroups(model: InkcapViewModel, tab: Tab) {
  const tabAction = (action: InkcapTabAction) => () => {
    model.onTabAction?.(action, tab.tabKey);
  };
  const at = model.tabs.findIndex((item) => item.tabKey === tab.tabKey);
  const file = model.tabFile?.(tab) ?? null;
  const fileAction =
    (action: "copy-path" | "copy-relative-path" | "reveal" | "download") =>
    () => {
      model.onTabFileAction?.(action, tab);
    };
  return [
    [
      { label: "Close", onSelect: tabAction("close") },
      {
        label: "Close Others",
        onSelect: tabAction("close-others"),
        disabled: model.tabs.length < 2,
      },
      {
        label: "Close to the Right",
        onSelect: tabAction("close-right"),
        disabled: at === model.tabs.length - 1,
      },
      {
        label: "Close Saved",
        onSelect: tabAction("close-saved"),
        shortcut: leaderChordText(TAB_ACTION_LEADER_KEYS["close-saved"]),
      },
      {
        label: "Close All",
        onSelect: tabAction("close-all"),
        shortcut: leaderChordText(TAB_ACTION_LEADER_KEYS["close-all"]),
      },
    ],
    file === null
      ? []
      : [
          { label: "Copy Path", onSelect: fileAction("copy-path") },
          {
            label: "Copy Relative Path",
            onSelect: fileAction("copy-relative-path"),
          },
        ],
    file === null
      ? []
      : [
          { label: "Reveal in Explorer", onSelect: fileAction("reveal") },
          { label: "Download", onSelect: fileAction("download") },
        ],
  ];
}
