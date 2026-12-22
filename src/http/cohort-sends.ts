// A cohort's WhatsApp message and its call list, as a member of staff asks for them, for either kind of cohort
// (src/domain/analytics/cohort-sends.ts).

import type { Context } from "hono";
import type { CohortTemplate } from "../config/message-templates.ts";
import {
  cohortCalls,
  cohortSendPlan,
  cohortSendStatements,
  SEND_PART,
  writtenSends,
  type CohortSendPart,
  type CohortSentTo,
} from "../domain/analytics/cohort-sends.ts";
import { reachBinding } from "../domain/clients/places.ts";
import { awaitingOf } from "../domain/messages/template-rows.ts";
import { auditStatementCountingSends, opsEntry } from "../domain/platform/audit.ts";
import type { Days } from "../lib/india-time.ts";
import { REACHED_STATUSES, type ReachedStatus } from "../policy/lead-groups.ts";
import { actorOf } from "./audit.ts";
import type { AppEnv } from "./context.ts";
import { opsInputs } from "./ops-inputs.ts";
import { queuePacedMessages } from "./queue-message.ts";
import { routeReach } from "./staff-access.ts";

interface CohortSendCounts {
  readonly members: number;
  readonly sending: number;
  readonly to_call: number;
  readonly had_it: number;
}

type CohortSendResult = Readonly<Record<ReachedStatus, CohortSendCounts>> & { readonly sent: boolean };

/** What a message is asked to do: the days they joined in, whom of them it is for, and whether to send it now. */
export interface CohortSendAsked {
  readonly template: CohortTemplate;
  readonly confirm: boolean;
  readonly whom: ReachedStatus | "both";
  /** The people the list shows, where it was asked from one narrowed. */
  readonly among?: readonly string[] | undefined;
  readonly joined_from?: string | undefined;
  readonly joined_to?: string | undefined;
}

const countsOf = (part: CohortSendPart, sending = part.sending.length): CohortSendCounts => ({
  members: part.members,
  sending,
  to_call: part.toCall,
  had_it: part.hadIt,
});

/** The days someone joined in, as a request names them. */
export const joinedIn = (asked: Pick<CohortSendAsked, "joined_from" | "joined_to">): Days => ({
  from: asked.joined_from,
  to: asked.joined_to,
});

/** Who a template would reach in a cohort, or with `confirm` the send to those `whom` names; or why it was not sent. */
export async function sendToCohort(
  c: Context<AppEnv>,
  to: CohortSentTo,
  asked: CohortSendAsked,
): Promise<CohortSendResult | "not_found" | "template_awaiting" | "nobody_to_send"> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const { template, among, whom } = asked;
  const [reached, { cohortMessageDays: gapDays }] = await Promise.all([routeReach(c), opsInputs(c)]);
  const reach = reachBinding(reached);
  const plan = await cohortSendPlan(db, { to, template, reach, joined: joinedIn(asked), among, gapDays, now });
  if (plan === null) return "not_found";
  // MSG91 skips a template WhatsApp has not approved, so the send would be said to go to people it never reaches.
  const awaits = c.var.config.settings.messaging.msg91 !== null && (await awaitingOf(db, [template])).has(template);
  if (awaits) return "template_awaiting";
  if (!asked.confirm)
    return { not_contacted: countsOf(plan.not_contacted), contacted: countsOf(plan.contacted), sent: false };

  const chosen = REACHED_STATUSES.filter((status) => whom === "both" || whom === status);
  const sending = chosen.flatMap((status) => plan[status].sending);
  if (sending.length === 0) return "nobody_to_send";
  const went = new Set<string>();
  // A part's people, messages and entry are written together, and its messages queued before the next part, so one that
  // fails leaves those before it sent, and asking again sends only to the rest.
  for (let from = 0; from < sending.length; from += SEND_PART) {
    const part = sending.slice(from, from + SEND_PART);
    const { sends, statements } = await cohortSendStatements(db, { to, template, sending: part, gapDays, now });
    const ids = sends.map((send) => send.id);
    const toCall = from === 0 ? chosen.reduce((sum, status) => sum + plan[status].toCall, 0) : 0;
    const entry = opsEntry(
      { actor: actorOf(c), requestId: c.var.requestId, now },
      "cohort.send",
      { kind: to.kind, id: String(to.id) },
      { template, whom, sent: ids.length, to_call: toCall },
    );
    await db.batch([...statements, auditStatementCountingSends(db, entry, now, ids)]);
    const written = await writtenSends(db, sends);
    await queuePacedMessages(
      c,
      written.map((send) => ({ id: send.messageId, delaySeconds: send.delaySeconds })),
    );
    for (const send of written) went.add(send.personId);
  }
  // Confirmed at once by another, or a second tap: this one wrote no one, so it has no entry of its own.
  if (went.size === 0) return "nobody_to_send";
  const wentTo = (status: ReachedStatus): CohortSendCounts =>
    countsOf(plan[status], plan[status].sending.filter(({ id }) => chosen.includes(status) && went.has(id)).length);
  return { not_contacted: wentTo("not_contacted"), contacted: wentTo("contacted"), sent: true };
}

/** A cohort's members the caller reaches by a call, the latest to join first; null for one closed or unknown. */
export async function callsOf(c: Context<AppEnv>, to: CohortSentTo, joined: Days) {
  const calls = await cohortCalls(c.env.DB, { to, reach: reachBinding(await routeReach(c)), joined });
  return (
    calls?.map(({ id, name, status, city, mobile_e164 }) => ({ id, name, status, city, mobile: mobile_e164 })) ?? null
  );
}
