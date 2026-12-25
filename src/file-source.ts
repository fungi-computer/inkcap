import { AppError } from "@fungi.computer/agar/errors";
import { repositoryFileByteLimit } from "@fungi.computer/agar/roles/files";
import type { OpenedFile } from "./open-file.js";
import type { OpenTarget } from "./read-for-open.js";

/** The most a repository file may hold, as a person reads it. */
export const repositoryFileLimitLabel = `${String(repositoryFileByteLimit / 1024)} KB`;

const fileSaveRefusals = {
  "not-source-writer": "You need write access to this repository.",
  "background-unavailable": "Bonsai can't save files here right now.",
  "too-large": `Bonsai saves files up to ${repositoryFileLimitLabel} from the editor, and this one is larger. Shorten it, or choose More, then Download a copy.`,
};

/** The repository refused this member's save; its text is safe for a notice. */
export class FileSaveRefused extends AppError {
  constructor(reason: keyof typeof fileSaveRefusals) {
    super(fileSaveRefusals[reason], {
      code: reason === "too-large" ? "FILE_TOO_LARGE" : "CAPABILITY_DENIED",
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

/** The file as its owner holds it now; reading it changes nothing. */
export type CurrentText = Readonly<{
  contents: string;
  /** Drop a saved copy this text replaces. */
  adopt?: () => Promise<void>;
}>;
