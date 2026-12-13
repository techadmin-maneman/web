// Where a visit of a patch we did not supply stands with its client (docs/decisions/0406-service-your-own-patch.md), as
// ./OwnPatchAsk.tsx and ./Checklist.tsx read it.

import type { Job } from "../api.ts";

/** Their acceptance on the card; null for any other visit, and on a card the phone kept before it was on one. */
export const ownPatchOf = (job: Job): Job["own_patch"] => job.own_patch ?? null;

/** Whether the visit waits for the client to accept the line before its tasks. */
export function waitsToAccept(job: Job): boolean {
  const ownPatch = ownPatchOf(job);
  return ownPatch !== null && ownPatch.accepted_at === null;
}
