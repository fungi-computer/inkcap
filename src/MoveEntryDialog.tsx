import type { CSSProperties } from "react";
import { Schema } from "effect";
import type { AppRoot } from "@fungi.computer/agar";
import { pathSchema } from "@fungi.computer/computer-contract";
import { FileTree } from "@pierre/trees/react";
import { Button } from "@fungi.computer/caps/components/button";
import { FailureLine } from "@fungi.computer/caps/components/failure-line";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { FormFooter } from "@fungi.computer/caps/components/field";
import {
  FormFields,
  SchemaForm,
  field,
  useSchemaForm,
  useSchemaFormStatus,
} from "@fungi.computer/caps/form";
import {
  entryName,
  entryNameSchema,
  parentOf,
  visibleText,
} from "./file-operations.js";
import { resolveComputerPath } from "./tree-path.js";
import { plainPath, useInkcapTreeModel } from "./useInkcapTreeModel.js";

const destination = Schema.Struct({
  folder: Schema.String,
  name: entryNameSchema.annotate(field({ label: "Name" })),
});

/** A keyboard and touch alternative to dragging an Explorer row. */
export function MoveEntryDialog({
  app,
  path,
  rootPath,
  rootLabel,
  onMove,
  onFailed,
  onClose,
}: {
  app: AppRoot;
  path: string;
  rootPath: string;
  rootLabel: string;
  onMove: (destination: string) => Promise<void>;
  onFailed: (cause: unknown) => void;
  onClose: () => void;
}): React.JSX.Element {
  const model = useSchemaForm({
    schema: destination,
    defaultValues: { folder: parentOf(path), name: entryName(path) },
    onSubmit: async (value) => {
      const target = resolveComputerPath(value.name, value.folder);
      if (target === path)
        return {
          kind: "refused",
          error: "Pick another folder or change the name.",
        };
      const checked = pathSchema.safeParse(target);
      if (!checked.success) {
        const issue = checked.error.issues[0];
        return {
          kind: "refused",
          fields: {
            name:
              issue.code === "too_big"
                ? "This name is too long for the selected folder."
                : issue.message,
          },
        };
      }
      try {
        await onMove(target);
      } catch (cause) {
        onFailed(cause);
        return { kind: "refused" };
      }
      onClose();
      return undefined;
    },
  });
  const { submitting } = useSchemaFormStatus(model);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !model.form.state.isSubmitting) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader className="mb-4">
          <DialogTitle>
            Move <bdi>{visibleText(entryName(path))}</bdi>
          </DialogTitle>
          <DialogDescription>
            Pick a folder on {rootLabel}. Existing files are never replaced.
          </DialogDescription>
        </DialogHeader>
        <SchemaForm
          model={model}
          disabled={submitting}
          footer={
            <FormFooter divider={false} error={model.error}>
              <Button
                variant="ghost"
                type="button"
                disabled={submitting}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} loading={submitting}>
                {submitting ? "Moving…" : "Move"}
              </Button>
            </FormFooter>
          }
        >
          <model.form.Subscribe selector={(state) => state.values.folder}>
            {(folder) => (
              <DestinationFolders
                app={app}
                rootPath={rootPath}
                rootLabel={rootLabel}
                folder={folder}
                disabled={submitting}
                onChange={(folder) => {
                  model.form.setFieldValue("folder", folder);
                }}
              />
            )}
          </model.form.Subscribe>
          <FormFields model={model} names={["name"]} disabled={submitting} />
        </SchemaForm>
      </DialogContent>
    </Dialog>
  );
}

function DestinationFolders({
  app,
  rootPath,
  rootLabel,
  folder,
  disabled,
  onChange,
}: {
  app: AppRoot;
  rootPath: string;
  rootLabel: string;
  folder: string;
  disabled: boolean;
  onChange: (path: string) => void;
}) {
  const tree = useInkcapTreeModel({
    app,
    rootPath,
    rootLabel,
    foldersOnly: true,
    rowHeight: 32,
    activePath: folder === "/" ? "/" : `${plainPath(folder)}/`,
    onOpenFile: () => undefined,
    onSelectPath: (path) => {
      if (!disabled) onChange(plainPath(path));
    },
  });
  const style: CSSProperties & Record<`--${string}`, string> = {
    height: "100%",
    "--trees-bg-override": "var(--color-base-100)",
    "--trees-fg-override": "var(--color-base-content)",
    "--trees-selected-bg-override": "var(--color-base-200)",
  };
  return (
    <fieldset className="mb-4 space-y-2" disabled={disabled}>
      <legend className="mb-2 font-medium">Destination folder</legend>
      <div className="h-48 overflow-hidden rounded-box border border-base-300">
        <FileTree
          model={tree.model}
          aria-label="Destination folders"
          aria-disabled={disabled}
          style={style}
        />
      </div>
      {tree.error ? (
        <FailureLine message={tree.error} onRetry={tree.reloadRoot} />
      ) : null}
      {tree.page.next !== null ? (
        <Button
          type="button"
          variant="ghost"
          disabled={disabled || tree.busy}
          onClick={tree.loadNext}
        >
          More folders
        </Button>
      ) : null}
    </fieldset>
  );
}
