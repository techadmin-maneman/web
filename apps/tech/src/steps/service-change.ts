// The calls behind ./ServiceInstead.tsx: what a demo changed into a service would take and cost, and the change itself.
// What the phone still holds of the visit goes first: sent after the change, the demo's own steps would be refused.

import { api, unreachable, type ServiceInsteadOffer } from "../api.ts";
import { loadJob } from "../lib/useDay.ts";
import { events, replay } from "../store/outbox.ts";
import { forgetDraft } from "./drafts.ts";

/** Why a demo was not changed, or may not be: what to say of it (../content.ts). */
export type NotChanged = "offline" | "unknown" | "unsent" | "no_room" | "not_offered";

const unanswered = (answer: { readonly code: string }): NotChanged =>
  answer.code === "offline" ? "offline" : "unknown";

/** The offer, or why there is none. */
export async function offerOf(
  jobId: string,
): Promise<{ readonly offer: ServiceInsteadOffer | null; readonly problem: NotChanged | null }> {
  const answer = await api.serviceInstead(jobId);
  if (!answer.ok) return { offer: null, problem: unanswered(answer) };
  return { offer: answer.body.offer, problem: answer.body.refusal };
}

/** Sends what the phone holds of the visit; what stands in the way where some of it would not go. */
async function sendHeld(jobId: string): Promise<NotChanged | null> {
  const round = await replay();
  const left = (await events()).some((event) => event.job_id === jobId && event.state !== "refused");
  if (!left) return null;
  return round.stopped === "offline" ? "offline" : "unsent";
}

/** Changes the demo under way into the service, and reads its card; null once changed, else why it was not. */
export async function changeNow(jobId: string): Promise<NotChanged | null> {
  const held = await sendHeld(jobId);
  if (held !== null) return held;
  const answer = await api.changeToService(jobId);
  if (!answer.ok) {
    if (unreachable(answer)) return unanswered(answer);
    return answer.code === "taken" ? "no_room" : "not_offered";
  }
  // How far through the demo's tasks the phone was says nothing of the service's.
  await forgetDraft("checklist_draft", jobId).catch(() => undefined);
  // A read of the card out as it changed may answer from before it, and the next read while it is out takes its answer:
  // this waits for that one, so the screen's own, asked after it, is of the service.
  await loadJob(jobId);
  return null;
}
