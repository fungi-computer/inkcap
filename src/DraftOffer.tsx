import { useRef } from "react";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import type { StoredDraft } from "./draft-backup.js";

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** Unsaved text from before: the person says what happens to it. */
export function DraftOffer({
  draft,
  busy,
  onRestore,
  onDiscard,
  onLater,
}: {
  draft: StoredDraft | null;
  busy: boolean;
  onRestore: () => void;
  onDiscard: () => void;
  onLater: () => void;
}) {
  // Enter must keep the text, not drop it.
  const restore = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={draft !== null}
      onOpenChange={(open) => {
        if (!open) onLater();
      }}
    >
      <DialogContent initialFocus={restore}>
        <DialogHeader>
          <DialogTitle>
            Restore unsaved changes from {draft ? when(draft.at) : ""}
          </DialogTitle>
          <DialogDescription>
            {draft?.path} has text that was not saved. It may still be open in
            another Inkcap window.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onDiscard}>
            Discard
          </Button>
          <Button ref={restore} disabled={busy} onClick={onRestore}>
            Restore
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
