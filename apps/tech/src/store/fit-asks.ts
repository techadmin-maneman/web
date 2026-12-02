// A one visit's ask for the client to approve and pay for a hair system, held on the phone to send
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): one for another hair system takes the place of the one
// held, so the client is asked for the one chosen last. One already on its way lands first, and the new one follows it.

import { firstIn, remove, STEP_INDEX } from "./db.ts";

/** Lets go of the ask the phone holds for the job, where it is for another hair system than `body`'s. */
export async function dropOtherAsk(jobId: string, body: unknown): Promise<void> {
  const held = await firstIn("outbox", STEP_INDEX, [jobId, "fit_approval", "waiting"]);
  if (held !== null && JSON.stringify(held.body) !== JSON.stringify(body)) await remove("outbox", held.seq);
}
