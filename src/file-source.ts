import { AppError } from "@fungi.computer/agar/errors";
import type { OpenedFile } from "./open-file.js";
import type { OpenTarget } from "./read-for-open.js";

const fileSaveRefusals = {
  "not-source-writer": "You need write access to this repository.",
  "background-unavailable": "Bonsai can't save files here right now.",
};

/** The repository refused this member's save; its text is safe for a notice. */
export class FileSaveRefused extends AppError {
  constructor(reason: "not-source-writer" | "background-unavailable") {
    super(fileSaveRefusals[reason], {
      code: "CAPABILITY_DENIED",
      retryable: false,
    });
  }
}

/** A tab keeps its original source, including the repository branch. */
export type InkcapFileSource = Readonly<{
  kind: "computer" | "repository";
  id: string;
  label: string;
  read(
    path: string,
    signal: AbortSignal,
    target?: OpenTarget,
  ): Promise<OpenedFile>;
  replace(
    path: string,
    contents: string,
    expectedContent: string,
    signal: AbortSignal,
  ): Promise<void>;
  write(path: string, contents: string, signal: AbortSignal): Promise<void>;
  /** Write a new file; `exists` means something has that name and was kept. */
  create(
    path: string,
    contents: string,
    signal: AbortSignal,
  ): Promise<"created" | "exists">;
}>;
