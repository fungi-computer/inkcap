import type { StoryDefault } from "@ladle/react";
import { useEffect, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import { InkcapApp } from "../src/InkcapApp.js";
import {
  createInkcapFixture,
  projectPath,
  type InkcapScenario,
} from "./fixtures.js";
import "./workbench.css";
export default { title: "Conflict" } satisfies StoryDefault;
export const FirstVisit = () => <ConflictStudy bom={false} />;
export const BomLineEndings = () => <ConflictStudy bom />;
export const SavedCopy = () => (
  <ConflictStudy bom={false} scenario="saved-copy" />
);

function ConflictStudy({
  bom,
  scenario = "workspace",
}: {
  bom: boolean;
  scenario?: InkcapScenario;
}) {
  const [fixture] = useState(() => {
    const value = createInkcapFixture(scenario);
    if (bom)
      value.files.set(
        `${projectPath}/src/garden.ts`,
        '\uFEFF// Original heading\r\nexport const shared = "unchanged";\r\nexport function readShared() {\r\n  return shared;\r\n}\r\n',
      );
    return value;
  });
  const [client] = useState(createQueryClient);
  useEffect(
    () => () => {
      client.clear();
    },
    [client],
  );
  const [stored, setStored] = useState("");
  const path = `${projectPath}/src/garden.ts`;
  return (
    <div className="inkcap-study">
      <div className="inkcap-study-note">
        <span>Local Computer fixture · no preopened files</span>
        <button
          type="button"
          onClick={() => {
            fixture.files.set(
              path,
              bom
                ? '\uFEFF// Computer heading\r\nexport const shared = "unchanged";\r\nexport function readShared() {\r\n  return shared;\r\n}\r\n'
                : "// External writer revision\n",
            );
          }}
        >
          External edit
        </button>
        <button
          type="button"
          onClick={() => {
            setStored(fixture.files.get(path) ?? "missing");
          }}
        >
          Inspect stored file
        </button>
        <output aria-label="Stored fixture file">{stored}</output>
      </div>
      <div className="inkcap-study-surface">
        <QueryClientProvider client={client}>
          <InkcapApp
            connection={fixture.connection}
            context={{
              computerId: fixture.computerId,
              computerName: "Workbench",
              projectPath,
            }}
          />
        </QueryClientProvider>
      </div>
    </div>
  );
}
