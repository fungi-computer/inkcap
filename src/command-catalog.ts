import type { AppCommand } from "@fungi.computer/agar";
import {
  QUICK_OPEN_BINDING,
  SAVE_BINDING,
  SEARCH_FILES_BINDING,
} from "./platform-keys.js";

/** The File menu action shared by Inkcap's UI and its command handler. */
const INKCAP_NEW_DRAFT_COMMAND = {
  id: "new-draft",
  title: "New Draft",
  category: "File",
  description: "Create a new draft in Inkcap",
  projections: {
    bindings: { values: ["<leader>n"], order: 0 },
    menu: { order: 0 },
    palette: { order: 0 },
  },
  action: { presentation: { type: "action" } },
} as const satisfies AppCommand;

const INKCAP_BROWSE_FILES_COMMAND = {
  id: "browse-files",
  title: "Show Files",
  category: "File",
  description: "Choose a file to open from Explorer",
  projections: {
    menu: { order: 1 },
    palette: { order: 2 },
  },
  action: { presentation: { type: "action" } },
} as const satisfies AppCommand;

const INKCAP_GO_TO_FILE_COMMAND = {
  id: "go-to-file",
  title: "Go to File\u2026",
  category: "File",
  description: "Find a file in this folder and open it",
  projections: {
    bindings: { values: [QUICK_OPEN_BINDING], order: 2 },
    palette: { order: 4 },
  },
  action: { presentation: { type: "action" } },
} as const satisfies AppCommand;

const INKCAP_FIND_IN_FILES_COMMAND = {
  id: "find-in-files",
  title: "Find in Files",
  category: "File",
  description: "Search the text of every file in this folder",
  projections: {
    bindings: { values: [SEARCH_FILES_BINDING], order: 3 },
    palette: { order: 6 },
  },
  action: { presentation: { type: "action" } },
} as const satisfies AppCommand;

/** Find in the open file; the editor itself owns Ctrl/Cmd+F. */
const INKCAP_FIND_COMMAND = {
  id: "find",
  title: "Find",
  category: "File",
  description: "Search the open file",
  projections: { palette: { order: 7 } },
  action: { presentation: { type: "action" } },
} as const satisfies AppCommand;

const INKCAP_SAVE_COMMAND = {
  id: "save",
  title: "Save",
  category: "File",
  description: "Save the focused Inkcap document",
  projections: {
    bindings: { values: [SAVE_BINDING], order: 1 },
    menu: { order: 2 },
    palette: { order: 1 },
  },
  action: { presentation: { type: "action" } },
} as const satisfies AppCommand;

const INKCAP_SAVE_AS_COMMAND = {
  id: "save-as",
  title: "Save As\u2026",
  category: "File",
  description: "Save the focused Inkcap document under a new path",
  projections: {
    menu: { order: 3 },
    palette: { order: 3 },
  },
  action: { presentation: { type: "action" } },
} as const satisfies AppCommand;

const INKCAP_OPEN_FILE_COMMAND = {
  id: "open-file",
  title: "Open File",
  category: "File",
  description: "Open a file handed off by another App",
  projections: { menu: { order: 4 } },
  action: {
    inputSchema: {
      type: "object",
      properties: {
        computerId: { type: "string" },
        path: { type: "string" },
      },
      required: ["computerId", "path"],
      additionalProperties: false,
    },
    presentation: { type: "action" },
  },
} as const satisfies AppCommand;

/** The Explorer's file actions, as VS Code and Zed name them in the palette. */
export type InkcapFileAction =
  | "new-file"
  | "new-folder"
  | "rename"
  | "delete"
  | "duplicate"
  | "copy-path"
  | "copy-relative-path"
  | "collapse"
  | "reveal"
  | "download";

/** One Explorer action as a palette command. */
function fileActionCommand(
  id: InkcapFileAction,
  title: string,
  description: string,
  order: number,
) {
  return {
    id,
    title,
    category: "File",
    description,
    projections: { palette: { order } },
    action: { presentation: { type: "action" } },
  } satisfies AppCommand & { id: InkcapFileAction };
}

const fileActionCommands = [
  fileActionCommand(
    "new-file",
    "New File\u2026",
    "Create a file in the Explorer's folder",
    10,
  ),
  fileActionCommand(
    "new-folder",
    "New Folder\u2026",
    "Create a folder in the Explorer's folder",
    11,
  ),
  fileActionCommand(
    "rename",
    "Rename File\u2026",
    "Rename the open file in the Explorer",
    12,
  ),
  fileActionCommand(
    "delete",
    "Delete File\u2026",
    "Delete the open file from the Computer",
    13,
  ),
  fileActionCommand(
    "duplicate",
    "Duplicate File",
    "Copy the open file beside itself",
    14,
  ),
  fileActionCommand(
    "copy-path",
    "Copy Path of Active File",
    "Copy the open file's full path",
    15,
  ),
  fileActionCommand(
    "copy-relative-path",
    "Copy Relative Path of Active File",
    "Copy the open file's path from the Explorer folder",
    16,
  ),
  fileActionCommand(
    "collapse",
    "Collapse Folders in Explorer",
    "Collapse every folder in the Explorer",
    17,
  ),
  fileActionCommand(
    "reveal",
    "Reveal Active File in Explorer",
    "Show the open file in the Explorer",
    18,
  ),
  fileActionCommand(
    "download",
    "Download File",
    "Save a copy of the open file to this device",
    19,
  ),
];

/** Editor tab actions, named as VS Code names them. */
export type InkcapTabAction =
  | "close"
  | "close-others"
  | "close-right"
  | "close-saved"
  | "close-all"
  | "reopen-closed"
  | "save-all";

/**
 * One tab action as a palette command. A binding is VS Code's leader chord on
 * Inkcap's leader (Ctrl/Cmd+K): K S saves all, K U closes saved, K W closes all.
 */
function tabActionCommand(
  id: InkcapTabAction,
  title: string,
  description: string,
  order: number,
  binding?: string,
) {
  return {
    id,
    title,
    category: "File",
    description,
    projections:
      binding === undefined
        ? { palette: { order } }
        : { palette: { order }, bindings: { values: [binding], order } },
    action: { presentation: { type: "action" } },
  } satisfies AppCommand & { id: InkcapTabAction };
}

/** The leader key each tab action is bound to, for menus to print. */
export const TAB_ACTION_LEADER_KEYS = {
  "save-all": "s",
  "close-saved": "u",
  "close-all": "w",
} as const;

const tabActionCommands = [
  tabActionCommand(
    "save-all",
    "Save All",
    "Save every open file with changes",
    5,
    `<leader>${TAB_ACTION_LEADER_KEYS["save-all"]}`,
  ),
  tabActionCommand("close", "Close Editor", "Close the open file", 20),
  tabActionCommand(
    "close-others",
    "Close Other Editors",
    "Close every tab but the open one",
    21,
  ),
  tabActionCommand(
    "close-right",
    "Close Editors to the Right",
    "Close the tabs after the open one",
    22,
  ),
  tabActionCommand(
    "close-saved",
    "Close Saved Editors",
    "Close every tab without unsaved changes",
    23,
    `<leader>${TAB_ACTION_LEADER_KEYS["close-saved"]}`,
  ),
  tabActionCommand(
    "close-all",
    "Close All Editors",
    "Close every tab; unsaved ones ask first",
    24,
    `<leader>${TAB_ACTION_LEADER_KEYS["close-all"]}`,
  ),
  tabActionCommand(
    "reopen-closed",
    "Reopen Closed Editor",
    "Open the file you closed last",
    25,
  ),
];

/**
 * Every command Inkcap registers, in one static list: `useInkcapCommands`
 * registers exactly these, and a handler is required for each id. The command
 * host rejects the whole set when one differs from its Release declaration in
 * `package.json`, so a repository test compares each of these with it.
 */
export const INKCAP_COMMAND_LIST = [
  INKCAP_NEW_DRAFT_COMMAND,
  INKCAP_BROWSE_FILES_COMMAND,
  INKCAP_GO_TO_FILE_COMMAND,
  INKCAP_FIND_IN_FILES_COMMAND,
  INKCAP_FIND_COMMAND,
  INKCAP_SAVE_COMMAND,
  INKCAP_SAVE_AS_COMMAND,
  INKCAP_OPEN_FILE_COMMAND,
  ...fileActionCommands,
  ...tabActionCommands,
] as const;

export type InkcapCommandId = (typeof INKCAP_COMMAND_LIST)[number]["id"];
