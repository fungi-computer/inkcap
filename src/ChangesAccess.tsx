import { Button } from "@fungi.computer/caps/components/button";
import { Status } from "@fungi.computer/caps/components/status";

/**
 * Git changes are refused because Inkcap may not run commands here: the
 * Computer reads them with one fixed git command. One row names that
 * permission and approves it in place.
 */
export function ChangesAccess({
  pending,
  onApprove,
}: {
  pending: boolean;
  onApprove: () => void;
}): React.JSX.Element {
  return (
    <div className="inkcap-changes-access" role="status">
      <Status glyph="dot" tone="warning" />
      <span
        className="inkcap-changes-access-copy"
        title="Inkcap reads Git changes by running git on this Computer, so it needs permission to run commands."
      >
        Git needs Run commands
      </span>
      <Button size="sm" variant="outline" loading={pending} onClick={onApprove}>
        Approve
      </Button>
    </div>
  );
}
