/** A file that matched a query, with the name letters to highlight. */
export type FileMatch = Readonly<{
  path: string;
  name: string;
  /** Indices into `name` of the matched letters; empty when only the folder matched. */
  hits: readonly number[];
}>;

/** The leftmost subsequence match of `query` in `text`, or null. */
function subsequence(query: string, text: string): number[] | null {
  const hits: number[] = [];
  const lower = text.toLowerCase();
  let at = 0;
  for (const letter of query.toLowerCase()) {
    const found = lower.indexOf(letter, at);
    if (found < 0) return null;
    hits.push(found);
    at = found + 1;
  }
  return hits;
}

/**
 * Files whose name holds the query's letters in order, best first: an early
 * and tight match beats a late and scattered one, and a shorter name beats a
 * longer one. A file whose folder holds the letters ranks after every name
 * match. An empty query lists files in the order given.
 */
export function matchFiles(
  query: string,
  paths: readonly string[],
  limit: number,
): FileMatch[] {
  const needle = query.trim();
  const ranked: { match: FileMatch; score: number }[] = [];
  for (const path of paths) {
    const name = path.split("/").at(-1) ?? path;
    if (needle === "") {
      ranked.push({ match: { path, name, hits: [] }, score: 0 });
      continue;
    }
    const inName = subsequence(needle, name);
    if (inName) {
      const first = inName[0] ?? 0;
      const last = inName.at(-1) ?? first;
      const gaps = last - first - (inName.length - 1);
      ranked.push({
        match: { path, name, hits: inName },
        score: first * 3 + gaps * 2 + name.length / 100,
      });
    } else if (subsequence(needle, path)) {
      ranked.push({
        match: { path, name, hits: [] },
        score: 1000 + path.length,
      });
    }
  }
  if (needle !== "") ranked.sort((a, b) => a.score - b.score);
  return ranked.slice(0, limit).map((item) => item.match);
}

/**
 * The folder's files with the recently opened ones first, newest first, the
 * way an editor's Go to file opens: only recent files that are still listed.
 */
export function recentFirst(
  paths: readonly string[],
  recent: readonly string[],
): readonly string[] {
  const listed = new Set(paths);
  const first = [...new Set(recent)].filter((path) => listed.has(path));
  const seen = new Set(first);
  return [...first, ...paths.filter((path) => !seen.has(path))];
}
