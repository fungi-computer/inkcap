/** Why a save wrote nothing without failing. */
export type SaveAllResult = "saved" | "conflict" | "busy";

export type SaveAllFile = Readonly<{
  name: string;
  save: () => Promise<SaveAllResult>;
}>;

const unsaved = {
  conflict:
    "it changed on the Computer. Open it to choose which version to keep.",
  busy: "another save of it was still running. Choose Save All again.",
};

/**
 * Save every file in turn. One that fails never stops the next; the return
 * names each file that was not saved and why, or is null when all were.
 */
export async function saveAllFiles(
  files: readonly SaveAllFile[],
): Promise<string | null> {
  const failures: string[] = [];
  for (const { name, save } of files)
    failures.push(
      ...(await save().then(
        (result) =>
          result === "saved"
            ? []
            : [`${name} wasn't saved: ${unsaved[result]}`],
        (cause: unknown) => [
          cause instanceof Error ? cause.message : `Couldn't save ${name}.`,
        ],
      )),
    );
  return failures.length === 0 ? null : failures.join(" ");
}
