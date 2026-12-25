import {
  WindowFrame,
  WindowHeader,
} from "@fungi.computer/caps/components/window";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@fungi.computer/agar/query";
import type { StoryDefault } from "@ladle/react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type {
  AppBackHandler,
  AppForwardHandler,
  AppStatusItem as AppStatusItemData,
} from "@fungi.computer/agar";
import type { TextReveal } from "../src/FileTab.js";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@fungi.computer/caps/components/tabs";
import { InkcapApp } from "../src/InkcapApp.js";
import { projectPathFor } from "../src/computer-home.js";
import {
  createInkcapFixture,
  projectPath,
  type InkcapScenario,
} from "./fixtures.js";
import {
  AppStatusBar,
  AppStatusControl,
  AppStatusItem,
} from "@fungi.computer/caps/blocks/app-status-bar";
import { Toaster, toast } from "@fungi.computer/caps/components/toaster";
import "./workbench.css";

// Lazy as in InkcapView: importing the editor here would load it with every
// story, and the proofs could no longer see the App's own loading state.
const FileTab = lazy(async () => {
  const module = await import("../src/FileTab.js");
  return { default: module.FileTab };
});

export default { title: "Inkcap" } satisfies StoryDefault;

/** One status item, drawn as Tourtois and Oyster draw it; the workbench ignores clicks. */
const drawStatus = (item: AppStatusItemData) => (
  <AppStatusControl
    key={item.id}
    item={item}
    container={document.body}
    onUse={() => undefined}
  />
);

const defaultOpened = ["README.md", "src/garden.ts"];

function Workbench({
  scenario = "workspace",
  narrow = false,
  connected = true,
  opened = defaultOpened,
}: {
  scenario?: InkcapScenario;
  narrow?: boolean;
  connected?: boolean;
  /** Project files open as tabs, in order. */
  opened?: readonly string[];
}) {
  const [queryClient] = useState(createQueryClient);
  useEffect(
    () => () => {
      queryClient.clear();
    },
    [queryClient],
  );
  const phone = globalThis.matchMedia("(max-width: 640px)").matches;
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const back = useRef<AppBackHandler>();
  const forward = useRef<AppForwardHandler>();
  const [statusItems, setStatusItems] = useState<readonly AppStatusItemData[]>(
    [],
  );
  const [fixture] = useState(() =>
    createInkcapFixture(
      scenario,
      undefined,
      undefined,
      {
        publish: (state) => {
          setCanGoBack(state.canGoBack);
          setCanGoForward(state.canGoForward);
          return Promise.resolve();
        },
        onActivate: () => () => undefined,
        onForward: (handler) => {
          forward.current = handler;
          return () => {
            if (forward.current === handler) forward.current = undefined;
          };
        },
        onBack: (handler) => {
          back.current = handler;
          return () => {
            if (back.current === handler) back.current = undefined;
          };
        },
      },
      {
        reportStatus: (items) => {
          setStatusItems(items);
          return Promise.resolve();
        },
        onStatusAction: () => () => undefined,
      },
    ),
  );
  const [notice, setNotice] = useState("");
  const [fileMenu, setFileMenu] = useState(() => fixture.fileMenu());
  useEffect(
    () =>
      fixture.onFileMenuChange(() => {
        setFileMenu(fixture.fileMenu());
      }),
    [fixture],
  );
  useEffect(() => fixture.installKeys(document.body), [fixture]);
  // Proofs run palette-only commands the way the host palette would.
  useEffect(() => {
    Object.assign(globalThis, {
      inkcapWorkbench: {
        run: (id: string) => fixture.runCommand(id),
        downloads: () => fixture.downloads(),
        listingRequests: () => fixture.listingRequests(),
        finishListings: () => {
          fixture.finishListings();
        },
        denyWrite: (path: string) => {
          fixture.denyWrite(path);
        },
        allowWrites: () => {
          fixture.allowWrites();
        },
        reads: () => fixture.reads(),
      },
    });
  }, [fixture]);
  useEffect(() => {
    const lifecycle = { active: true };
    void (async () => {
      if (
        !connected ||
        scenario === "empty" ||
        scenario === "paged-files" ||
        scenario === "first-run" ||
        scenario === "unavailable" ||
        scenario === "no-computer-selected" ||
        scenario === "tree-loading" ||
        scenario === "tree-error"
      )
        return;
      for (const path of opened)
        if (lifecycle.active) await fixture.open(`${projectPath}/${path}`);
    })().catch((cause: unknown) => {
      if (lifecycle.active) setNotice(String(cause));
    });
    return () => {
      lifecycle.active = false;
    };
  }, [fixture, scenario, connected, opened]);
  return (
    <div className="inkcap-study" data-narrow={narrow}>
      <div className="inkcap-study-note">
        <span>Inkcap · real editor · in-memory Computer</span>
        <div role="group" aria-label="Host File menu">
          {fileMenu.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={!item.enabled}
              onClick={() => {
                void fixture.runMenuItem(item.id);
              }}
            >
              {item.title}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={!canGoBack}
          onClick={() => {
            void back.current?.();
          }}
        >
          Host Back
        </button>
        <button
          type="button"
          disabled={!canGoForward}
          onClick={() => {
            void forward.current?.();
          }}
        >
          Host Forward
        </button>
        <button
          type="button"
          onClick={() => {
            void Promise.resolve(fixture.requestClose()).then((accepted) => {
              setNotice(
                accepted ? "Window close accepted" : "Window remains open",
              );
            });
          }}
        >
          Test window close
        </button>
        {scenario === "failed-save" || scenario === "offline-machine" ? (
          <button
            type="button"
            onClick={() => {
              fixture.allowWrites();
              setNotice("Writes allowed. Retry Save.");
            }}
          >
            Allow writes
          </button>
        ) : null}
        {scenario === "saving" ? (
          <button
            type="button"
            onClick={() => {
              fixture.finishSave();
              setNotice("Save finished.");
            }}
          >
            Finish save
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            toast("Saved garden.ts", { duration: Infinity });
          }}
        >
          Show notice
        </button>
        <output>{notice}</output>
      </div>
      {scenario === "dirty" ? (
        <p className="inkcap-study-instruction">
          Edit a line, switch tabs, then try closing the document. The real
          editor owns the dirty state and save/discard prompt.
        </p>
      ) : null}
      {scenario === "failed-save" ? (
        <p className="inkcap-study-instruction">
          Edit a line and save. This Computer rejects writes until you choose
          Allow writes; your text stays in the editor.
        </p>
      ) : null}
      {scenario === "saving" ? (
        <p className="inkcap-study-instruction">
          Edit and save, then keep typing while the write is in flight. Newer
          changes must stay unsaved.
        </p>
      ) : null}
      <Toaster />
      <div className="inkcap-study-surface">
        <QueryClientProvider client={queryClient}>
          <InkcapApp
            connection={connected ? fixture.connection : null}
            context={{
              computerId: fixture.computerId,
              computerName: "Workbench",
              projectPath:
                scenario === "first-run" ? projectPathFor(null) : projectPath,
            }}
          />
        </QueryClientProvider>
      </div>
      {/* The bar the shell draws, fed by the real status items. */}
      <AppStatusBar
        aria-label="Window status"
        attachment={<AppStatusItem>Workbench</AppStatusItem>}
        end={statusItems.filter((item) => item.end).map(drawStatus)}
      >
        {statusItems
          // The shell drops low items on a phone.
          .filter((item) => !item.end && !(phone && item.priority === "low"))
          .map(drawStatus)}
      </AppStatusBar>
    </div>
  );
}

export const Workspace = () => <Workbench />;
export const ManyFiles = () => <Workbench scenario="many-files" />;
export const Images = () => <Workbench scenario="images" />;
export const Videos = () => <Workbench scenario="videos" />;
export const DirtyDocument = () => <Workbench scenario="dirty" />;
export const Empty = () => <Workbench scenario="empty" />;
export const FirstRun = () => <Workbench scenario="first-run" />;
export const Saving = () => <Workbench scenario="saving" />;
export const FailedSave = () => <Workbench scenario="failed-save" />;
export const OfflineMachine = () => <Workbench scenario="offline-machine" />;
export const UnavailableComputer = () => <Workbench scenario="unavailable" />;
export const NoComputerSelected = () => (
  <Workbench scenario="no-computer-selected" />
);
export const Narrow = () => <Workbench narrow />;
export const Changes = () => <Workbench scenario="changes" />;
export const ChangesNarrow = () => <Workbench scenario="changes" narrow />;
const crowded = ["README.md", "src/garden.ts", "src/notes.md", "package.json"];
/** Four open files: open a diff beside them to crowd the tab strip. */
export const ChangesCrowded = () => (
  <Workbench scenario="changes" opened={crowded} />
);
export const ChangesEmpty = () => <Workbench scenario="changes-empty" />;
export const ChangesUnavailable = () => <Workbench scenario="changes-error" />;
export const ChangesTimedOut = () => <Workbench scenario="changes-timeout" />;
export const ChangesFailed = () => <Workbench scenario="changes-failed" />;
export const ChangesNeedPermission = () => (
  <Workbench scenario="changes-denied" />
);
export const ChangesNeedPermissionNarrow = () => (
  <Workbench scenario="changes-denied" narrow />
);

export const PagedFiles = () => <Workbench scenario="paged-files" />;
export const FilesLoading = () => <Workbench scenario="tree-loading" />;
export const FilesUnavailable = () => <Workbench scenario="tree-error" />;
export const FileReadFailed = () => <Workbench scenario="read-error" />;
export const ReadOnlyFiles = () => <Workbench scenario="readonly" />;
export const Disconnected = () => <Workbench connected={false} />;

export const ActivityRecordingFailure = () => (
  <Workbench scenario="activity-error" />
);

/** Native shell chrome around the same editor/status fixture, without harness controls. */
export const WindowChrome = ({
  scenario = "workspace",
}: { scenario?: InkcapScenario } = {}) => (
  <div className="inkcap-window-fixture">
    <WindowFrame active>
      <WindowHeader title="Inkcap" density="compact" />
      <Workbench scenario={scenario} />
    </WindowFrame>
  </div>
);

/** The actual reveal receiver beside another window's keyboard target. */
export const BackgroundReveal = () => {
  const [client] = useState(createQueryClient);
  const [opened, setOpened] = useState(false);
  const [tab, setTab] = useState("1");
  const [hidden, setHidden] = useState(false);
  const [reveal, setReveal] = useState<TextReveal>();
  const [failure, setFailure] = useState("");
  const contents = Array.from(
    { length: 240 },
    (_, index) => `const note${String(index + 1)} = ${String(index + 1)};`,
  ).join("\n");
  const show = (line: number) => {
    setOpened(true);
    setReveal((last) => ({
      line: line - 1,
      character: 6,
      sequence: (last?.sequence ?? 0) + 1,
    }));
  };
  return (
    <QueryClientProvider client={client}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 16,
          height: 500,
        }}
      >
        <WindowFrame active aria-label="Other window">
          <WindowHeader title="Other window" density="compact" />
          <label>
            Other window composer
            <input aria-label="Other window composer" />
          </label>
          {/* Host/Agent deliveries do not move the person's keyboard focus. */}
          <div
            onMouseDown={(event) => {
              event.preventDefault();
            }}
          >
            <button
              onClick={() => {
                show(160);
              }}
            >
              Open at line 160
            </button>
            <button
              onClick={() => {
                show(190);
              }}
            >
              Reveal line 190
            </button>
            <button
              onClick={() => {
                setTab("1");
              }}
            >
              Show file tab
            </button>
            <button
              onClick={() => {
                setHidden((last) => !last);
              }}
            >
              Toggle Inkcap visibility
            </button>
          </div>
          {failure ? <p role="alert">{failure}</p> : null}
        </WindowFrame>
        <WindowFrame aria-label="Inkcap reveal" hidden={hidden}>
          <WindowHeader title="Inkcap" density="compact" />
          <Tabs
            value={tab}
            onValueChange={setTab}
            style={{ height: 400, overflow: "auto" }}
          >
            <TabsList>
              <TabsTrigger value="1">long.ts</TabsTrigger>
              <TabsTrigger value="2">Other file</TabsTrigger>
            </TabsList>
            {opened ? (
              <Suspense>
                <FileTab
                  path="/long.ts"
                  initial={contents}
                  active={tab === "1"}
                  tabKey={1}
                  menuSlot={null}
                  narrow={false}
                  savable={false}
                  local
                  reveal={reveal}
                  write={() => Promise.resolve()}
                  overwrite={() => Promise.resolve()}
                  readCurrent={() => Promise.resolve({ contents })}
                  onStatus={() => undefined}
                  onSaveBinding={() => undefined}
                  onFailure={(cause) => {
                    setFailure(JSON.stringify(cause));
                  }}
                />
              </Suspense>
            ) : null}
            <TabsContent value="2">Another file</TabsContent>
          </Tabs>
        </WindowFrame>
      </div>
    </QueryClientProvider>
  );
};

/** A visible App document can lack focus while its host's composer keeps it. */
export const BackgroundRevealFrame = () => (
  <div>
    <label>
      Other window composer
      <input aria-label="Other window composer" />
    </label>
    <iframe
      title="Background Inkcap"
      src="?story=inkcap--background-reveal&mode=preview&theme=light"
      style={{ width: "100%", height: 650, border: 0 }}
    />
  </div>
);
export function UnsavedDraft() {
  return <Workbench scenario="unsaved-draft" opened={[]} />;
}
