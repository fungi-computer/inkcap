import type { JSX } from "react";
import { Skeleton } from "@fungi.computer/caps/components/skeleton";

/** The editor's reserved first-load surface, before its content can mount. */
export function EditorLoading(): JSX.Element {
  return (
    <div
      role="status"
      aria-label="Opening editor"
      aria-busy="true"
      className="inkcap-editor-loading"
    >
      <span className="sr-only">Opening editor</span>
      <div className="inkcap-editor-loading-lines">
        <Skeleton className="block h-4 w-full motion-reduce:animate-none" />
        <Skeleton className="block h-4 w-3/4 motion-reduce:animate-none" />
        <Skeleton className="block h-4 w-1/2 motion-reduce:animate-none" />
      </div>
    </div>
  );
}
