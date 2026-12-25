import type { Story, StoryDefault } from "@ladle/react";
import { ReadmeFrame } from "../../../packages/caps/workbench/readme-frame.js";
import { Workspace } from "./inkcap.stories.js";
export default { title: "Inkcap" } satisfies StoryDefault;
export const ReadmeEditor: Story = () => (
  <ReadmeFrame>
    <Workspace />
  </ReadmeFrame>
);
ReadmeEditor.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 1280,
  readme: {
    height: 800,
    ready: ".inkcap-editor pre",
    files: ["apps/inkcap/docs/media/editor.png"],
  },
};
export const ReadmePhone: Story = () => (
  <ReadmeFrame>
    <Workspace />
  </ReadmeFrame>
);
ReadmePhone.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 390,
  readme: {
    height: 844,
    ready: ".inkcap-editor pre",
    files: ["apps/inkcap/docs/media/new-draft-phone.png"],
  },
};
