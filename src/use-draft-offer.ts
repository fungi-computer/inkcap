import type { AppRoot } from "@fungi.computer/agar";
import { appStorage } from "@fungi.computer/agar/storage";
import type { NoticeInput } from "@fungi.computer/agar/notices";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DraftBackup, type StoredDraft } from "./draft-backup.js";

const subscribeNone = () => () => undefined;

/**
 * This window's draft backup, and the draft from before to offer now: one of
 * `source`'s or an untitled one. "Later" hides a draft until its file opens.
 */
export function useDraftOffer(
  app: AppRoot | undefined,
  source: string | null,
  notify: (notice: NoticeInput) => void,
) {
  const appRef = useRef(app);
  appRef.current = app;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const [backup] = useState(
    () =>
      new DraftBackup(
        () => {
          const capabilities = appRef.current?.capabilities;
          return capabilities?.has(appStorage)
            ? capabilities.require(appStorage)
            : null;
        },
        (notice) => {
          notifyRef.current(notice);
        },
      ),
  );
  const subscribe = useCallback(
    (listener: () => void) =>
      app?.capabilities.subscribe(listener) ?? subscribeNone(),
    [app],
  );
  const granted = useSyncExternalStore(
    subscribe,
    () => app?.capabilities.has(appStorage) ?? false,
  );
  const [drafts, setDrafts] = useState<readonly StoredDraft[]>([]);
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!granted) return;
    let live = true;
    void backup.load().then((loaded) => {
      if (live) setDrafts(loaded);
    });
    return () => {
      live = false;
    };
  }, [backup, granted]);
  // Leaving this editor in the same page: write what is still waiting.
  useEffect(() => () => void backup.flush(), [backup]);
  const offered =
    drafts.find(
      (draft) =>
        (draft.source === "draft" || draft.source === source) &&
        !later.has(draft.id),
    ) ?? null;
  const settle = useCallback((draft: StoredDraft) => {
    setDrafts((items) => items.filter((item) => item.id !== draft.id));
  }, []);
  const postpone = useCallback((draft: StoredDraft) => {
    setLater((ids) => new Set(ids).add(draft.id));
  }, []);
  /** A file was opened: ask again about the draft left for it. */
  const askAgain = useCallback((fileSource: string, path: string) => {
    const id = JSON.stringify([fileSource, path]);
    setLater((ids) => {
      if (!ids.has(id)) return ids;
      const next = new Set(ids);
      next.delete(id);
      return next;
    });
  }, []);
  return { backup, offered, settle, postpone, askAgain };
}
