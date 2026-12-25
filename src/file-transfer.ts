import type { AppRoot } from "@fungi.computer/agar";
import {
  createComputerFile,
  normalizeUploadFilename,
  readComputerFile,
} from "@fungi.computer/agar/computer";
import { describeAppError } from "@fungi.computer/agar/errors";
import { APP_BROWSER_SAVE_MAX_BYTES } from "@fungi.computer/agar";
import {
  entryName,
  FileOperationError,
  folderNames,
} from "./file-operations.js";
import { DownloadRefused } from "./useFileDocument.js";

/** What an upload did with each file. */
export type UploadOutcome = Readonly<{
  /** Paths written. */
  uploaded: readonly string[];
  /** Names left alone because something has them. */
  skipped: readonly string[];
  /** Names that could not be written, and why. */
  failed: readonly Readonly<{ name: string; reason: string }>[];
}>;

/** The path of `name` inside `folder`. */
export function childPath(folder: string, name: string): string {
  const base = folder.replace(/\/+$/u, "");
  return `${base}/${name}`;
}

/**
 * Upload files from the person's device into a folder. A name that already
 * exists there is left alone, never overwritten, and reported as skipped; the
 * Computer checks again as it writes. A file that fails does not stop the next.
 */
export async function uploadFiles(
  app: AppRoot,
  folder: string,
  files: readonly File[],
): Promise<UploadOutcome> {
  const taken = await folderNames(app, folder).catch((cause: unknown) => {
    throw new FileOperationError(
      `Couldn't upload to ${entryName(folder) || folder}: ${describeAppError(cause).message}`,
      "failed",
      { cause },
    );
  });
  const uploaded: string[] = [];
  const skipped: string[] = [];
  const failed: { name: string; reason: string }[] = [];
  for (const file of files) {
    const name = normalizeUploadFilename(file.name);
    if (taken.has(name)) {
      skipped.push(name);
      continue;
    }
    const path = childPath(folder, name);
    const outcome = await createComputerFile(
      app.capabilities,
      { path, content: file },
      {},
    ).catch((cause: unknown) => {
      console.error("Inkcap upload failed", name, cause);
      failed.push({ name, reason: describeAppError(cause).message });
      return "failed" as const;
    });
    if (outcome === "created") uploaded.push(path);
    if (outcome === "exists") skipped.push(name);
    if (outcome !== "failed") taken.add(name);
  }
  return { uploaded, skipped, failed };
}

/** One toast for an upload: what came in, what was left alone, what failed. */
export function uploadMessage(outcome: UploadOutcome, folder: string): string {
  const { uploaded, skipped, failed } = outcome;
  const where = entryName(folder) || folder;
  const lines: string[] = [];
  if (uploaded.length > 0)
    lines.push(
      uploaded.length === 1
        ? `Uploaded ${entryName(uploaded[0] ?? "")} to ${where}.`
        : `Uploaded ${String(uploaded.length)} files to ${where}.`,
    );
  if (skipped.length > 0)
    lines.push(
      `${skipped.join(", ")} already ${skipped.length === 1 ? "exists" : "exist"} there and ${skipped.length === 1 ? "was" : "were"} not replaced.`,
    );
  for (const { name, reason } of failed)
    lines.push(`Couldn't upload ${name}: ${reason}`);
  return lines.join(" ");
}

/** Hand one Computer file to the browser as a download; resolves with what to say. */
export async function downloadFile(
  app: AppRoot,
  path: string,
): Promise<string> {
  const name = entryName(path);
  const read = { savedCopy: false };
  try {
    const file = await readComputerFile(
      app.capabilities,
      { path },
      {
        onSavedCopy: () => {
          read.savedCopy = true;
        },
      },
    );
    if (file.size > APP_BROWSER_SAVE_MAX_BYTES)
      throw new DownloadRefused("too-large");
    const outcome = await app.ui.requestBrowserAction({
      kind: "saveFile",
      name,
      mime: file.type === "" ? "application/octet-stream" : file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    if (outcome.kind === "refused") throw new DownloadRefused(outcome.reason);
    return read.savedCopy
      ? `Downloaded the last saved copy of ${name}. Your Computer didn't answer, so there may be a newer version.`
      : `Downloaded ${name}`;
  } catch (cause) {
    throw new FileOperationError(
      `Couldn't download ${name}: ${cause instanceof DownloadRefused ? cause.message : describeAppError(cause).message}`,
      "failed",
      { cause },
    );
  }
}
