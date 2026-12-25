import { useAppCommandCatalog } from "@fungi.computer/agar/react";
import type { WhistleCommand } from "@fungi.computer/whistle";
import { useCallback, useEffect, useRef } from "react";
import type { AppRoot } from "@fungi.computer/agar";
import * as Schema from "effect/Schema";
import {
  INKCAP_COMMAND_LIST,
  type InkcapCommandId,
  type InkcapFileAction,
  type InkcapTabAction,
} from "./command-catalog.js";

export type InkcapOpenFileInput = Readonly<{
  computerId: string;
  path: string;
}>;

const openFileInputSchema = Schema.Struct({
  computerId: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(256),
  ),
  path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
});

export type InkcapSaveAvailability =
  | Readonly<{ status: "available" }>
  | Readonly<{ status: "unavailable"; reason: string }>;

/** The live operation and state owner for one mounted document. */
export type InkcapSaveBinding = Readonly<{
  /** Full local edited text, including a key typed before React's dirty update. */
  unsavedText: () => string | null;
  /** The text on screen, saved or not. */
  text: () => string;
  /** A newer file stands in the way; only the conflict choice can save. */
  inConflict: () => boolean;
  availability: () => InkcapSaveAvailability;
  /** Dialogs that show a failed save themselves pass `announce: false`. */
  save: (options?: { announce?: boolean }) => Promise<boolean>;
  /** Whether Save As applies to this document now. */
  saveAsAvailability: () => InkcapSaveAvailability;
  /** Ask where to save a copy; false when the person closed the dialog. */
  saveAs: () => Promise<boolean>;
  /** Open the editor's own find bar. */
  find: () => void;
}>;

type InkcapCommandBehaviour = Pick<
  WhistleCommand<never>,
  "availability" | "handler"
>;

/** The live workbench actions; the focused document remains the Save owner. */
export type InkcapCommandBinding = Readonly<{
  newDraft: () => void;
  /** Reveal Explorer so a file can be chosen. */
  browseFiles: () => void;
  /** Open the quick-open finder. */
  quickOpen: () => void;
  /** Open Find in Files. */
  searchFiles?: () => void;
  save?: () => InkcapSaveBinding | undefined;
  openFile?: (input: InkcapOpenFileInput) => Promise<void>;
  /** Run one Explorer file action on the open file or the Explorer folder. */
  fileAction?: (action: InkcapFileAction) => void;
  /** Why file actions that need an open Computer file cannot run, if they cannot. */
  activeFileUnavailable?: string;
  /** Whether the Explorer can browse a Computer folder at all. */
  explorerUnavailable?: string;
  /** Run one tab action on the active tab. */
  tabAction?: (action: InkcapTabAction) => void;
  /** Why tab commands cannot run: no tabs, nothing closed, nothing to save. */
  tabsUnavailable?: string;
  reopenUnavailable?: string;
  saveAllUnavailable?: string;
}>;

/** Publish Inkcap's catalog through Agar; React owns registration lifetime. */
export function useInkcapCommands(
  app: AppRoot | null,
  binding: InkcapCommandBinding,
): void {
  const current = useRef<{
    app: AppRoot | null;
    binding: InkcapCommandBinding;
  }>();
  useEffect(() => {
    current.current = { app, binding };
    return () => {
      current.current = undefined;
    };
  }, [app, binding]);
  // What the palette and menus show; a change republishes the catalog. Keys
  // read the live document instead (liveDocument below).
  const availability = binding.save?.()?.availability();
  const status = availability?.status ?? "unavailable";
  const reason =
    availability?.status === "unavailable"
      ? availability.reason
      : availability
        ? undefined
        : "No open file has unsaved changes.";
  const saveAsAvailability = binding.save?.()?.saveAsAvailability();
  const saveAsStatus = saveAsAvailability?.status ?? "unavailable";
  const findable = binding.save?.() !== undefined;
  const saveAsReason =
    saveAsAvailability?.status === "unavailable"
      ? saveAsAvailability.reason
      : saveAsAvailability
        ? undefined
        : "No open file to save as.";
  const {
    activeFileUnavailable,
    explorerUnavailable,
    tabsUnavailable,
    reopenUnavailable,
    saveAllUnavailable,
  } = binding;
  const build = useCallback<() => readonly WhistleCommand<never>[]>(() => {
    const active = (signal?: AbortSignal) => {
      if (
        !app ||
        signal?.aborted ||
        current.current?.app !== app ||
        !isUsable(app)
      )
        return undefined;
      return current.current.binding;
    };
    /** A command that runs unless the window already knows why it cannot. */
    const gated = (
      unavailable: string | undefined,
      run: (binding: InkcapCommandBinding) => void,
    ): InkcapCommandBehaviour => ({
      availability: () =>
        unavailable === undefined
          ? { status: "available" }
          : { status: "unavailable", reason: unavailable },
      handler: ({ signal }) => {
        const binding = active(signal);
        if (!binding) return;
        if (unavailable !== undefined) throw new Error(unavailable);
        run(binding);
      },
    });
    const fileAction = (
      action: InkcapFileAction,
      unavailable: string | undefined,
    ): InkcapCommandBehaviour =>
      gated(unavailable, (binding) => {
        binding.fileAction?.(action);
      });
    const tabAction = (
      action: InkcapTabAction,
      unavailable: string | undefined,
    ): InkcapCommandBehaviour =>
      gated(unavailable, (binding) => {
        binding.tabAction?.(action);
      });
    /** The focused document now. Its availability changes with every edit,
     * before this catalog is rebuilt, so keys must not read a render's copy. */
    const liveDocument = () => active()?.save?.();
    const fileUnavailable = activeFileUnavailable ?? explorerUnavailable;
    const behaviour = {
      "new-draft": {
        handler: ({ signal }) => {
          active(signal)?.newDraft();
        },
      },
      "browse-files": {
        handler: ({ signal }) => {
          active(signal)?.browseFiles();
        },
      },
      "go-to-file": {
        handler: ({ signal }) => {
          active(signal)?.quickOpen();
        },
      },
      "find-in-files": gated(explorerUnavailable, (binding) => {
        binding.searchFiles?.();
      }),
      find: {
        availability: () =>
          liveDocument() === undefined
            ? { status: "unavailable", reason: "No file is open." }
            : { status: "available" },
        handler: ({ signal }) => {
          const binding = active(signal);
          if (!binding) return;
          const document = binding.save?.();
          if (!document) throw new Error("No file is open.");
          document.find();
        },
      },
      save: {
        availability: () =>
          liveDocument()?.availability() ?? {
            status: "unavailable",
            reason: "No open file has unsaved changes.",
          },
        handler: async ({ signal }) => {
          const binding = active(signal);
          if (!binding) return;
          const save = binding.save?.();
          if (!save) throw new Error("No open file has unsaved changes.");
          const availability = save.availability();
          if (availability.status === "unavailable")
            throw new Error(availability.reason);
          if (!(await save.save()))
            throw new Error(
              "This file wasn't saved. Your changes are still open; try again.",
            );
        },
      },
      "save-as": {
        availability: () =>
          liveDocument()?.saveAsAvailability() ?? {
            status: "unavailable",
            reason: "No open file to save as.",
          },
        handler: ({ signal }) => {
          const binding = active(signal);
          if (!binding) return;
          const save = binding.save?.();
          if (!save) throw new Error("No open file to save as.");
          const availability = save.saveAsAvailability();
          if (availability.status === "unavailable")
            throw new Error(availability.reason);
          void save.saveAs();
        },
      },
      "open-file": {
        handler: async ({ arguments: value, signal }) => {
          const binding = active(signal);
          if (!binding) return;
          if (!binding.openFile)
            throw new Error("Inkcap is not ready to open a handed-off file.");
          let input: InkcapOpenFileInput;
          try {
            input = Schema.decodeUnknownSync(openFileInputSchema, {
              onExcessProperty: "error",
            })(value);
          } catch (cause) {
            throw new Error("Inkcap open-file arguments are invalid.", {
              cause,
            });
          }
          await binding.openFile(input);
        },
      },
      "new-file": fileAction("new-file", explorerUnavailable),
      "new-folder": fileAction("new-folder", explorerUnavailable),
      rename: fileAction("rename", fileUnavailable),
      delete: fileAction("delete", fileUnavailable),
      duplicate: fileAction("duplicate", fileUnavailable),
      "copy-path": fileAction("copy-path", fileUnavailable),
      "copy-relative-path": fileAction("copy-relative-path", fileUnavailable),
      collapse: fileAction("collapse", explorerUnavailable),
      reveal: fileAction("reveal", fileUnavailable),
      download: fileAction("download", fileUnavailable),
      "save-all": tabAction("save-all", saveAllUnavailable),
      close: tabAction("close", tabsUnavailable),
      "close-others": tabAction("close-others", tabsUnavailable),
      "close-right": tabAction("close-right", tabsUnavailable),
      "close-saved": tabAction("close-saved", tabsUnavailable),
      "close-all": tabAction("close-all", tabsUnavailable),
      "reopen-closed": tabAction("reopen-closed", reopenUnavailable),
    } satisfies Readonly<Record<InkcapCommandId, InkcapCommandBehaviour>>;
    return INKCAP_COMMAND_LIST.map((command) => ({
      ...command,
      ...behaviour[command.id],
    }));
  }, [
    app,
    status,
    reason,
    saveAsStatus,
    saveAsReason,
    activeFileUnavailable,
    explorerUnavailable,
    tabsUnavailable,
    reopenUnavailable,
    saveAllUnavailable,
    findable,
  ]);
  useAppCommandCatalog(
    app,
    { sourceId: "inkcap-file", namespace: "inkcap" },
    build,
  );
}

function isUsable(app: AppRoot): boolean {
  const state = app.lifecycle.get();
  return (
    state !== "disposing" && state !== "disposed" && state !== "disconnected"
  );
}
