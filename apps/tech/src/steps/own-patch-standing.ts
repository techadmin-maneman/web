// Where a visit of a patch we did not supply stands with its client (docs/decisions/0406-service-your-own-patch.md), as
// ./OwnPatchAsk.tsx and ./Checklist.tsx read it.

import type { Job } from "../api.ts";
import { done, sentBackFor, stepsOf } from "../lib/progress.ts";
import type { Queued } from "../store/outbox.ts";
import { closesUnserviced } from "../store/replay.ts";

/** Their acceptance on the card; null for any other visit, and on a card the phone kept before it was on one. */
export const ownPatchOf = (job: Job): Job["own_patch"] => job.own_patch ?? null;

/** What the client pays for the service their demo was changed into, in paise; null for any other visit. */
export const changedAt = (job: Job): number | null => ownPatchOf(job)?.price ?? null;

/** Whether the visit waits for the client to accept the line before its tasks. */
export function waitsToAccept(job: Job): boolean {
  const ownPatch = ownPatchOf(job);
  return ownPatch !== null && ownPatch.accepted_at === null;
}

/** The close as "Can't be serviced" the API refused, to be sent again or gone on without; null where none stands. */
export const refusedClose = (job: Job, queued: readonly Queued[]): Queued | null =>
  queued.find((event) => event.job_id === job.id && event.state === "refused" && closesUnserviced(event)) ?? null;

/**
 * Whether the visit may still close as "Can't be serviced": neither its tasks nor a step after them has been done. The
 * close itself is left out, so the sheet it is sent from stands until the next screen.
 */
export function mayCloseUnserviced(job: Job, queued: readonly Queued[]): boolean {
  if (ownPatchOf(job) === null || sentBackFor(job, queued, "checklist") !== null) return false;
  const steps = stepsOf(job).filter((step) => step !== "outcome");
  const sent = done(job, queued);
  return steps.slice(steps.indexOf("checklist")).every((step) => !sent.has(step));
}
