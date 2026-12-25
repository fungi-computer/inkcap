import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { useRef, useState } from "react";
import { entryName, visibleText } from "./file-operations.js";

/**
 * Focus that shows its ring even when the prompt opened from a mouse click.
 * TypeScript's DOM types do not list `focusVisible` yet; a browser without it
 * ignores it.
 */
const withRing = { focusVisible: true, preventScroll: false };

/**
 * Delete asks first, as VS Code and Zed do: the Computer has no trash, so the
 * dialog names the full path and says it cannot be undone. The path is
 * isolated from the sentence around it and shows any control or direction
 * character as its code, so a name cannot pass for another. Cancel is the
 * focused default, with its ring showing: Enter never deletes.
 */
export function DeleteDialog({
  path,
  folder,
  location,
  onDelete,
  onFailed,
  onClose,
}: {
  path: string | null;
  /** The path is a folder, so everything in it goes too. */
  folder: boolean;
  /** Where the file lives, such as the Computer's name. */
  location: string;
  onDelete: (path: string) => Promise<void>;
  onFailed: (cause: unknown) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const name = path === null ? "" : visibleText(entryName(path));
  return (
    <Dialog
      open={path !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="inkcap-confirm"
        initialFocus={() => {
          // Base UI's own focus() shows no ring after a mouse click, so
          // Cancel asks for the visible ring itself.
          cancel.current?.focus(withRing);
        }}
      >
        <DialogHeader>
          <DialogTitle>
            Delete <bdi>{name}</bdi>?
          </DialogTitle>
          <DialogDescription>
            <bdi className="inkcap-confirm-path">
              {path === null ? "" : visibleText(path)}
            </bdi>{" "}
            {`${folder ? "and everything in it" : ""} will be deleted from ${location}. You can't undo this.`.trimStart()}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            ref={cancel}
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              if (path === null) return;
              setBusy(true);
              onDelete(path)
                .then(onClose, onFailed)
                .finally(() => {
                  setBusy(false);
                });
            }}
            loading={busy}
            loadingLabel="Deleting…"
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
