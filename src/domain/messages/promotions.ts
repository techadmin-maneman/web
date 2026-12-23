// The flows' promotional messages: those WhatsApp files as marketing, sent under the launch alert's consent
// (src/config/message-templates.ts, `STOP_LINKS`). A cohort's message is Growth's own, and no flow's.

import type { MessageKind } from "../../config/message-kinds.ts";
import { PROMOTIONS_APART_MS } from "../../policy/promotions.ts";

/** The ones a flow's step sends. */
export const PROMOTIONAL_STEPS: ReadonlySet<MessageKind> = new Set<MessageKind>([
  "fit_nudge",
  "fit_last_nudge",
  "review_request",
  "referral_nudge",
  "own_patch_nudge",
]);
/** With the one that goes at once, whatever went before it. */
const PROMOTIONAL = [...PROMOTIONAL_STEPS, "own_patch_welcome"].map((kind) => `'${kind}'`).join(", ");

/** Since when a promotional message counts towards the day's. */
export const promotionsSince = (now: Date): string => new Date(now.getTime() - PROMOTIONS_APART_MS).toISOString();

/** How many of them went to `person`, or are about to, after `since`, each a piece of the SQL around it. */
export const promotionsSql = (person: string, since: string): string =>
  `(SELECT COUNT(*) FROM outbound_messages promo INDEXED BY outbound_messages_by_person WHERE promo.person_id = ${person}
     AND promo.kind IN (${PROMOTIONAL}) AND promo.created_at > ${since} AND promo.state NOT IN ('skipped', 'failed'))`;
