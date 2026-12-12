import type { AppRoot } from "@fungi.computer/agar";
import { readComputerFile } from "@fungi.computer/agar/computer";
import {
  binaryPreviewKind,
  readBinaryForOpen,
  readForOpen,
  type OpenTarget,
} from "./read-for-open.js";

export type OpenedFile =
  | { kind: "text"; contents: string }
  | { kind: "image"; blob: Blob }
  | { kind: "video"; blob: Blob }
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
  const read = () =>
    readComputerFile(app.capabilities, { path }, { signal, resize });
  if (binary) {
    const result = await readBinaryForOpen(read, target);
    return result.kind === "ready"
      ? {
          kind: binary.kind,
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
    ? { kind: "text", contents: result.contents }
    : result;
}
