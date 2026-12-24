import { readComputerFile } from "@fungi.computer/agar/computer";
import { describeAppError } from "@fungi.computer/agar/errors";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { FileCode2, Search, X } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { ProjectFiles } from "./project-files.js";
import { decodeText, findInText, type LineMatch } from "./file-search.js";
import {
  folderOf,
  useQuickOpenFiles,
  type QuickOpenSource,
} from "./QuickOpen.js";

/** Files larger than this (1 MB) are skipped, as editors skip huge files in search. */
const SEARCH_FILE_LIMIT = 1_000_000;
/** Lines shown per file and in all, so a common word stays quick. */
const PER_FILE_LIMIT = 50;
const TOTAL_LIMIT = 300;
/** Reads in flight at once. */
const READ_CONCURRENCY = 6;
/** Typing settles this long before a search starts. */
const SETTLE_MS = 200;

/** One file's matches; `order` is its place in the walk, so results read top-down. */
type FileHits = Readonly<{
  path: string;
  order: number;
  matches: readonly LineMatch[];
}>;
type SearchState = Readonly<{
  term: string;
  files: readonly FileHits[];
  searched: number;
  total: number;
  unreadable: number;
  /** Files passed over for their size. */
  large: number;
  done: boolean;
  capped: boolean;
}>;

const idle: SearchState = {
  term: "",
  files: [],
  searched: 0,
  total: 0,
  unreadable: 0,
  large: 0,
  done: true,
  capped: false,
};

/** What a search left out, in plain words; empty when it read everything. */
function searchLimits(search: SearchState, truncated: boolean): string {
  const { large, searched } = search;
  return [
    truncated ? `Searched the first ${String(searched)} files.` : "",
    large > 0
      ? `Skipped ${String(large)} ${large === 1 ? "file" : "files"} over 1 MB.`
      : "",
  ]
    .filter((line) => line !== "")
    .join(" ");
}

/** Search the folder's text files for `term`, reporting as files finish. */
function useFileSearch(
  source: QuickOpenSource,
  found: ProjectFiles | null,
  term: string,
): SearchState {
  const [state, setState] = useState<SearchState>(idle);
  useEffect(() => {
    if (term === "" || found === null || source.kind !== "computer") {
      setState(idle);
      return undefined;
    }
    const controller = new AbortController();
    const { app } = source;
    const { paths, sizes } = found;
    let lines = 0;
    let next = 0;
    setState({ ...idle, term, done: false });
    /** One file's matches, null when it has none or is binary, or why it was not searched. */
    const searchFile = (
      path: string,
      order: number,
    ): Promise<FileHits | "unreadable" | "large" | null> => {
      // The listing already says how big it is; a huge file is never read.
      if ((sizes.get(path) ?? 0) > SEARCH_FILE_LIMIT)
        return Promise.resolve("large" as const);
      return readComputerFile(
        app.capabilities,
        { path },
        { signal: controller.signal },
      )
        .then(async (file) => {
          // It may have grown since the listing.
          if (file.size > SEARCH_FILE_LIMIT) return "large" as const;
          const text = decodeText(await file.arrayBuffer());
          if (text === null) return null;
          const matches = findInText(term, text, PER_FILE_LIMIT);
          return matches.length === 0 ? null : { path, order, matches };
        })
        .then(
          (hits) => hits,
          (cause: unknown) => {
            if (!controller.signal.aborted)
              console.error(
                "Inkcap search could not read a file",
                path,
                describeAppError(cause).message,
              );
            return "unreadable" as const;
          },
        );
    };
    // Read after each await: the search may have been replaced meanwhile.
    const stopped = (): boolean => controller.signal.aborted;
    const worker = async (): Promise<void> => {
      while (!stopped() && lines < TOTAL_LIMIT && next < paths.length) {
        const order = next++;
        const hits = await searchFile(paths[order], order);
        if (stopped()) return;
        const matched =
          hits === null || hits === "unreadable" || hits === "large"
            ? null
            : hits;
        lines += matched?.matches.length ?? 0;
        setState((current) => ({
          ...current,
          searched: current.searched + 1,
          unreadable: current.unreadable + (hits === "unreadable" ? 1 : 0),
          large: current.large + (hits === "large" ? 1 : 0),
          files:
            matched === null
              ? current.files
              : [...current.files, matched].sort((a, b) => a.order - b.order),
          total: current.total + (matched?.matches.length ?? 0),
        }));
      }
    };
    void Promise.all(
      Array.from({ length: READ_CONCURRENCY }, () => worker()),
    ).then(() => {
      if (controller.signal.aborted) return;
      setState((current) => ({
        ...current,
        done: true,
        capped: lines >= TOTAL_LIMIT,
      }));
    });
    return () => {
      controller.abort();
    };
  }, [source, found, term]);
  return state;
}

/** A line with its match marked. */
function Preview({ match }: { match: LineMatch }) {
  const { preview, start, length } = match;
  return (
    <span className="inkcap-search-line">
      {preview.slice(0, start)}
      <mark>{preview.slice(start, start + length)}</mark>
      {preview.slice(start + length)}
    </span>
  );
}

/**
 * Find in Files (Ctrl/Cmd+Shift+F): type, and every line that holds the
 * words is listed under its file. Arrows move, Enter opens the file with the
 * caret at the match, Escape closes and focus returns.
 */
export function SearchFiles({
  source,
  onClose,
  onOpenMatch,
}: {
  source: QuickOpenSource;
  onClose: () => void;
  onOpenMatch: (path: string, match: LineMatch) => void;
}) {
  const id = useId();
  const walk = useQuickOpenFiles(source, onClose);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const restore = useRef<Element | null>(globalThis.document.activeElement);
  const returnFocus = useRef(true);
  useEffect(() => {
    input.current?.focus();
    const opener = restore.current;
    return () => {
      if (returnFocus.current && opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(query.trim());
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [query]);
  const search = useFileSearch(
    source,
    walk.status === "ready" ? walk : null,
    term,
  );
  const rows = search.files.flatMap((file) =>
    file.matches.map((match) => ({ path: file.path, match })),
  );
  const chosen =
    rows.length > 0 ? rows[Math.min(cursor, rows.length - 1)] : undefined;
  useEffect(() => {
    globalThis.document
      .getElementById(`${id}-${String(cursor)}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, id]);
  function choose(row: (typeof rows)[number] | undefined): void {
    if (row === undefined) return;
    returnFocus.current = false;
    onOpenMatch(row.path, row.match);
    onClose();
  }
  const root = source.kind === "computer" ? source.root : "";
  const status =
    walk.status === "loading"
      ? "Listing files…"
      : !search.done
        ? `Searching ${String(search.searched)} of ${String(walk.paths.length)} files…`
        : term === ""
          ? ""
          : `${String(search.total)} ${search.total === 1 ? "result" : "results"} in ${String(search.files.length)} ${search.files.length === 1 ? "file" : "files"}${search.capped ? " (first results)" : ""}${search.unreadable > 0 ? `, ${String(search.unreadable)} unreadable` : ""}`;
  const limits =
    search.done && term !== "" && walk.status === "ready"
      ? searchLimits(search, walk.truncated)
      : "";
  let index = -1;
  return (
    <div
      className="inkcap-palette-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="inkcap-palette inkcap-search"
        role="dialog"
        aria-label="Find in Files"
      >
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
              aria-label="Find in Files"
              placeholder="Search files"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setCursor(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setCursor((at) => Math.min(at + 1, rows.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setCursor((at) => Math.max(at - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  choose(chosen);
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
            aria-label="Close Find in Files"
            icon={<X />}
            iconSize="sm"
            size="sm"
            onClick={onClose}
          />
        </div>
        <ul id={`${id}-results`} role="listbox" aria-label="Results">
          {search.files.map((file) => (
            <Fragment key={file.path}>
              <li role="presentation" className="inkcap-search-file">
                <FileCode2 aria-hidden="true" />
                <span className="inkcap-palette-name">
                  {file.path.split("/").at(-1)}
                </span>
                <span className="inkcap-palette-dir">
                  {folderOf(file.path, root)}
                </span>
                <span className="inkcap-search-count">
                  {file.matches.length}
                </span>
              </li>
              {file.matches.map((match) => {
                index += 1;
                const at = index;
                return (
                  <li
                    key={`${file.path}:${String(match.line)}`}
                    id={`${id}-${String(at)}`}
                    role="option"
                    aria-selected={at === cursor}
                    aria-label={`${file.path.split("/").at(-1) ?? ""} line ${String(match.line + 1)}: ${match.preview}`}
                    onMouseMove={() => {
                      setCursor(at);
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      choose({ path: file.path, match });
                    }}
                  >
                    <span className="inkcap-search-number">
                      {match.line + 1}
                    </span>
                    <Preview match={match} />
                  </li>
                );
              })}
            </Fragment>
          ))}
        </ul>
        {source.kind !== "computer" ? (
          <p className="inkcap-palette-note">
            Search reads files on a Computer. Choose a Computer folder to search
            it.
          </p>
        ) : search.done && term !== "" && rows.length === 0 ? (
          <p className="inkcap-palette-note">No results</p>
        ) : null}
        {limits === "" ? null : (
          <p className="inkcap-palette-note inkcap-search-limits">{limits}</p>
        )}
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
            {status}
          </span>
        </div>
      </div>
    </div>
  );
}
