import type { AppCommand } from "@fungi.computer/agar";
import { QUICK_OPEN_BINDING } from "./platform-keys.js";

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

const INKCAP_SAVE_COMMAND = {
  id: "save",
  title: "Save",
  category: "File",
  description: "Save the focused Inkcap document",
  projections: {
    bindings: { values: ["mod+s"], order: 1 },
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
  INKCAP_SAVE_COMMAND,
  INKCAP_SAVE_AS_COMMAND,
  INKCAP_OPEN_FILE_COMMAND,
] as const;

export type InkcapCommandId = (typeof INKCAP_COMMAND_LIST)[number]["id"];
