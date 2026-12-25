import type { Editor } from "@pierre/diffs/edit";
import type { CurrentText } from "./file-source.js";
import {
  typedFailureNotice,
  type NoticeInput,
} from "@fungi.computer/agar/notices";
import { SyntaxEditor, type EditedFile } from "./SyntaxEditor.js";
import { saveAvailability, saveBlock } from "./save-availability.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { File as DiffsFile } from "@pierre/diffs/react";
import { Button } from "@fungi.computer/caps/components/button";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { TabsContent } from "@fungi.computer/caps/components/tabs";
import { Input } from "@fungi.computer/caps/components/input";
import { Alert } from "@fungi.computer/caps/components/alert";
import { MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { Field } from "@fungi.computer/caps/components/field";
import { Markdown } from "@fungi.computer/caps/components/markdown";
import {
  useSyntaxColorScheme,
  type SyntaxColorScheme,
} from "./useSyntaxColorScheme.js";
import { useForm, useSelector } from "@tanstack/react-form";
import { FileConflict } from "./FileConflict.js";
import {
  useFileDocument,
  type DocumentTarget,
  type RestoredText,
  type SaveAsOutcome,
  type SaveAsWrite,
} from "./useFileDocument.js";
import type { InkcapSaveAvailability, InkcapSaveBinding } from "./commands.js";
import { draftSavePath } from "./tree-path.js";
import { bindingText, SAVE_BINDING } from "./platform-keys.js";
import { imageMediaType, isMarkdownPath } from "./read-for-open.js";

/** The control used to create or open a file is not somewhere to type: a
 * button, a tree row, a closing menu, or the editor this one just replaced. */
function leftBehind(panel: HTMLElement, focused: Element): boolean {
  if (focused.matches('[role="menuitem"]')) return true;
  if (!panel.closest(".inkcap-app")?.contains(focused)) return false;
  let target = focused;
  while (target.shadowRoot?.activeElement)
    target = target.shadowRoot.activeElement;
  return (
    target.getClientRects().length === 0 ||
    !target.matches('input, textarea, select, [contenteditable="true"]')
  );
}

/** Loading an editor does not supersede a newer field or window focus. */
function editorMayTakeFocus(panel: HTMLElement | null): boolean {
  if (!panel || panel.getClientRects().length === 0) return false;
  const document = panel.ownerDocument;
  const focused = document.activeElement;
  return (
    document.hasFocus() &&
    (focused === document.body ||
      panel.contains(focused) ||
      focused?.contains(panel) === true ||
      focused?.getAttribute("aria-controls") === panel.id ||
      (focused !== null && leftBehind(panel, focused)))
  );
}

export function FileTab({
  path,
  initial,
  active,
  menuSlot,
  narrow,
  tabKey,
  savable,
  local,
  sourceLabel,
  previewUrl,
  previewKind,
  savedCopy = false,
  onReopen,
  onSaveAs,
  onPathChange,
  target,
  write,
  overwrite,
  readCurrent,
  onStatus,
  onSaveBinding,
  saveAsDirectory,
  downloads = false,
  onSaved,
  onFailure,
  syncConflict = false,
  reveal,
  restored,
  onUnsaved,
  onDownload,
}: {
  path: string;
  initial: string;
  active: boolean;
  /** Where the active file's More menu renders: the end of the tab strip. */
  menuSlot: HTMLElement | null;
  narrow: boolean;
  tabKey: number;
  savable: boolean;
  local: boolean;
  sourceLabel?: string;
  previewUrl?: string;
  previewKind?: "image" | "video";
  /** Read while the Computer could not be asked: it may hold a newer file. */
  savedCopy?: boolean;
  onReopen?: () => void;
  onSaveAs?: SaveAsWrite;
  onPathChange?: (path: string) => void;
  target?: DocumentTarget;
  write: (contents: string, expectedContent: string) => Promise<void>;
  overwrite: (contents: string) => Promise<void>;
  readCurrent: () => Promise<CurrentText>;
  syncConflict?: boolean;
  restored?: RestoredText;
  /** Told the unsaved text as it changes, and null once nothing is unsaved. */
  onUnsaved?: (
    edits: Readonly<{ path: string; text: string; saved: string }> | null,
  ) => void;
  /** Keep a copy of the text on screen when the file itself cannot take it. */
  onDownload?: (contents: string) => Promise<void>;
  /** The explorer directory a draft's Save As starts in, when there is one. */
  saveAsDirectory?: string | null;
  /** With no Computer, Save As hands the file to the browser as a download. */
  downloads?: boolean;
  /** Told the file name after every save, for the host toast. */
  onSaved?: (name: string, downloaded: boolean) => void;
  onStatus: (dirty: boolean, saving: boolean) => void;
  /** Told what failed and why, for the host toast. */
  onFailure: (failure: NoticeInput) => void;
  onSaveBinding: (
    tabKey: number,
    binding: InkcapSaveBinding | undefined,
  ) => void;
  /** A place to show, such as a search result: the caret goes there once. */
  reveal?: TextReveal;
}): React.JSX.Element {
  const themeRoot = useRef<HTMLDivElement>(null);
  const theme = useSyntaxColorScheme(themeRoot);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [markdownPreview, setMarkdownPreview] = useState(false);
  const document = useFileDocument({
    path,
    initial,
    local,
    onSaveAs,
    onPathChange,
    onStatus,
    onFailure,
    target,
    write,
    overwrite,
    readCurrent,
    syncConflict,
    restored,
  });
  const onUnsavedRef = useRef(onUnsaved);
  onUnsavedRef.current = onUnsaved;
  useEffect(() => {
    onUnsavedRef.current?.(
      !previewUrl && document.contents !== document.savedContents
        ? {
            path: document.currentPath,
            text: document.contents,
            saved: document.savedContents,
          }
        : null,
    );
  }, [document.contents, document.savedContents, document.currentPath]);
  const textRef = useRef(document.text);
  textRef.current = document.text;
  const inConflictRef = useRef(document.inConflict);
  inConflictRef.current = document.inConflict;
  const saveRef = useRef(document.save);
  const localRef = useRef(local);
  const pathRef = useRef(document.currentPath);
  const onSavedRef = useRef(onSaved);
  const downloadsRef = useRef(downloads);
  const savingRef = useRef(document.saving);
  const blockedRef = useRef<string | undefined>(undefined);
  const dirtyRef = useRef(false);
  const closedRef = useRef(false);
  const canSaveAsRef = useRef(false);
  // Read the editor at Save time so the write uses the live document.
  const editorRef = useRef<Editor<unknown> | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    const editor = editorRef.current;
    if (active && editor && editorMayTakeFocus(themeRoot.current)) {
      // A background attachment has no caret yet. Preserve one once initialized.
      editor.focus(
        editor.getState().selections?.length
          ? undefined
          : { lineNumber: 1, character: 0 },
      );
    }
  }, [active]);
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  const revealed = useRef<number | null>(null);
  /** Reveal a location once; keyboard focus belongs to the current control. */
  const showReveal = useRef((editor: Editor<unknown>): void => {
    const at = revealRef.current;
    if (!at || revealed.current === at.sequence || !activeRef.current) return;
    const panel = themeRoot.current;
    if (!panel || panel.getClientRects().length === 0) return;
    const row = panel
      .querySelector("diffs-container")
      ?.shadowRoot?.querySelector<HTMLElement>(
        `[data-content] > [data-line="${String(at.line + 1)}"]`,
      );
    if (!row || !editor.getFile()) return;
    const position = { line: at.line, character: at.character };
    // Supplying the current view avoids setState's focus-taking caret scroll.
    // The editor owns the logical caret/highlight; DOM scrolling needs no focus.
    editor.setState({
      selections: [{ start: position, end: position, direction: 0 }],
      view: editor.getState().view ?? { scrollLeft: 0 },
    });
    row.scrollIntoView({ block: "center", inline: "nearest" });
    if (editorMayTakeFocus(panel)) {
      editor.focus({
        lineNumber: at.line + 1,
        character: at.character,
        preventScroll: true,
      });
    }
    revealed.current = at.sequence;
  });
  useEffect(() => {
    if (editorRef.current) showReveal.current(editorRef.current);
  }, [reveal?.sequence, active]);
  useEffect(() => {
    const panel = themeRoot.current;
    if (!panel) return;
    // A hidden surface keeps its request pending until it has visible rows.
    const observer = new ResizeObserver(() => {
      if (editorRef.current) showReveal.current(editorRef.current);
    });
    observer.observe(panel);
    return () => {
      observer.disconnect();
    };
  }, []);
  // Told whether the open Save As dialog ended in a save.
  const saveAsAnswer = useRef<((saved: boolean) => void) | null>(null);
  /** Open the editor's own find bar, as its Ctrl/Cmd+F does. */
  const find = useRef((): void => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    openEditorFind();
  });
  const editRef = useRef(document.edit);
  const contentsRef = useRef(document.contents);
  editRef.current = document.edit;
  contentsRef.current = document.contents;
  const pendingText = (): string | null => {
    const live = editorRef.current?.getFile()?.contents;
    return live !== undefined && live !== contentsRef.current ? live : null;
  };
  saveRef.current = document.save;
  localRef.current = local;
  pathRef.current = document.currentPath;
  onSavedRef.current = onSaved;
  downloadsRef.current = downloads;
  savingRef.current = document.saving;
  blockedRef.current = saveBlock(savable, document);
  dirtyRef.current = document.dirty;
  closedRef.current = target?.closed ?? false;
  canSaveAsRef.current = Boolean(onSaveAs && !previewUrl);
  const askSaveAs = (): Promise<boolean> => {
    saveAsAnswer.current?.(false);
    setSaveAsOpen(true);
    return new Promise((resolve) => {
      saveAsAnswer.current = resolve;
    });
  };
  const answerSaveAs = (saved: boolean): void => {
    saveAsAnswer.current?.(saved);
    saveAsAnswer.current = null;
  };
  useEffect(
    () => () => {
      saveAsAnswer.current?.(false);
    },
    [],
  );
  const saveAndAnnounce = async (options?: {
    announce?: boolean;
  }): Promise<boolean> => {
    if (localRef.current) {
      setSaveAsOpen(true);
      return true;
    }
    const pending = pendingText();
    if (pending !== null) editRef.current(pending);
    const saved = await saveRef.current(options);
    if (saved)
      onSavedRef.current?.(leafOf(pathRef.current), downloadsRef.current);
    return saved;
  };
  const saveAsAndAnnounce = async (
    nextPath: string,
    replace: boolean,
  ): Promise<SaveAsOutcome> => {
    const outcome = await document.saveAs(nextPath, replace);
    if (outcome === "saved") {
      onSavedRef.current?.(leafOf(nextPath), downloadsRef.current);
      answerSaveAs(true);
    }
    return outcome;
  };
  const saveBinding = useMemo<InkcapSaveBinding>(
    () => ({
      unsavedText: () => {
        if (closedRef.current) return null;
        const live =
          editorRef.current?.getFile()?.contents ?? contentsRef.current;
        return dirtyRef.current || live !== contentsRef.current ? live : null;
      },
      availability: () =>
        saveAvailability({
          local: localRef.current,
          closed: closedRef.current,
          blocked: blockedRef.current,
          saving: target?.saving ?? savingRef.current,
          // Typing reaches the editor before React's dirty state; a key
          // pressed in between must still see the edit (saveAndAnnounce
          // flushes the same pending text before it writes).
          dirty:
            dirtyRef.current ||
            (editorRef.current?.getFile()?.contents ?? contentsRef.current) !==
              contentsRef.current,
        }),
      text: () => editorRef.current?.getFile()?.contents ?? textRef.current(),
      inConflict: () => inConflictRef.current(),
      save: (options) => saveAndAnnounce(options),
      saveAsAvailability: () => {
        if (closedRef.current || !canSaveAsRef.current)
          return {
            status: "unavailable",
            reason: "This file cannot be saved as.",
          };
        if (blockedRef.current !== undefined)
          return { status: "unavailable", reason: blockedRef.current };
        return (target?.saving ?? savingRef.current)
          ? { status: "unavailable", reason: "A save is already running." }
          : { status: "available" };
      },
      saveAs: askSaveAs,
      find: () => {
        find.current();
      },
    }),
    [],
  );
  useEffect(() => {
    onSaveBinding(tabKey, saveBinding);
    return () => {
      onSaveBinding(tabKey, undefined);
    };
    // Republish when the state behind availability changes so the command
    // catalog and File menu re-read it after this render's refs are current.
  }, [
    onSaveBinding,
    saveBinding,
    tabKey,
    document.dirty,
    document.saving,
    document.conflict,
    document.resolving,
    savable,
    target?.closed,
  ]);
  const file = useMemo(
    () => ({
      name: document.currentPath,
      contents: document.contents,
      // One text through every rename and Save As, so its undo history stays.
      cacheKey: `${String(tabKey)}:${String(document.reloadVersion)}`,
    }),
    [document.currentPath, document.contents, document.reloadVersion, tabKey],
  );
  const editorOptions = useMemo<
    NonNullable<Parameters<typeof DiffsFile>[0]["editorOptions"]>
  >(
    () => ({
      persistState: true,
      onAttach: (editor) => {
        editorRef.current = editor;
        // Initialize a new editor once; tab activation preserves its selection.
        if (activeRef.current && editorMayTakeFocus(themeRoot.current)) {
          editor.focus({ lineNumber: 1, character: 0 });
        }
        showReveal.current(editor);
      },
      onChange: (next) => {
        editRef.current(next.contents);
      },
    }),
    [],
  );

  const canPreviewMarkdown = isMarkdownPath(document.currentPath);
  return (
    <FileTabLayout
      themeRoot={themeRoot}
      menuSlot={active ? menuSlot : null}
      tabKey={tabKey}
      savable={savable}
      saveAvailability={saveBinding.availability()}
      narrow={narrow}
      local={local}
      sourceLabel={sourceLabel}
      savedConflict={syncConflict}
      previewUrl={previewUrl}
      previewKind={previewKind}
      savedCopy={savedCopy}
      onSaveAs={onSaveAs}
      onSave={saveAndAnnounce}
      onSubmitSaveAs={saveAsAndAnnounce}
      onDownload={
        onDownload &&
        (() => {
          void onDownload(saveBinding.text()).catch((cause: unknown) => {
            console.error("Inkcap copy download failed", cause);
            onFailure(
              typedFailureNotice(
                `Couldn't download ${leafOf(document.currentPath)}`,
                cause,
                { reach: "desktop" },
              ),
            );
          });
        })
      }
      saveAsDirectory={downloads ? null : (saveAsDirectory ?? null)}
      downloads={downloads}
      onReopen={onReopen}
      onFind={() => {
        find.current();
      }}
      document={document}
      file={file}
      editorOptions={editorOptions}
      theme={theme}
      saveAsOpen={saveAsOpen}
      setSaveAsOpen={(open) => {
        setSaveAsOpen(open);
        if (!open) answerSaveAs(false);
      }}
      canPreviewMarkdown={canPreviewMarkdown}
      markdownPreview={canPreviewMarkdown && markdownPreview}
      onToggleMarkdownPreview={() => {
        setMarkdownPreview((value) => !value);
      }}
    />
  );
}

/** A place in a file to show: a zero-based line and character. */
export type TextReveal = Readonly<{
  line: number;
  character: number;
  /** A new number shows the place again. */
  sequence: number;
}>;

/** The editor's find bar opens on its own Ctrl/Cmd+F; the focused editor gets that key. */
function openEditorFind(): void {
  let element = globalThis.document.activeElement;
  while (element?.shadowRoot?.activeElement)
    element = element.shadowRoot.activeElement;
  const mac = /Mac|iPhone|iPad/u.test(globalThis.navigator.userAgent);
  element?.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "f",
      code: "KeyF",
      ctrlKey: !mac,
      metaKey: mac,
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
}

function FileTabLayout({
  themeRoot,
  menuSlot,
  tabKey,
  savable,
  saveAvailability,
  narrow,
  local,
  sourceLabel,
  savedConflict,
  previewUrl,
  previewKind,
  savedCopy,
  onSaveAs,
  onSave,
  onSubmitSaveAs,
  saveAsDirectory,
  downloads,
  onReopen,
  document,
  file,
  editorOptions,
  theme,
  saveAsOpen,
  setSaveAsOpen,
  canPreviewMarkdown,
  markdownPreview,
  onToggleMarkdownPreview,
  onFind,
  onDownload,
}: {
  onDownload?: () => void;
  themeRoot: React.RefObject<HTMLDivElement>;
  onFind: () => void;
  menuSlot: HTMLElement | null;
  tabKey: number;
  savable: boolean;
  saveAvailability: InkcapSaveAvailability;
  narrow: boolean;
  local: boolean;
  sourceLabel?: string;
  savedConflict: boolean;
  previewUrl?: string;
  previewKind?: "image" | "video";
  savedCopy: boolean;
  onSaveAs?: SaveAsWrite;
  onSave: () => Promise<boolean>;
  onSubmitSaveAs: (path: string, replace: boolean) => Promise<SaveAsOutcome>;
  saveAsDirectory: string | null;
  downloads: boolean;
  onReopen?: () => void;
  document: ReturnType<typeof useFileDocument>;
  file: EditedFile;
  editorOptions: NonNullable<Parameters<typeof DiffsFile>[0]["editorOptions"]>;
  theme: SyntaxColorScheme;
  saveAsOpen: boolean;
  setSaveAsOpen: (open: boolean) => void;
  canPreviewMarkdown: boolean;
  markdownPreview: boolean;
  onToggleMarkdownPreview: () => void;
}): React.JSX.Element {
  return (
    <TabsContent
      ref={themeRoot}
      className="inkcap-editor mt-0"
      value={String(tabKey)}
      forceMount
      aria-label={document.currentPath}
    >
      {menuSlot
        ? createPortal(
            <FileMenu
              savable={savable && !document.conflict && !document.resolving}
              dirty={document.dirty}
              saving={document.saving}
              local={local}
              saveAvailability={saveAvailability}
              canSaveAs={Boolean(onSaveAs && !previewUrl)}
              canPreviewMarkdown={canPreviewMarkdown}
              markdownPreview={markdownPreview}
              onToggleMarkdownPreview={onToggleMarkdownPreview}
              onSave={() => {
                void onSave().catch((cause: unknown) => {
                  console.error("Inkcap save failed", cause);
                  return undefined;
                });
              }}
              onSaveAs={() => {
                setSaveAsOpen(true);
              }}
              onReopen={onReopen}
              onFind={onFind}
              onDownload={onDownload}
            />,
            menuSlot,
          )
        : null}
      <FileConflict
        document={document}
        theme={theme}
        sourceLabel={sourceLabel}
        savedConflict={savedConflict}
      />
      {savedCopy && !document.conflict ? (
        <Alert
          role="status"
          tone="warning"
          density="compact"
          className="inkcap-saved-copy"
          title="This is the last saved copy. Your Computer didn't answer, so there may be a newer version."
          action={
            onReopen && !document.dirty ? (
              <Button size="xs" variant="ghost" onClick={onReopen}>
                Read again
              </Button>
            ) : null
          }
        />
      ) : null}
      <FileContent
        // Text read again from the Computer starts a new editor.
        key={document.reloadVersion}
        previewUrl={previewUrl}
        previewKind={previewKind}
        path={document.currentPath}
        imageError={document.imageError}
        setImageError={document.setImageError}
        file={file}
        editorOptions={editorOptions}
        theme={theme}
        narrow={narrow}
        markdownPreview={markdownPreview}
      />
      <SaveAsDialog
        sourceLabel={sourceLabel}
        path={
          local && !document.currentPath.startsWith("/")
            ? draftSavePath(
                saveAsDirectory,
                document.currentPath,
                document.contents,
              )
            : document.currentPath
        }
        selectName={local}
        downloads={downloads}
        open={saveAsOpen}
        busy={document.saving}
        onSubmit={onSubmitSaveAs}
        onOpenChange={setSaveAsOpen}
      />
    </TabsContent>
  );
}

function FileMenu({
  savable,
  saveAvailability,
  dirty,
  saving,
  local,
  canSaveAs,
  canPreviewMarkdown,
  markdownPreview,
  onToggleMarkdownPreview,
  onSave,
  onSaveAs,
  onReopen,
  onFind,
  onDownload,
}: {
  onDownload?: () => void;
  savable: boolean;
  dirty: boolean;
  saving: boolean;
  local: boolean;
  /** The Save command's own availability, so the menu cannot disagree. */
  saveAvailability: InkcapSaveAvailability;
  canSaveAs: boolean;
  canPreviewMarkdown: boolean;
  markdownPreview: boolean;
  onToggleMarkdownPreview: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onReopen?: () => void;
  onFind: () => void;
}): React.JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton
            variant="ghost"
            size="responsive"
            icon={<MoreHorizontal />}
            aria-label="More"
            title="More"
          />
        }
      />
      <DropdownMenuContent align="end" className="inkcap-menu">
        <DropdownMenuItem
          disabled={saveAvailability.status === "unavailable"}
          onSelect={onSave}
        >
          <span className="inkcap-menu-label">
            {saveLabel(local, dirty, saving)}
          </span>
          <kbd className="inkcap-menu-shortcut">
            {bindingText(SAVE_BINDING)}
          </kbd>
        </DropdownMenuItem>
        {canSaveAs ? (
          <DropdownMenuItem disabled={!savable || saving} onSelect={onSaveAs}>
            Save As…
          </DropdownMenuItem>
        ) : null}
        {onDownload ? (
          <DropdownMenuItem onSelect={onDownload}>
            Download a copy
          </DropdownMenuItem>
        ) : null}
        {onReopen ? (
          <DropdownMenuItem
            disabled={!savable || dirty || saving}
            onSelect={onReopen}
          >
            Reload from Disk
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={onFind}>
          <span className="inkcap-menu-label">Find</span>
          <kbd className="inkcap-menu-shortcut">{bindingText("mod+f")}</kbd>
        </DropdownMenuItem>
        {canPreviewMarkdown ? (
          <DropdownMenuCheckboxItem
            checked={markdownPreview}
            onSelect={onToggleMarkdownPreview}
          >
            Preview Markdown
          </DropdownMenuCheckboxItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function saveLabel(local: boolean, dirty: boolean, saving: boolean): string {
  if (saving) return "Saving…";
  return local || dirty ? "Save" : "Saved";
}

/** The file name of a path, for the saved-name toast. */
function leafOf(path: string): string {
  return path.trim().split("/").at(-1) ?? path;
}

/** The part of a path to select: after the last slash, before the extension. */
function nameRange(path: string): [number, number] {
  const start = path.lastIndexOf("/") + 1;
  const dot = path.lastIndexOf(".");
  return [start, dot > start ? dot : path.length];
}

function FileContent({
  previewUrl,
  previewKind,
  path,
  imageError,
  setImageError,
  file,
  editorOptions,
  theme,
  narrow,
  markdownPreview,
}: {
  previewUrl?: string;
  previewKind?: "image" | "video";
  path: string;
  imageError: boolean;
  setImageError: (failed: boolean) => void;
  file: EditedFile;
  editorOptions: NonNullable<Parameters<typeof DiffsFile>[0]["editorOptions"]>;
  theme: SyntaxColorScheme;
  narrow: boolean;
  markdownPreview: boolean;
}): React.JSX.Element {
  if (previewUrl)
    return previewKind === "video" ? (
      <VideoPreview path={path} url={previewUrl} />
    ) : (
      <ImagePreview
        path={path}
        url={previewUrl}
        failed={imageError}
        onFailed={setImageError}
      />
    );
  return (
    <>
      {markdownPreview ? (
        <div className="flex-1 min-h-0 overflow-auto">
          <Markdown className="max-w-none p-lg">{file.contents}</Markdown>
        </div>
      ) : null}
      {/* The editor holds the undo history: a preview hides it, never ends it. */}
      <div className={markdownPreview ? "hidden" : "contents"}>
        <SyntaxEditor
          file={file}
          editorOptions={editorOptions}
          theme={theme}
          narrow={narrow}
        />
      </div>
    </>
  );
}

function ImagePreview({
  path,
  url,
  failed,
  onFailed,
}: {
  path: string;
  url: string;
  failed: boolean;
  onFailed: (failed: boolean) => void;
}): React.JSX.Element {
  const svg = imageMediaType(path) === "image/svg+xml";
  return (
    <div className="inkcap-preview">
      {failed ? (
        <div role="alert">
          <strong>Preview unavailable</strong>
          <span>{path}</span>
        </div>
      ) : (
        <img
          src={url}
          alt={path}
          draggable={svg ? false : undefined}
          onContextMenu={(event) => {
            if (svg) event.preventDefault();
          }}
          onError={() => {
            if (svg) URL.revokeObjectURL(url);
            onFailed(true);
          }}
          onLoad={() => {
            // Keep decoded pixels, not a navigable same-origin SVG document.
            if (svg) URL.revokeObjectURL(url);
            onFailed(false);
          }}
        />
      )}
    </div>
  );
}

function VideoPreview({
  path,
  url,
}: {
  path: string;
  url: string;
}): React.JSX.Element {
  return (
    <div className="inkcap-preview">
      <video src={url} controls aria-label={path} />
    </div>
  );
}

function SaveAsDialog({
  sourceLabel,
  path,
  selectName,
  downloads,
  open,
  busy,
  onSubmit,
  onOpenChange,
}: {
  sourceLabel?: string;
  path: string;
  /** Select the file name, not the directory or extension, when focused. */
  selectName: boolean;
  downloads: boolean;
  open: boolean;
  busy: boolean;
  onSubmit: (path: string, replace: boolean) => Promise<SaveAsOutcome>;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  // The path waiting for a Replace or Cancel, when it names another file.
  const [replacing, setReplacing] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const confirmed = useRef<string | null>(null);
  const reselect = useRef(false);
  const form = useForm({
    defaultValues: { path },
    onSubmit: async ({ value }) => {
      // The source refuses a taken name as it writes; only a confirmed
      // Replace of this very path may overwrite. A failure keeps this open.
      const replace = confirmed.current === value.path;
      confirmed.current = null;
      const outcome = await onSubmit(value.path, replace);
      if (outcome === "exists") setReplacing(value.path);
      else if (outcome === "saved") onOpenChange(false);
    },
  });
  const submitting = useSelector(form.store, (state) => state.isSubmitting);
  const formBusy = busy || submitting;
  // Offer the starting path when the dialog opens, never while it is open: a
  // late change to the folder or draft must not replace what the user typed.
  const startPath = useRef(path);
  startPath.current = path;
  useEffect(() => {
    if (!open) return;
    confirmed.current = null;
    setReplacing(null);
    form.setFieldValue("path", startPath.current);
  }, [open]);
  const keepEditing = () => {
    confirmed.current = null;
    reselect.current = true;
    setReplacing(null);
  };
  // Back to the name, selected, once the field is enabled again.
  useEffect(() => {
    if (replacing !== null || !reselect.current) return;
    reselect.current = false;
    const field = input.current;
    if (!field) return;
    field.focus();
    const [start, end] = nameRange(field.value);
    field.setSelectionRange(start, end);
  }, [replacing]);
  const replace = () => {
    confirmed.current = replacing;
    setReplacing(null);
    void form.handleSubmit();
  };
  return (
    <Dialog
      open={open && !(sourceLabel && busy)}
      onOpenChange={(next) => {
        if (!busy) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{downloads ? "Download file" : "Save file"}</DialogTitle>
          <DialogDescription>
            {downloads
              ? "Choose a name for the file. It goes to your Downloads folder."
              : sourceLabel
                ? `Choose a path in ${sourceLabel}.`
                : "Choose where to save it on your Computer."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <form.Field
            name="path"
            validators={{
              onChange: ({ value }) =>
                !value.trim()
                  ? "A file path is required."
                  : value.trim().endsWith("/")
                    ? "Save As needs a file path."
                    : undefined,
            }}
          >
            {(field) => (
              <Field
                label={
                  downloads ? "File name" : sourceLabel ? "Path" : "Location"
                }
                required
                error={field.state.meta.errors[0]}
              >
                <Input
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => {
                    field.handleChange(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      if (!formBusy) void form.handleSubmit();
                    }
                  }}
                  ref={input}
                  autoFocus
                  onFocus={(event) => {
                    if (!selectName) return;
                    const input = event.currentTarget;
                    const [start, end] = nameRange(input.value);
                    input.setSelectionRange(start, end);
                  }}
                  disabled={formBusy || replacing !== null}
                  required
                />
              </Field>
            )}
          </form.Field>
          {replacing !== null ? (
            <>
              <Alert
                tone="warning"
                role="alert"
                title={`${leafOf(replacing)} already exists. Replace it?`}
              />
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={keepEditing}>
                  Cancel
                </Button>
                <Button type="button" onClick={replace}>
                  Replace
                </Button>
              </DialogFooter>
            </>
          ) : (
            <DialogFooter>
              <DialogClose disabled={formBusy}>Cancel</DialogClose>
              <Button
                type="button"
                loading={formBusy}
                loadingLabel={downloads ? "Downloading…" : "Saving…"}
                onClick={() => {
                  void form.handleSubmit();
                }}
              >
                {downloads ? "Download" : "Save"}
              </Button>
            </DialogFooter>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
