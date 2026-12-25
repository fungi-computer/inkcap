import type { InkcapSaveAvailability } from "./commands.js";

/** What decides whether Save applies to one mounted document right now. */
export type SaveState = Readonly<{
  /** A draft has no file yet, so Save asks where to put it. */
  local: boolean;
  closed: boolean;
  /** Why the file can't be written now; its edits are still in the editor. */
  blocked: string | undefined;
  saving: boolean;
  dirty: boolean;
}>;

/** The one source for the Save command and the File menu item. */
export function saveAvailability(state: SaveState): InkcapSaveAvailability {
  if (state.local) {
    if (state.closed)
      return { status: "unavailable", reason: "This draft is closed." };
  } else if (state.closed)
    return { status: "unavailable", reason: "This file is closed." };
  else if (state.blocked !== undefined)
    return { status: "unavailable", reason: state.blocked };
  if (state.saving)
    return { status: "unavailable", reason: "A save is already running." };
  if (!state.local && !state.dirty)
    return { status: "unavailable", reason: "No unsaved changes." };
  return { status: "available" };
}

/** The one cause that stops a write, or none. */
export function saveBlock(
  connected: boolean,
  document: Readonly<{ conflict: unknown; resolving: unknown }>,
): string | undefined {
  if (!connected)
    return "This file's Computer isn't connected. Your changes stay here until it is.";
  if (document.resolving)
    return "The other version is still being sorted out. Save when it finishes.";
  if (document.conflict)
    return "This file changed somewhere else. Choose which version to keep, then save.";
  return undefined;
}
