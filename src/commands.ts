import { useAppCommandCatalog } from "@fungi.computer/agar/react";
import type { WhistleCommand } from "@fungi.computer/whistle";
import { useCallback, useEffect, useRef } from "react";
import type { AppRoot } from "@fungi.computer/agar";
import * as Schema from "effect/Schema";
import {
  INKCAP_COMMAND_LIST,
  type InkcapCommandId,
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
  availability: () => InkcapSaveAvailability;
  /** Dialogs that show a failed save themselves pass `announce: false`. */
  save: (options?: { announce?: boolean }) => Promise<boolean>;
  /** Whether Save As applies to this document now. */
  saveAsAvailability: () => InkcapSaveAvailability;
  /** Ask where to save a copy; the dialog owns the rest. */
  saveAs: () => void;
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
  save?: () => InkcapSaveBinding | undefined;
  openFile?: (input: InkcapOpenFileInput) => Promise<void>;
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
  const availability = binding.save?.()?.availability();
  const status = availability?.status ?? "unavailable";
  const reason =
    availability?.status === "unavailable"
      ? availability.reason
      : availability
        ? undefined
        : "No focused savable dirty document.";
  const saveAsAvailability = binding.save?.()?.saveAsAvailability();
  const saveAsStatus = saveAsAvailability?.status ?? "unavailable";
  const saveAsReason =
    saveAsAvailability?.status === "unavailable"
      ? saveAsAvailability.reason
      : saveAsAvailability
        ? undefined
        : "No open file to save as.";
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
      save: {
        availability: () =>
          status === "available"
            ? { status: "available" }
            : {
                status: "unavailable",
                reason: reason ?? "No focused savable dirty document.",
              },
        handler: async ({ signal }) => {
          const binding = active(signal);
          if (!binding) return;
          const save = binding.save?.();
          if (!save) throw new Error("No focused savable dirty document.");
          const availability = save.availability();
          if (availability.status === "unavailable")
            throw new Error(availability.reason);
          if (!(await save.save()))
            throw new Error("No focused savable dirty document.");
        },
      },
      "save-as": {
        availability: () =>
          saveAsStatus === "available"
            ? { status: "available" }
            : {
                status: "unavailable",
                reason: saveAsReason ?? "No open file to save as.",
              },
        handler: ({ signal }) => {
          const binding = active(signal);
          if (!binding) return;
          const save = binding.save?.();
          if (!save) throw new Error("No open file to save as.");
          const availability = save.saveAsAvailability();
          if (availability.status === "unavailable")
            throw new Error(availability.reason);
          save.saveAs();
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
    } satisfies Readonly<Record<InkcapCommandId, InkcapCommandBehaviour>>;
    return INKCAP_COMMAND_LIST.map((command) => ({
      ...command,
      ...behaviour[command.id],
    }));
  }, [app, status, reason, saveAsStatus, saveAsReason]);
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
