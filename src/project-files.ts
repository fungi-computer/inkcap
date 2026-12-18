/** One entry of a directory page, as far as a walk needs to know it. */
export type ListedEntry = Readonly<{
  name: string;
  type: string;
  /** Bytes, for a file. */
  size: number;
}>;

/** One page of a directory; `nextOffset` is null on the last page. */
export type ListedPage = Readonly<{
  entries: readonly ListedEntry[];
  nextOffset: number | null;
}>;

export type ListDirectory = (
  directory: string,
  offset: number,
) => Promise<ListedPage>;

/** The files a walk found, and whether a bound stopped it before the end. */
export type ProjectFiles = Readonly<{
  paths: readonly string[];
  /** Each path's bytes, as its listing gave them. */
  sizes: ReadonlyMap<string, number>;
  truncated: boolean;
}>;

export type ProjectWalkLimits = Readonly<{
  maxFiles: number;
  maxDepth: number;
  /** Folder names that hold generated files nobody opens by name. */
  skip: ReadonlySet<string>;
}>;

const defaultProjectWalkLimits: ProjectWalkLimits = {
  maxFiles: 2000,
  maxDepth: 6,
  skip: new Set(["node_modules"]),
};

/**
 * Every file under a root, breadth first so shallow files come first, bounded
 * by a file count and a depth. Each directory is read page by page. Aborting
 * stops the walk before its next request, and a listing that does not advance
 * is an error, not an endless loop.
 */
export async function collectProjectFiles(
  list: ListDirectory,
  root: string,
  signal: AbortSignal,
  limits: ProjectWalkLimits = defaultProjectWalkLimits,
): Promise<ProjectFiles> {
  const paths: string[] = [];
  const sizes = new Map<string, number>();
  let truncated = false;
  const queue: { directory: string; depth: number }[] = [
    { directory: root, depth: 0 },
  ];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const { directory, depth } = next;
    let offset: number | null = 0;
    while (offset !== null) {
      signal.throwIfAborted();
      const requested: number = offset;
      const page = await list(directory, requested);
      signal.throwIfAborted();
      if (page.nextOffset !== null && page.nextOffset <= requested)
        throw new Error("The folder listing did not advance.");
      for (const entry of page.entries) {
        const path = `${directory.replace(/\/+$/u, "")}/${entry.name}`;
        if (entry.type === "file") {
          if (paths.length >= limits.maxFiles)
            return { paths, sizes, truncated: true };
          paths.push(path);
          sizes.set(path, entry.size);
        } else if (entry.type === "directory" && !limits.skip.has(entry.name)) {
          if (depth + 1 > limits.maxDepth) truncated = true;
          else queue.push({ directory: path, depth: depth + 1 });
        }
      }
      offset = page.nextOffset;
    }
  }
  return { paths, sizes, truncated };
}
