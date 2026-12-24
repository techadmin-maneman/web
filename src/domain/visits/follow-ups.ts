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
    readonly personId: string;
    readonly origin: string;
  },
): Promise<Composed> {
  const person = await db
    .prepare("SELECT name FROM people WHERE id = ?1 AND erased_at IS NULL")
    .bind(message.personId)
    .first<{ name: string }>();
  if (person === null) return { skip: "the client is erased" };
  const composed = composedOf(message, firstNameOf(person.name));
  return "skip" in composed ? composed : underVisitsConsent(db, message.personId, composed);
}

/** The messages that follow a visit, which "today" and "just finished" are true of on the visit's own day alone. */
const AFTER_VISIT: ReadonlySet<MessageKind> = new Set<MessageKind>([
  "consultation_follow_up",
  "fit_aftercare",
  "first_check_in",
  "second_check_in",
  "own_patch_care",
  "fit_nudge",
  "fit_last_nudge",
  "review_request",
  "referral_nudge",
]);

/** What a message says, held to its visit's day where it follows one and its words name it; any other as it is. */
export async function heldToVisitDay<Says extends object>(
  db: D1Database,
  message: { readonly kind: MessageKind; readonly subject_id: string },
  says: Says,
  now: Date,
): Promise<Says & { readonly untrue?: UntrueNow }> {
  if ("skip" in says || !AFTER_VISIT.has(message.kind)) return says;
  const start = await db
    .prepare("SELECT window_start FROM appointments WHERE id = ?1")
    .bind(message.subject_id)
    .first<string | null>("window_start");
  if (start !== null && indiaDate(new Date(start)) === indiaDate(now)) return says;
  return { ...says, untrue: { today: "the visit was on an earlier day" } };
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
