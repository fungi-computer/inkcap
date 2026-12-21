import "@fungi.computer/caps/styles.css";
import "@fungi.computer/caps/fonts.css";
import { useEffect, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import type { StoryDefault } from "@ladle/react";
import { InkcapEntry } from "../src/InkcapEntry.js";
import { createRepositoryFixture } from "./repository-fixture.js";
import "./workbench.css";

export default { title: "Inkcap opening" } satisfies StoryDefault;
export function Repository() {
  const [client] = useState(createQueryClient);
  const [fixture] = useState(createRepositoryFixture);
  useEffect(
    () => () => {
      client.clear();
    },
    [client],
  );
  return (
    <QueryClientProvider client={client}>
      <div className="inkcap-study">
        <div className="inkcap-study-note">Inkcap · repository opening</div>
        <div className="inkcap-study-surface">
          <InkcapEntry
            app={fixture.connection.app}
            computerName={null}
            projectPath="/"
          />
        </div>
      </div>
    </QueryClientProvider>
  );
}
