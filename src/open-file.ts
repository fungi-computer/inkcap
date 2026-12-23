import type { AppRoot } from "@fungi.computer/agar";
import { readComputerFile } from "@fungi.computer/agar/computer";
import {
  binaryPreviewKind,
  readBinaryForOpen,
  readForOpen,
  type OpenTarget,
} from "./read-for-open.js";

export type OpenedFile =
  // `savedCopy`: the Computer could not be asked, so it may hold a newer file.
  | { kind: "text"; contents: string; savedCopy?: boolean }
  | { kind: "image"; blob: Blob; savedCopy?: boolean }
  | { kind: "video"; blob: Blob; savedCopy?: boolean }
  | { kind: "invalid-text" }
  | { kind: "changed" }
  | { kind: "closed" };

export async function readOpenedFile(
  app: AppRoot,
  path: string,
  signal: AbortSignal,
  target?: OpenTarget,
): Promise<OpenedFile> {
  const binary = binaryPreviewKind(path);
  const resize =
    binary?.kind === "image" && binary.mediaType !== "image/svg+xml"
      ? { width: 900, format: "webp" as const }
      : undefined;
  let savedCopy = false;
  const read = () =>
    readComputerFile(
      app.capabilities,
      { path },
      {
        signal,
        resize,
        onSavedCopy: () => {
          savedCopy = true;
        },
      },
    );
  if (binary) {
    const result = await readBinaryForOpen(read, target);
    return result.kind === "ready"
      ? {
          kind: binary.kind,
          savedCopy,
          blob: result.blob.slice(
            0,
            result.blob.size,
            resize && result.blob.type.startsWith("image/")
              ? result.blob.type
              : binary.mediaType,
          ),
        }
      : result;
  }
  const result = await readForOpen(read, target);
  return result.kind === "ready"
    ? { kind: "text", contents: result.contents, savedCopy }
    : result;
}
