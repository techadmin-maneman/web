// What follows a visit on WhatsApp, as each goes: the way to the technician's recommendation after a consultation, the
// care guide after a fit or a replacement, or our first service of a hair patch we did not supply, and the two
// check-ins after a fit. When each is due is the flows' (src/domain/flows/after-visit.ts, own-patch.ts); it goes only
// with the client's consent to WhatsApp about visits. A reply to a check-in reaches Customer Care's inbox as any does.

import { indiaDate } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import type { MessageKind } from "../../config/message-kinds.ts";
import type { UntrueNow } from "../../policy/time-words.ts";
import { underVisitsConsent, type Composed } from "../messages/visit-message-text.ts";

export type FollowUpKind = Extract<
  MessageKind,
  "consultation_follow_up" | "fit_aftercare" | "first_check_in" | "second_check_in" | "own_patch_care"
>;

/** The guide a client is sent after a fit, on our site. */
const CARE_GUIDE = "/guides/looking-after-a-hair-patch";

/** What a queued follow-up says, as things stand when it goes, and only with the client's consent to visit messages. */
export async function composeFollowUp(
  db: D1Database,
  message: {
    readonly kind: FollowUpKind;
    readonly visitId: string;
    readonly personId: string;
    readonly origin: string;
  },
  now: Date,
): Promise<Composed & { readonly untrue?: UntrueNow }> {
  const person = await db
    .prepare("SELECT name FROM people WHERE id = ?1 AND erased_at IS NULL")
    .bind(message.personId)
    .first<{ name: string }>();
  if (person === null) return { skip: "the client is erased" };
  const composed = composedOf(message, firstNameOf(person.name));
  const says = "skip" in composed ? composed : await underVisitsConsent(db, message.personId, composed);
  const holds = message.kind !== "own_patch_care" || "skip" in says || (await wasToday(db, message.visitId, now));
  if (holds) return says;
  return { ...says, untrue: { today: "the visit was on an earlier day" } };
}

/** Whether a visit is of today, in India: the care guide's thanks may be for having us today. */
async function wasToday(db: D1Database, visitId: string, now: Date): Promise<boolean> {
  const start = await db
    .prepare("SELECT window_start FROM appointments WHERE id = ?1")
    .bind(visitId)
    .first<string | null>("window_start");
  return start !== null && indiaDate(new Date(start)) === indiaDate(now);
}

function composedOf(message: { readonly kind: FollowUpKind; readonly origin: string }, name: string): Composed {
  switch (message.kind) {
    // The recommendation itself is in the app, on Home: no queue reads the hair profile.
    case "consultation_follow_up":
      return { template: "consultation_follow_up_v3", params: [name], hindi: {} };
    case "fit_aftercare":
      return { template: "fit_aftercare_v4", params: [name, `${message.origin}${CARE_GUIDE}`], hindi: {} };
    case "own_patch_care":
      return { template: "own_patch_care_v1", params: [name, `${message.origin}${CARE_GUIDE}`], hindi: {} };
    case "first_check_in":
      return { template: "first_check_in_v1", params: [name], hindi: {} };
    case "second_check_in":
      return { template: "second_check_in_v3", params: [name], hindi: {} };
  }
}
