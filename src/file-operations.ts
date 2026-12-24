import { Schema } from "effect";
import type { AppRoot } from "@fungi.computer/agar";
import { appMethods } from "@fungi.computer/agar/backend";
import {
  createComputerFile,
  createComputerFolder,
  listComputerFiles,
  readComputerFile,
  writeComputerFile,
} from "@fungi.computer/agar/computer";
import {
  appComputerRefusalCodeSchema,
  computerRefusalMessage,
} from "@fungi.computer/agar/computer-contracts";
import { AppError, describeAppError } from "@fungi.computer/agar/errors";
import * as z from "zod";

/**
 * Inkcap's file operations on the selected Computer: move (rename), delete and
 * duplicate. Every failure is a {@link FileOperationError} whose message names
 * the real cause in plain words, ready for one toast.
 */
export class FileOperationError extends Error {
  constructor(
    message: string,
    readonly code: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "FileOperationError";
  }
}

const refusalSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
});
const movedSchema = z.object({ from: z.string(), to: z.string() });
const removedSchema = z.object({ path: z.string() });

/** One editable file or folder name, shared by create and move forms. */
export const entryNameSchema = Schema.Trim.check(
  Schema.isPattern(/^(?!\.{1,2}$)[^/]+$/u, {
    message: "Enter a single file or folder name.",
  }),
);

/** The last path segment, without a folder's trailing slash. */
export function entryName(path: string): string {
  return path.replace(/\/+$/u, "").split("/").at(-1) ?? path;
}

// Control characters (C0, DEL, C1) and the marks and overrides that reorder text.
const hiddenCharacters = /[\p{Cc}\p{Bidi_Control}]/gu;

/**
 * A file name or path as text a person can trust: each control or
 * direction character is shown as its code (`\u{202E}`) instead of moving
 * or hiding the letters around it.
 */
export function visibleText(text: string): string {
  return text.replace(
    hiddenCharacters,
    (character) =>
      `\\u{${(character.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`,
  );
}

/** The folder that holds a path. */
export function parentOf(path: string): string {
  const trimmed = path.replace(/\/+$/u, "");
  const separator = trimmed.lastIndexOf("/");
  return separator <= 0 ? "/" : trimmed.slice(0, separator);
}

/** A path as seen from the Explorer root, the way editors copy a relative path. */
export function relativePath(path: string, root: string): string {
  const base = root.replace(/\/+$/u, "");
  const trimmed = path.replace(/\/+$/u, "");
  if (base === "" || base === "/") return trimmed.replace(/^\/+/u, "");
  if (trimmed === base) return ".";
  return trimmed.startsWith(`${base}/`)
    ? trimmed.slice(base.length + 1)
    : trimmed;
}

/** The first free `name copy.ext`, `name copy 2.ext`, … beside the original. */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const dot = name.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let count = 1; ; count += 1) {
    const candidate = `${stem} copy${count === 1 ? "" : ` ${String(count)}`}${extension}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function refusedMessage(
  verb: "move" | "rename" | "delete",
  path: string,
  target: string | undefined,
  code: string,
  stated: string | undefined,
): string {
  const name = entryName(path);
  switch (code) {
    case "conflict":
      return `Couldn't ${verb} ${name}: ${entryName(target ?? path)} already exists in ${parentOf(target ?? path)}.`;
    case "not_found":
      // A move's missing path may be the destination's parent, not the source.
      if (verb === "move")
        return `Couldn't move ${name}: the source path or destination folder no longer exists. Refresh the files and check the destination.`;
      return `Couldn't ${verb} ${name}: it is no longer on the Computer. Refresh the files to see the latest.`;
    case "not_granted":
    case "revoked":
    case "grantor_lost_authority":
      return `Couldn't ${verb} ${name}: Inkcap isn't allowed to change files on this Computer.`;
    default: {
      const known = appComputerRefusalCodeSchema.safeParse(code);
      const reason =
        stated ??
        (known.success
          ? computerRefusalMessage(known.data)
          : `the Computer refused (${code}).`);
      return `Couldn't ${verb} ${name}: ${reason}`;
    }
  }
}

/** What Inkcap's backend file methods take. */
type FileMethodInput =
  | Readonly<{
      method: "moveFile";
      input: Readonly<{ from: string; to: string }>;
    }>
  | Readonly<{
      method: "deleteFile";
      input: Readonly<{ path: string; recursive: boolean }>;
    }>;

/**
 * Call one backend file method and parse its reply with `schema`; a refusal
 * or an unreadable reply is a {@link FileOperationError} in plain words.
 */
async function call<T>(
  app: AppRoot,
  request: FileMethodInput,
  schema: z.ZodType<T>,
  fail: (code: string, stated: string | undefined) => string,
): Promise<T> {
  let reply: Awaited<ReturnType<typeof callMethod>>;
  try {
    reply = await callMethod(app, request);
  } catch (cause) {
    throw new FileOperationError(
      fail("failed", describeAppError(cause).message),
      "failed",
      { cause },
    );
  }
  const refused = refusalSchema.safeParse(reply);
  if (refused.success)
    throw new FileOperationError(
      fail(refused.data.error, refused.data.message),
      refused.data.error,
    );
  const parsed = schema.safeParse(reply);
  if (!parsed.success)
    throw new FileOperationError(
      fail("failed", "the Computer gave an answer Inkcap does not understand."),
      "invalid_reply",
    );
  return parsed.data;
}

function callMethod(app: AppRoot, request: FileMethodInput) {
  return app.capabilities
    .require(appMethods)
    .call(request.method, JSON.stringify(request.input));
}

/** Move or rename one file or folder; nothing may exist at `to`. */
export async function moveEntry(
  app: AppRoot,
  from: string,
  to: string,
): Promise<void> {
  const verb = parentOf(from) === parentOf(to) ? "rename" : "move";
  await call(
    app,
    { method: "moveFile", input: { from, to } },
    movedSchema,
    (code, stated) => refusedMessage(verb, from, to, code, stated),
  );
}

/** Delete one file, or one folder with everything in it. */
export async function deleteEntry(
  app: AppRoot,
  path: string,
  folder: boolean,
): Promise<void> {
  await call(
    app,
    { method: "deleteFile", input: { path, recursive: folder } },
    removedSchema,
    (code, stated) => refusedMessage("delete", path, undefined, code, stated),
  );
}

/** Every name in one folder, page by page. */
export async function folderNames(
  app: AppRoot,
  folder: string,
): Promise<Set<string>> {
  const names = new Set<string>();
  let offset: number | null = 0;
  while (offset !== null) {
    const requested: number = offset;
    const page = await listComputerFiles(app.capabilities, {
      path: folder,
      limit: 256,
      offset: requested,
    });
    for (const entry of page.entries) names.add(entry.name);
    if (page.nextOffset !== null && page.nextOffset <= requested)
      throw new Error("The folder listing did not advance.");
    offset = page.nextOffset;
  }
  return names;
}

/**
 * Copy a file beside itself as `name copy.ext`; returns the new path. The
 * Computer refuses a name taken since the listing, and the next one is tried.
 */
export async function duplicateFile(
  app: AppRoot,
  path: string,
): Promise<string> {
  const name = entryName(path);
  try {
    const folder = parentOf(path);
    const taken = await folderNames(app, folder);
    const content = await readComputerFile(app.capabilities, { path }, {});
    for (;;) {
      const copy = copyName(name, taken);
      const target = `${folder === "/" ? "" : folder}/${copy}`;
      const outcome = await createComputerFile(
        app.capabilities,
        { path: target, content },
        {},
      );
      if (outcome === "created") return target;
      taken.add(copy);
    }
  } catch (cause) {
    throw new FileOperationError(
      `Couldn't duplicate ${name}: ${describeAppError(cause).message}`,
      "failed",
      { cause },
    );
  }
}

/** Write a file; a folder that is missing on its path is made first. */
async function intoFolder<T>(
  app: AppRoot,
  path: string,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (cause) {
    if (!(cause instanceof AppError) || cause.code !== "FILE_NOT_FOUND")
      throw cause;
    await createComputerFolder(app.capabilities, { path: parentOf(path) });
    return write();
  }
}

const textBlob = (contents: string): Blob =>
  new Blob([contents], { type: "text/plain;charset=utf-8" });

/** Save text under a name nothing has yet; `exists` wrote nothing. */
export function createTextFile(
  app: AppRoot,
  path: string,
  contents: string,
  signal: AbortSignal,
): Promise<"created" | "exists"> {
  return intoFolder(app, path, () =>
    createComputerFile(
      app.capabilities,
      { path, content: textBlob(contents) },
      { signal },
    ),
  );
}

/** Write text over whatever is at the path. */
export function writeTextFile(
  app: AppRoot,
  path: string,
  contents: string,
  signal: AbortSignal,
): Promise<void> {
  return intoFolder(app, path, () =>
    writeComputerFile(
      app.capabilities,
      { path, content: textBlob(contents) },
      { signal },
    ),
  );
}

/** Put text on the clipboard; a refusal names the browser's reason. */
export async function copyText(text: string): Promise<void> {
  try {
    await globalThis.navigator.clipboard.writeText(text);
  } catch (cause) {
    throw new FileOperationError(
      `Couldn't copy: the browser blocked clipboard access${cause instanceof Error && cause.message ? ` (${cause.message})` : ""}.`,
      "clipboard",
      { cause },
    );
  }
}
