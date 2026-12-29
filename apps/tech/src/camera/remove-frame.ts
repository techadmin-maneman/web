// Takes a photograph off the phone, to be taken again, and says so with Undo (docs/decisions/0474-one-undo-at-a-time.md).
// The phone alone keeps it, so neither needs signal; the camera reads what the phone holds as it changes.

import { say } from "@maneman/ui/say";
import { capture as copy, job as jobCopy } from "../content.ts";
import { sameHands } from "../store/db.ts";
import { keptClosed, keptJob } from "../store/jobs.ts";
import { dropFrame, frames, keepFrame } from "../store/outbox.ts";
import { isSetFrame } from "../store/records.ts";

export async function removeFrame(id: string): Promise<void> {
  const theirs = sameHands();
  const has = async () => (await frames()).filter(isSetFrame).find((each) => each.id === id);
  const frame = await has();
  await dropFrame(id);
  if (frame === undefined) return;
  const jobId = frame.job_id;
  const undo = async () => {
    try {
      // The visit may have closed or left the phone, or the phone changed hands, while the message stood.
      if (!theirs() || (await keptJob(jobId)) === null || (await keptClosed(jobId)) !== null)
        return jobCopy.changed.title;
      if ((await has()) !== undefined) return copy.missed;
      await keepFrame({ ...frame, jobId });
      return null;
    } catch {
      return copy.missed;
    }
  };
  say({ words: copy.removed, here: true, undo });
}
