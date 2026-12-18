/** One line that holds the query, with where the match sits in it. */
export type LineMatch = Readonly<{
  /** Zero-based line in the file. */
  line: number;
  /** Zero-based start of the match in the full line. */
  character: number;
  /** The query's length, to select the match. */
  length: number;
  /** The line as shown: trimmed, and cut around the match when long. */
  preview: string;
  /** Where the match starts in `preview`. */
  start: number;
}>;

const PREVIEW_LIMIT = 160;
const PREVIEW_LEAD = 40;

/**
 * Every line of `text` that holds `query`, ignoring case, as VS Code's search
 * does by default; at most `limit` lines, one match per line.
 */
export function findInText(
  query: string,
  text: string,
  limit: number,
): LineMatch[] {
  const needle = query.toLowerCase();
  if (needle === "") return [];
  const found: LineMatch[] = [];
  const lines = text.split(/\r?\n/u);
  for (let line = 0; line < lines.length && found.length < limit; line++) {
    const full = lines[line] ?? "";
    const character = full.toLowerCase().indexOf(needle);
    if (character < 0) continue;
    const indent = full.length - full.trimStart().length;
    const from =
      full.length - indent > PREVIEW_LIMIT
        ? Math.max(indent, character - PREVIEW_LEAD)
        : indent;
    const cut = full.slice(from, from + PREVIEW_LIMIT).trimEnd();
    const prefix = from > indent ? "…" : "";
    found.push({
      line,
      character,
      length: needle.length,
      preview: `${prefix}${cut}`,
      start: prefix.length + character - from,
    });
  }
  return found;
}

/**
 * A file's text, or null when it is not UTF-8 text (an image or other binary)
 * and so has nothing to search, as editors skip binary files.
 */
export function decodeText(bytes: ArrayBuffer): string | null {
  const view = new Uint8Array(bytes);
  if (view.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(view);
  } catch (cause) {
    if (cause instanceof TypeError) return null;
    throw cause;
  }
}
