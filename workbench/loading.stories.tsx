import "@fungi.computer/caps/styles.css";
import "@fungi.computer/caps/fonts.css";
import { useEffect, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import { copyRebuilding } from "@fungi.computer/agar/roles/files";
import type { StoryDefault } from "@ladle/react";
import { InkcapRepositoryApp } from "../src/InkcapRepositoryApp.js";
import { repositoryKeys } from "../src/repository-queries.js";
import { createRepositoryFixture } from "./repository-fixture.js";
import "./workbench.css";

export default { title: "Inkcap loading" } satisfies StoryDefault;

/** A rebuild response from Bonsai, with the existing transport held by its host. */
export function RepositoryRefresh() {
  const [client] = useState(createQueryClient);
  const [fixture] = useState(createRepositoryFixture);
  useEffect(
    () => () => {
      client.clear();
    },
    [client],
  );
  const [host] = useState(() => {
    let rebuilding = false;
    let release: () => void = () => undefined;
    let pending = Promise.resolve();
    return {
      async request(
        method: string,
        input: Parameters<typeof fixture.request>[1],
      ) {
        if (method === "rebuildCopies") {
          await pending;
          rebuilding = false;
          return { done: true, cursor: null };
        }
        if (rebuilding) return copyRebuilding;
        return fixture.request(method, input);
      },
      refresh() {
        pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        rebuilding = true;
        void client.invalidateQueries({
          queryKey: repositoryKeys.all(
            fixture.connection.app.identity.surfaceId,
            "field-notes",
          ),
        });
      },
      finish() {
        release();
      },
    };
  });
  return (
    <QueryClientProvider client={client}>
      <div className="inkcap-study">
        <div className="inkcap-study-note">
          <button
            onClick={() => {
              host.refresh();
            }}
          >
            Refresh through rebuilding
          </button>
          <button
            onClick={() => {
              host.finish();
            }}
          >
            Finish rebuilding
          </button>
        </div>
        <div className="inkcap-study-surface">
          <InkcapRepositoryApp
            connection={fixture.connection}
            repository="field-notes"
            initialBranch="main"
            initialPath="src/garden.ts"
            openRequestId="loading-audit"
            transport={(method, input) => host.request(method, input)}
          />
        </div>
      </div>
    </QueryClientProvider>
  );
}
