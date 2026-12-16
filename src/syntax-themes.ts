import { queryOptions } from "@tanstack/react-query";
import { preloadHighlighter, type ThemesType } from "@pierre/diffs";
import { toast } from "@fungi.computer/caps/components/toaster";

/** One palette contract for files, diffs and conflict comparisons. */
export const inkcapSyntaxThemes: ThemesType = {
  dark: "catppuccin-mocha",
  light: "catppuccin-latte",
};

export class SyntaxHighlightLoadError extends Error {
  readonly code = "SYNTAX_HIGHLIGHT_LOAD";

  constructor(cause: unknown) {
    const reason = cause instanceof Error ? cause.message : "internal error";
    super(`Code colors could not load: ${reason}`, { cause });
    this.name = "SyntaxHighlightLoadError";
  }
}

/** Editing may switch palette synchronously while a highlight is in flight. */
export const syntaxHighlighterQuery = () =>
  queryOptions<boolean, SyntaxHighlightLoadError>({
    queryKey: ["inkcap", "syntax-highlighter"],
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      try {
        await preloadHighlighter({
          themes: Object.values(inkcapSyntaxThemes),
          langs: [],
        });
        return true;
      } catch (cause) {
        const error = new SyntaxHighlightLoadError(cause);
        globalThis.console.error("Inkcap syntax highlighting failed", error);
        toast.error(error.message);
        throw error;
      }
    },
  });
