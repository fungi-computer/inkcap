import {
  type CommitPage,
  type FileList,
  commitPage,
  fileList,
  treeListing,
} from "@fungi.computer/agar/roles/files";
import { failureCause } from "@fungi.computer/agar/errors";
import type { BonsaiTransport } from "./bonsai-file-source.js";

/** A sync can land between the snapshot's reads; this many reads settle it. */
const snapshotReads = 3;

/** The branch's tree, paths and recent history, all read at one commit. */
export async function bonsaiSnapshot(
  request: BonsaiTransport,
  repository: string,
  branch: string,
) {
  const selection = { repo: repository, ref: branch };
  for (let read = 1; ; read++) {
    const root = treeListing.parse(
      await request("files.tree", { ...selection, path: "" }),
    );
    const files = fileList.parse(await request("files.list", selection));
    const history = commitPage.parse(
      await request("commits.list", { ...selection, limit: 20 }),
    );
    if (root.commit.hash === files.commit.hash)
      return snapshotOf(branch, root.commit.hash, files, history);
    // The branch moved mid-read (a sync just landed): read it again.
    if (read === snapshotReads)
      throw new Error(
        "The repository kept changing while loading. Refresh to retry.",
      );
  }
}

function snapshotOf(
  branch: string,
  head: string,
  files: FileList,
  history: CommitPage,
) {
  return {
    head,
    branch,
    files: files.paths.map((path) => ({ path })),
    history: history.commits.map((entry) => entry.commit),
    truncated: files.truncated,
  };
}

export type BonsaiSnapshot = Awaited<ReturnType<typeof bonsaiSnapshot>>;

/** One line for a failed repository action: its stated cause, then what the
 * person keeps. Never the generic "couldn't complete" copy. A cause that
 * already closes with ".", "?" or "!" keeps its own mark, never a second. */
export function repositoryFailureLine(cause: unknown, kept: string): string {
  const stated = failureCause(cause).trimEnd();
  return /[.?!]$/u.test(stated) ? `${stated} ${kept}` : `${stated}. ${kept}`;
}
