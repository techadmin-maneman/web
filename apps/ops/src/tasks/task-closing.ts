// Which tasks ops may close without doing their thing, and each group's words for it, apart from the drawer that asks
// why (./CloseTask.tsx), which is loaded only once opened.

import { isClosedByHand } from "@rules/policy/tasks.ts";
import type { ClosableGroup, Task, TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";

const copy = tasks.close;

/** The close button's words and the reason's label, each group's own. */
const CLOSE_WORDS: Readonly<Record<ClosableGroup, { readonly open: string; readonly label: string }>> = {
  partial_visit: copy,
  consumables_short: copy.consumablesShort,
  fit_unsigned: copy.fitUnsigned,
  erasure_follow_up: copy.erasureFollowUp,
  fit_guarantee_claim: copy.guaranteeClaim,
  low_rating: copy.lowRating,
  at_risk_client: copy.atRisk,
  patch_ending: copy.patchEnding,
  city_matter: copy.cityMatter,
  reschedule_request: copy.reschedule,
  made_to_order_ask: copy.madeToOrder,
  message_undelivered: copy.messageUndelivered,
  payment_to_refund: copy.refundLeft,
  call_not_known: copy.erasureFollowUp,
};

export const closeWords = (group: ClosableGroup) => CLOSE_WORDS[group];

/** The group as the close route names it, for the groups whose tasks ops may close; null for any other. */
export const closableAs = (group: TaskGroup["group"]): ClosableGroup | null =>
  Object.hasOwn(CLOSE_WORDS, group) ? (group as ClosableGroup) : null;

/** The same for one task: a payment to refund closes only once some of what failed was sent, a call only with nobody to call. */
export const closableTask = ({ facts, person }: Task): ClosableGroup | null =>
  (facts.group === "payment_to_refund" && facts.sent === null) || !isClosedByHand({ group: facts.group, person })
    ? null
    : closableAs(facts.group);
