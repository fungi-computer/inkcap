import { getFiletypeFromFileName } from "@pierre/diffs";

// Names the editor's own highlighter language in the way people say it.
const names = new Map([
  ["typescript", "TypeScript"],
  ["tsx", "TSX"],
  ["javascript", "JavaScript"],
  ["jsx", "JSX"],
  ["json", "JSON"],
  ["jsonc", "JSON with comments"],
  ["css", "CSS"],
  ["html", "HTML"],
  ["markdown", "Markdown"],
  ["mdx", "MDX"],
  ["yml", "YAML"],
  ["yaml", "YAML"],
  ["toml", "TOML"],
  ["python", "Python"],
  ["rust", "Rust"],
  ["go", "Go"],
  ["sql", "SQL"],
  ["shellscript", "Shell"],
  ["bash", "Shell"],
  ["zsh", "Shell"],
  ["dockerfile", "Dockerfile"],
  ["text", "Plain text"],
]);

/** The language the status bar names for a file path, from the highlighter's own file-type table. */
export function languageLabel(path: string): string {
  const id = getFiletypeFromFileName(path.split("/").at(-1) ?? path);
  return names.get(id) ?? id.charAt(0).toUpperCase() + id.slice(1);
}
