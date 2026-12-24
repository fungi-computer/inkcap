import { describeComputerRefusal } from "@fungi.computer/agar/computer";
import * as z from "zod";
import type { AppRoot } from "@fungi.computer/agar";
import { appMethods } from "@fungi.computer/agar/backend";
import { AppError } from "@fungi.computer/agar/errors";
import { capabilityQuery, queryKeys } from "@fungi.computer/agar/query";
import { gitChangesOutputSchema } from "@fungi.computer/computer-contract";

const changesReplySchema = z.union([
  gitChangesOutputSchema,
  z.looseObject({ error: z.string() }),
]);

/** The short cause a one-line row shows (it must fit the 160px sidebar beside Retry) for each refusal the Computer states. */
const shortCauses = new Map([
  ["unavailable", "Computer offline"],
  ["binding_unavailable", "Not supported here"],
  ["backend_unavailable", "Computer offline"],
  ["timeout", "Git timed out"],
  ["capacity", "Computer is full"],
  ["unfunded", "Out of Computer credit"],
  ["admission_unavailable", "Access check failed"],
]);

function shortCause(error: string): string {
  return shortCauses.get(error) ?? "Git couldn't read changes";
}

/** A refused read: the full stated cause for the tooltip, a short one for the row. */
export class ChangesRefused extends AppError {
  readonly short: string;
  constructor(
    message: string,
    options: ConstructorParameters<typeof AppError>[1],
    short: string,
  ) {
    super(message, options);
    this.short = short;
  }
}

/** Everything changed in the repository holding `root`, read through Inkcap's own backend method. */
export function changesQuery(app: AppRoot | null, root: string) {
  return capabilityQuery(
    app,
    appMethods,
    queryKeys.of(app, "changes", app?.capabilities.version ?? 0, root),
    async (handle, signal) => {
      const reply = changesReplySchema.parse(
        await handle.call("gitChanges", JSON.stringify({ path: root })),
      );
      signal.throwIfAborted();
      if ("error" in reply) {
        const refusal = describeComputerRefusal(reply);
        // Git ran out of time, not a command the reader could start elsewhere.
        const message =
          reply.error === "timeout"
            ? "Git didn't finish in time."
            : refusal.message;
        // A Computer that is not up cannot answer, and asking again does not
        // start it: the row says so and offers no retry.
        const waking =
          reply.error === "unavailable" ||
          reply.error === "backend_unavailable";
        const down = waking;
        const wakingCause = new AppError(message, {
          code: "HOST_FAILURE",
          retryable: true,
        });
        throw new ChangesRefused(
          message,
          {
            // A Computer that is still waking answers on a second ask. The
            // query's own transient-read retry follows `cause`, so it asks
            // again a few times with backoff before this refusal shows; no
            // Retry is offered once it does. A stated cause (no credit, a
            // full host) carries none and shows at once.
            cause: waking ? wakingCause : undefined,
            code:
              reply.error === "binding_unavailable"
                ? "HOST_UNSUPPORTED"
                : refusal.reason === "not-granted"
                  ? "CAPABILITY_DENIED"
                  : "HOST_FAILURE",
            retryable:
              reply.error !== "binding_unavailable" &&
              refusal.reason !== "not-granted" &&
              !down,
            detail: message,
          },
          shortCause(reply.error),
        );
      }
      return reply;
    },
  );
}
