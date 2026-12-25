import { AppError } from "@fungi.computer/agar/errors";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import {
  copyRebuildPage,
  copyRebuildScope,
  fileContent,
  fileDiscardInput,
  fileDiscardResult,
  fileSaveInput,
  fileSaveResult,
  fileSyncResult,
  readCopyRebuilding,
  repositoryFileByteLimit,
  type FileContent,
  type FileSaveResult,
} from "@fungi.computer/agar/roles/files";
import {
  FileSaveRefused,
  type CurrentText,
  type InkcapFileSource,
} from "./file-source.js";

export type BonsaiTransport = (
  method: string,
  input: WhistleJsonValue,
) => Promise<WhistleJsonValue>;

/** One editor request drives at most this many Bonsai copy-rebuild pages. */
const rebuildPageLimit = 256;

export async function bonsaiRequestUntilReady(
  method: string,
  input: WhistleJsonValue,
  request: BonsaiTransport,
  signal: AbortSignal,
  rebuilding: (active: boolean) => void,
): Promise<WhistleJsonValue> {
  signal.throwIfAborted();
  const ready = await request(method, input);
  if (!readCopyRebuilding.safeParse(ready).success) return ready;
  rebuilding(true);
  try {
    let cursor: string | null = null;
    let done = false;
    for (let page = 0; page < rebuildPageLimit && !done; page++) {
      signal.throwIfAborted();
      const next = copyRebuildPage.parse(
        await request("rebuildCopies", { ...copyRebuildScope(input), cursor }),
      );
      done = next.done;
      cursor = next.cursor;
      signal.throwIfAborted();
      // One page may be all this request waited for.
      const result = await request(method, input);
      if (!readCopyRebuilding.safeParse(result).success) return result;
    }
    if (!done)
      throw new AppError(
        "Bonsai is still preparing this repository. Try again shortly.",
        { code: "TIMEOUT", retryable: true },
      );
    throw new Error("The repository changed while loading. Refresh to retry.");
  } finally {
    rebuilding(false);
  }
}

type Baseline = {
  file: FileContent;
  contents: string;
  version: number | null;
};
const asBaseline = (file: FileContent): Baseline => ({
  file,
  contents: file.pending?.text ?? file.text ?? "",
  version: file.version,
});

export function bonsaiFileSource({
  repository,
  branch,
  request,
  onSaved,
  onSaveState,
}: {
  repository: string;
  branch: string;
  request: BonsaiTransport;
  onSaved: () => void;
  onSaveState: (path: string, result: FileSaveResult | null) => void;
}): InkcapFileSource & {
  retry(path: string, signal: AbortSignal): Promise<void>;
  refreshPending(signal: AbortSignal): Promise<void>;
  readCommitted(path: string, signal: AbortSignal): Promise<CurrentText>;
} {
  const baselines = new Map<string, Baseline>();
  const pendingSyncs = new Map<string, number>();
  const syncAttempts = new Map<string, number>();
  function report(path: string, result: FileSaveResult) {
    if (result.kind === "saved") pendingSyncs.set(path, result.revision);
    else pendingSyncs.delete(path);
    onSaveState(path, result);
  }
  function reportFile(path: string, file: FileContent) {
    const pending = file.pending;
    if (pending?.state === "pending")
      report(path, {
        kind: "saved",
        revision: pending.revision,
        state: "pending",
      });
    else if (pending?.state === "conflict")
      report(path, {
        kind: "conflict",
        revision: pending.revision,
        theirs: pending.theirs,
      });
    else if (pending?.state === "failed")
      report(path, {
        kind: "failed",
        revision: pending.revision,
        reason: pending.failure ?? "sync_failed",
      });
    else if (file.version !== null)
      report(path, {
        kind: "synced",
        revision: file.version,
        commit: file.commit,
      });
  }
  function reportSyncFailure(
    path: string,
    revision: number,
    signal: AbortSignal,
  ) {
    if (
      baselines.get(path)?.version !== revision ||
      pendingSyncs.get(path) !== revision ||
      signal.aborted
    )
      return;
    report(path, { kind: "failed", revision, reason: "sync_failed" });
  }
  function startSync(path: string, revision: number, signal: AbortSignal) {
    // Opening the same saved revision must not enqueue repeated retries.
    if (syncAttempts.get(path) === revision) return;
    syncAttempts.set(path, revision);
    void sync(path, signal).catch((cause: unknown) => {
      console.error("Bonsai sync status could not be refreshed", cause);
      reportSyncFailure(path, revision, signal);
    });
  }
  async function read(path: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const file = fileContent.parse(
      await request("files.read", { repo: repository, ref: branch, path }),
    );
    signal.throwIfAborted();
    if (file.binary)
      throw new Error("This Bonsai file is not a text document.");
    if (file.text === null && file.blob !== null)
      throw new AppError("This Bonsai file is too large to edit.", {
        code: "FILE_TOO_LARGE",
        retryable: false,
      });
    return file;
  }
  /** Drop the saved copy, only once the text replacing it is in hand. */
  async function adopt(
    path: string,
    file: FileContent,
    contents: string,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const baseline = baselines.get(path);
    if (!baseline)
      throw new Error("Reopen this saved file before reloading it.");
    const committed = { ...file };
    delete committed.pending;
    const next = { file: committed, contents, version: baseline.version };
    if (baseline.version === null) {
      baselines.set(path, next);
      return;
    }
    const input = fileDiscardInput.parse({
      repo: repository,
      branch,
      path,
      revision: baseline.version,
    });
    const result = fileDiscardResult.parse(
      await request("files.discard", input),
    );
    signal.throwIfAborted();
    if (result.kind === "conflict")
      throw new AppError("Your saved file changed. Compare before reloading.", {
        code: "CONFLICT",
        retryable: true,
      });
    if (baselines.get(path)?.version !== baseline.version) return;
    baselines.set(path, next);
    pendingSyncs.delete(path);
    syncAttempts.delete(path);
    onSaveState(path, null);
    onSaved();
  }
  async function sync(path: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const requestedRevision = baselines.get(path)?.version;
    const pendingRevision = pendingSyncs.get(path);
    const result = fileSyncResult.parse(await request("files.sync", {}));
    signal.throwIfAborted();
    if (baselines.get(path)?.version !== requestedRevision) return;
    // A read may have observed settlement while this older reply was delayed.
    if (
      pendingRevision !== undefined &&
      pendingSyncs.get(path) !== pendingRevision
    )
      return;
    const settled = result.settled.find(
      (entry) =>
        entry.repo === repository &&
        entry.branch === branch &&
        entry.path === path,
    );
    if (settled) {
      if (settled.result.kind === "refused")
        throw new FileSaveRefused(settled.result.reason);
      const baseline = baselines.get(path);
      if (settled.result.revision !== baseline?.version)
        throw new AppError("Your saved file changed. Compare before syncing.", {
          code: "CONFLICT",
          retryable: true,
        });
      report(path, settled.result);
      onSaved();
    } else {
      const revision = baselines.get(path)?.version;
      if (revision !== null && revision !== undefined)
        report(path, { kind: "saved", revision, state: "pending" });
    }
  }
  async function save(
    path: string,
    text: string,
    expectedContent: string | undefined,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    let baseline = baselines.get(path);
    if (expectedContent === undefined)
      baseline = asBaseline(await read(path, signal));
    if (!baseline) throw new Error("Reopen this Bonsai file before saving.");
    if (expectedContent !== undefined && baseline.contents !== expectedContent)
      throw new AppError("The file baseline changed. Compare before saving.", {
        code: "CONFLICT",
        retryable: true,
      });
    if (expectedContent !== undefined) {
      const current = await read(path, signal);
      if (
        current.version !== baseline.version ||
        (current.pending?.text ?? current.text ?? "") !== baseline.contents
      )
        throw new AppError("The file changed. Compare before saving.", {
          code: "CONFLICT",
          retryable: true,
        });
      if (current.pending === undefined) baseline.file = current;
    }
    if ((await saveOver(baseline, path, text, signal)) === "conflict")
      throw new AppError("Your saved file changed. Compare before saving.", {
        code: "CONFLICT",
        retryable: true,
      });
  }
  /** Save against exactly this base; Bonsai refuses it once the file moved on. */
  async function saveOver(
    baseline: Baseline,
    path: string,
    text: string,
    signal: AbortSignal,
    creating = false,
  ): Promise<"saved" | "conflict"> {
    if (new TextEncoder().encode(text).byteLength > repositoryFileByteLimit)
      throw new FileSaveRefused("too-large");
    const input = fileSaveInput.parse({
      repo: repository,
      branch,
      path,
      baseCommit: baseline.file.commit,
      baseBlob: baseline.file.blob,
      text,
      revision: baseline.version,
    });
    const result = fileSaveResult.parse(await request("files.save", input));
    if (result.kind === "refused") throw new FileSaveRefused(result.reason);
    // Someone else's new file is not a conflict in a file this person has open.
    if (result.kind === "conflict" && creating) return "conflict";
    report(path, result);
    if (result.kind === "conflict") return "conflict";
    baselines.set(path, {
      file: baseline.file,
      contents: text,
      version: result.revision,
    });
    onSaved();
    if (result.kind === "saved") startSync(path, result.revision, signal);
    return "saved";
  }
  return {
    kind: "repository",
    id: `${repository}:${branch}`,
    label: `${repository} · ${branch}`,
    async read(path, signal, target) {
      const revision = target?.revision;
      const file = await read(path, signal);
      if (target?.closed) return { kind: "closed" };
      if (target && target.revision !== revision) return { kind: "changed" };
      const contents = file.pending?.text ?? file.text ?? "";
      baselines.set(path, { file, contents, version: file.version });
      if (file.pending?.state === "pending") {
        if (
          syncAttempts.get(path) !== file.pending.revision ||
          pendingSyncs.has(path)
        )
          reportFile(path, file);
        startSync(path, file.pending.revision, signal);
      } else reportFile(path, file);
      return { kind: "text", contents };
    },
    replace: (path, text, expectedContent, signal) =>
      save(path, text, expectedContent, signal),
    write: (path, text, signal) => save(path, text, undefined, signal),
    async create(path, text, signal) {
      signal.throwIfAborted();
      // A private save not yet in Git holds its name too.
      const file = fileContent.parse(
        await request("files.read", { repo: repository, ref: branch, path }),
      );
      if (file.blob !== null || file.version !== null) return "exists";
      signal.throwIfAborted();
      // This read is the base: a file that appears after it is never replaced.
      const saved = await saveOver(asBaseline(file), path, text, signal, true);
      return saved === "conflict" ? "exists" : "created";
    },
    retry: sync,
    async refreshPending(signal) {
      // The existing repository refresh also observes private saves. A Git head
      // can already be visible before its private row settles; no event or head
      // change is required, and this never writes the file or retries a job.
      for (const [path, revision] of pendingSyncs) {
        try {
          const file = await read(path, signal);
          if (
            baselines.get(path)?.version !== revision ||
            !pendingSyncs.has(path)
          )
            continue;
          if (file.version !== revision)
            throw new AppError(
              "Your saved file changed. Compare before syncing.",
              {
                code: "CONFLICT",
                retryable: true,
              },
            );
          reportFile(path, file);
        } catch (cause) {
          console.error("Bonsai sync status could not be refreshed", cause);
          reportSyncFailure(path, revision, signal);
        }
      }
    },
    async readCommitted(path, signal) {
      const file = await read(path, signal);
      const contents = file.text ?? "";
      if (!baselines.has(path))
        baselines.set(path, { file, contents, version: file.version });
      return { contents, adopt: () => adopt(path, file, contents, signal) };
    },
  };
}
