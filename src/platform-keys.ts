import { parseChord, type ShellChord } from "@fungi.computer/nacre/keys";

/** The shell's leader chord, written the way a binding names it. */
const LEADER_BINDING = "mod+k";

function onMac(): boolean {
  return /Mac|iPhone|iPad/u.test(navigator.userAgent);
}

/** One label per key of a chord: Command shows only on macOS. */
function chordKeys(chord: ShellChord, mac: boolean): readonly string[] {
  const keys: string[] = [];
  if (chord.ctrl) keys.push(mac ? "\u2303" : "Ctrl");
  if (chord.alt) keys.push(mac ? "\u2325" : "Alt");
  if (chord.shift) keys.push(mac ? "\u21E7" : "Shift");
  if (chord.meta) keys.push(mac ? "\u2318" : "Win");
  keys.push(chord.key.toUpperCase());
  return keys;
}

/** Go to file: the binding the command registers and the empty editor shows. */
export const QUICK_OPEN_BINDING = "mod+p";

/** Save the open file. */
export const SAVE_BINDING = "mod+s";

/** Find in Files, VS Code's Ctrl/Cmd+Shift+F. */
export const SEARCH_FILES_BINDING = "mod+shift+f";

/** The keys of a binding for this platform, such as Ctrl and P, or Command and P on a Mac. */
export function bindingKeys(binding: string, mac = onMac()): readonly string[] {
  const chord = parseChord(binding, mac);
  return chord ? chordKeys(chord, mac) : [];
}

/** The keys of the leader chord for this platform, such as ["Ctrl", "K"]. */
export function leaderKeys(mac = onMac()): readonly string[] {
  return bindingKeys(LEADER_BINDING, mac);
}

/** The leader chord as one tooltip string, such as "Ctrl+K". */
export function leaderText(mac = onMac()): string {
  return leaderKeys(mac).join(mac ? "" : "+");
}

/** A binding as one hint, such as "Ctrl+F", or "⌘F" on a Mac. */
export function bindingText(binding: string, mac = onMac()): string {
  return bindingKeys(binding, mac).join(mac ? "" : "+");
}

/** A leader chord as menus print it, such as "Ctrl+K U" or "⌘K U". */
export function leaderChordText(key: string, mac = onMac()): string {
  return `${leaderText(mac)} ${key.toUpperCase()}`;
}

/** The key that deletes a tree row: Delete, or Command+Backspace on a Mac. */
export function deleteKeyText(mac = onMac()): string {
  return mac ? "⌘⌫" : "Delete";
}

/** Whether a key press asks to delete the focused tree row. */
export function isDeleteKey(event: KeyboardEvent, mac = onMac()): boolean {
  return mac
    ? event.key === "Backspace" && event.metaKey
    : event.key === "Delete" && !event.ctrlKey && !event.metaKey;
}
