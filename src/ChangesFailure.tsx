import { Button } from "@fungi.computer/caps/components/button";
import { Status } from "@fungi.computer/caps/components/status";

/**
 * The Changes read failed. One 32px row on one line: a short plain cause, with
 * the full cause as its tooltip and accessible name, and Retry only when
 * asking again can help.
 */
export function ChangesFailure({
  short,
  full,
  onRetry,
}: {
  short: string;
  full: string;
  onRetry?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <div
      className="inkcap-changes-access"
      role="status"
      aria-label={full}
      title={full}
    >
      <Status glyph="dot" tone="error" />
      <span className="inkcap-changes-access-copy">Changes: {short}</span>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}
