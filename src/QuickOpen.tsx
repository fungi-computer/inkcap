import { listComputerFiles } from "@fungi.computer/agar/computer";
import { isHiddenEntry } from "@fungi.computer/agar/computer-tree";
import { describeAppError } from "@fungi.computer/agar/errors";
import { messageNotice } from "@fungi.computer/agar/notices";
import type { AppRoot } from "@fungi.computer/agar";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { FileCode2, Search, X } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { matchFiles, recentFirst } from "./fuzzy-files.js";
import { collectProjectFiles, type ProjectFiles } from "./project-files.js";

const RESULT_LIMIT = 12;
const NO_RECENT: readonly string[] = [];
/** A list the caller gave has no sizes, and nothing searches inside it. */
const noSizes: ReadonlyMap<string, number> = new Map();

/** Where quick open finds its files: a Computer folder, or a list it was given. */
export type QuickOpenSource =
  | Readonly<{ kind: "computer"; app: AppRoot; root: string }>
  | Readonly<{ kind: "listed"; paths: readonly string[] }>;

/** A folder walk: loading, then the files it found. */
export type Walk =
  | Readonly<{ status: "loading" }>
  | (Readonly<{ status: "ready" }> & ProjectFiles);

/** The source's files: a Computer folder is walked once, and the walk stops when quick open closes. */
export function useQuickOpenFiles(
  source: QuickOpenSource,
  onFailed: () => void,
): Walk {
  const [walk, setWalk] = useState<Walk>(
    source.kind === "listed"
      ? {
          status: "ready",
          paths: source.paths,
          sizes: noSizes,
          truncated: false,
        }
      : { status: "loading" },
  );
  const failed = useRef(onFailed);
  failed.current = onFailed;
  useEffect(() => {
    if (source.kind === "listed") {
      setWalk({
        status: "ready",
        paths: source.paths,
        sizes: noSizes,
        truncated: false,
      });
      return undefined;
    }
    const controller = new AbortController();
    const { app, root } = source;
    collectProjectFiles(
      async (directory, offset) => {
        const page = await listComputerFiles(app.capabilities, {
          path: directory,
          limit: 256,
          offset,
        });
        return {
          entries: page.entries.filter((entry) => !isHiddenEntry(entry)),
          nextOffset: page.nextOffset,
        };
      },
      root,
      controller.signal,
    )
      .then((found) => {
        setWalk({ status: "ready", ...found });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        failed.current();
        void app.ui
          .notify(
            messageNotice(
              `Files could not be listed: ${describeAppError(cause).message}`,
              "error",
              { reach: "desktop" },
            ),
          )
          .catch((toastCause: unknown) => {
            console.error("Inkcap file list toast failed", toastCause);
          });
      });
    return () => {
      controller.abort();
    };
  }, [source]);
  return walk;
}

/** The element that holds focus, looking inside shadow roots such as the editor's. */
function deepActiveElement(): HTMLElement | null {
  let element: Element | null = globalThis.document.activeElement;
  while (element?.shadowRoot?.activeElement)
    element = element.shadowRoot.activeElement;
  return element instanceof HTMLElement ? element : null;
}

/** A file name with the matched letters marked and the runs between them plain. */
function highlighted(name: string, hits: readonly number[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const at of hits) {
    if (at > from) parts.push(name.slice(from, at));
    parts.push(<mark key={at}>{name.charAt(at)}</mark>);
    from = at + 1;
  }
  if (from < name.length) parts.push(name.slice(from));
  return parts;
}

/** A folder for the result row: the path without its file name, under the root. */
export function folderOf(path: string, root: string): string {
  const folder = path.slice(0, Math.max(path.lastIndexOf("/"), 0));
  const base = root.replace(/\/+$/u, "");
  return folder.startsWith(base) && base !== ""
    ? folder.slice(base.length).replace(/^\//u, "")
    : folder.replace(/^\//u, "");
}

/**
 * Go to file: a fuzzy finder over the folder's files. It mounts when opened and
 * its walk stops when it unmounts. Arrows move, Enter opens, Escape closes and
 * focus returns to where it was; choosing a file leaves focus to the editor.
 */
export function QuickOpen({
  source,
  recent = NO_RECENT,
  onClose,
  onOpenFile,
}: {
  source: QuickOpenSource;
  /** Recently opened files, newest first; they lead an empty query. */
  recent?: readonly string[];
  onClose: () => void;
  onOpenFile: (path: string) => void;
}) {
  const id = useId();
  const walk = useQuickOpenFiles(source, onClose);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const restore = useRef<HTMLElement | null>(deepActiveElement());
  const returnFocus = useRef(true);
  useEffect(() => {
    input.current?.focus();
    const opener = restore.current;
    return () => {
      if (returnFocus.current) opener?.focus();
    };
  }, []);
  const root = source.kind === "computer" ? source.root : "";
  const results = useMemo(
    () =>
      walk.status === "ready"
        ? matchFiles(
            query,
            query.trim() === "" ? recentFirst(walk.paths, recent) : walk.paths,
            RESULT_LIMIT,
          )
        : [],
    [walk, query, recent],
  );
  const chosen = results.length > 0 ? results[cursor] : undefined;
  useEffect(() => {
    globalThis.document
      .getElementById(`${id}-${String(cursor)}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, id]);
  function choose(path: string | undefined): void {
    if (path === undefined) return;
    returnFocus.current = false;
    onOpenFile(path);
    onClose();
  }
  return (
    <div
      className="inkcap-palette-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="inkcap-palette" role="dialog" aria-label="Go to file">
        <div className="inkcap-palette-head">
          <label className="inkcap-palette-input">
            <Search aria-hidden="true" />
            <input
              ref={input}
              role="combobox"
              aria-expanded="true"
              aria-controls={`${id}-results`}
              aria-activedescendant={
                chosen ? `${id}-${String(cursor)}` : undefined
              }
              aria-autocomplete="list"
              aria-label="Go to file"
              placeholder="Go to file"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setCursor(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setCursor((at) => Math.min(at + 1, results.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setCursor((at) => Math.max(at - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  choose(chosen?.path);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  onClose();
                } else if (event.key === "Tab") {
                  event.preventDefault();
                }
              }}
            />
          </label>
          <IconButton
            aria-label="Close Go to file"
            icon={<X />}
            iconSize="sm"
            size="sm"
            onClick={onClose}
          />
        </div>
        <ul id={`${id}-results`} role="listbox" aria-label="Files">
          {results.map((item, index) => (
            <li
              key={item.path}
              id={`${id}-${String(index)}`}
              role="option"
              aria-selected={index === cursor}
              onMouseMove={() => {
                setCursor(index);
              }}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(item.path);
              }}
            >
              <FileCode2 aria-hidden="true" />
              <span className="inkcap-palette-name">
                {highlighted(item.name, item.hits)}
              </span>
              <span className="inkcap-palette-dir">
                {folderOf(item.path, root)}
              </span>
            </li>
          ))}
        </ul>
        {walk.status === "ready" && results.length === 0 ? (
          <p className="inkcap-palette-note">No matching files</p>
        ) : null}
        <div className="inkcap-palette-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>Enter</kbd> open
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
          <span className="inkcap-palette-status" role="status">
            {walk.status === "loading"
              ? "Searching…"
              : walk.truncated
                ? `First ${String(walk.paths.length)} files`
                : ""}
          </span>
        </div>
      </div>
    </div>
  );
}
