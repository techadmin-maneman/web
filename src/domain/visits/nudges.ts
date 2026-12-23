// The nudges on WhatsApp (docs/decisions/0359-reminder-and-nudges.md): to book the first fit two days and a week after a
// consultation the client is going ahead from, while no fit is booked and no hair system is on order for them; for a
// Google review a week after a first fit, every client once; and to invite a friend after the second service visit.
// When each is due is the flows' (src/domain/flows/after-visit.ts). They ask more of the client than a visit's messages
// do, so they go only with the consent the launch alert asks for, and carry the link that withdraws it.

import type { MessageKind } from "../../config/message-kinds.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { GOOGLE_REVIEW_LINK } from "../../config/reviews.ts";
import { statusNotIn, VISIT_CALLED_OFF } from "../../config/statuses.ts";
import { firstNameOf } from "../../lib/names.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { consentGiven } from "../privacy/consents.ts";

export type NudgeKind = Extract<MessageKind, "fit_nudge" | "fit_last_nudge" | "review_request" | "referral_nudge">;

const TEMPLATE_OF: Readonly<Record<NudgeKind, TemplateName>> = {
  fit_nudge: "fit_nudge_v1",
  fit_last_nudge: "fit_last_nudge_v1",
  review_request: "review_request_v1",
  referral_nudge: "referral_nudge_v1",
};

/**
 * A hair system on order for the client (`person` the SQL naming them): a first fit made to order ops have still to
 * settle, or a custom order neither cancelled nor refunded.
 */
export const onOrderSql = (person: string) =>
  `(EXISTS (SELECT 1 FROM made_to_order_asks o WHERE o.person_id = ${person} AND o.kind = 'first_fit'
     AND o.settled_at IS NULL)
   OR EXISTS (SELECT 1 FROM custom_orders o WHERE o.person_id = ${person} AND o.state <> 'cancelled'
     AND o.refunded_at IS NULL))`;

/** Why a nudge is not sent: the client never gave the launch alert's consent, or has withdrawn it. */
const NO_LAUNCHES_CONSENT = "no consent to WhatsApp launches";

/**
 * What a queued nudge says, and only with the launch alert's consent; a nudge to book the fit is let
 * go once one is booked or a hair system is on order, and a review's once its link is gone.
 */
export async function composeNudge(
  db: D1Database,
  message: { readonly kind: NudgeKind; readonly visitId: string; readonly personId: string },
  reviewLink: string | null = GOOGLE_REVIEW_LINK,
): Promise<Composed> {
  const person = await db
    .prepare("SELECT name FROM people WHERE id = ?1 AND erased_at IS NULL")
    .bind(message.personId)
    .first<{ name: string }>();
  if (person === null) return { skip: "the client is erased" };
  const name = firstNameOf(person.name);
  if (message.kind === "fit_nudge" || message.kind === "fit_last_nudge") {
    const booked = await db
      .prepare(
        `SELECT 1 FROM appointments f WHERE f.person_id = ?1 AND f.type = 'first_fit' AND f.deleted_at IS NULL
           AND ${statusNotIn("f.status", VISIT_CALLED_OFF)}`,
      )
      .bind(message.personId)
      .first();
    if (booked !== null) return { skip: "a fit is booked" };
    const ordered = await db
      .prepare(`SELECT ${onOrderSql("?1")} AS ordered`)
      .bind(message.personId)
      .first<number>("ordered");
    if (ordered === 1) return { skip: "a hair patch is on order" };
  }
  if (message.kind === "review_request" && reviewLink === null) return { skip: "no review link is set" };
  if (!(await consentGiven(db, message.personId, "whatsapp_launches"))) return { skip: NO_LAUNCHES_CONSENT };
  const params = message.kind === "review_request" && reviewLink !== null ? [name, reviewLink] : [name];
  return { template: TEMPLATE_OF[message.kind], params, hindi: {} };
}
