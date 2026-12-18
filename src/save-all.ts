/** One changed file Save All writes; `save` is false when a conflict stopped it. */
export type SaveAllFile = Readonly<{
  name: string;
  save: () => Promise<boolean>;
}>;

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
        (saved) =>
          saved
            ? []
            : [
                `${name} wasn't saved: it changed on the Computer. Open it to choose which version to keep.`,
              ],
        (cause: unknown) => [
          cause instanceof Error ? cause.message : `Couldn't save ${name}.`,
        ],
      )),
    );
  return failures.length === 0 ? null : failures.join(" ");
}
