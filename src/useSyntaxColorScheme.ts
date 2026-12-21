import { useLayoutEffect, useState, type RefObject } from "react";
import { subscribeTheme } from "@fungi.computer/stipe/theme";

export type SyntaxColorScheme = "light" | "dark";

/** Resolve the App's CSS palette, including host-installed themes and scoped windows. */
export function useSyntaxColorScheme(
  ref: RefObject<HTMLElement>,
): SyntaxColorScheme {
  const [scheme, setScheme] = useState<SyntaxColorScheme>("light");
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const root =
      element.closest<HTMLElement>("[data-theme]") ??
      element.ownerDocument.documentElement;
    const view = element.ownerDocument.defaultView;
    if (!view) return;
    const update = () => {
      setScheme(
        view.getComputedStyle(root).colorScheme === "dark" ? "dark" : "light",
      );
    };
    update();
    return subscribeTheme(update, root);
  }, [ref]);
  return scheme;
}
