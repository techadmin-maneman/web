// A cohort's WhatsApp message and its call list, as a member of staff asks for them, for either kind of cohort
// (src/domain/analytics/cohort-sends.ts).

import type { Context } from "hono";
import { AWAITING_APPROVAL } from "../config/approved-templates.ts";
import type { CohortTemplate } from "../config/message-templates.ts";
import {
  cohortCalls,
  cohortSendPlan,
  cohortSendStatements,
  writtenSends,
  type CohortSentTo,
} from "../domain/analytics/cohort-sends.ts";
import { reachBinding } from "../domain/clients/places.ts";
import { auditStatementCountingSends, opsEntry } from "../domain/platform/audit.ts";
import { actorOf } from "./audit.ts";
import type { AppEnv } from "./context.ts";
import { opsInputs } from "./ops-inputs.ts";
import { queuePacedMessages } from "./queue-message.ts";
import { routeReach } from "./staff-access.ts";

interface CohortSendResult {
  readonly members: number;
  readonly sending: number;
  readonly to_call: number;
  readonly had_it: number;
  readonly sent: boolean;
}

/** Who a template would reach in a cohort, or with `confirm` the send; or why it was not sent. */
export async function sendToCohort(
  c: Context<AppEnv>,
  to: CohortSentTo,
  { template, confirm }: { readonly template: CohortTemplate; readonly confirm: boolean },
): Promise<CohortSendResult | "not_found" | "template_awaiting" | "nobody_to_send"> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const [reached, inputs] = await Promise.all([routeReach(c), opsInputs(c)]);
  const { cohortMessageDays: gapDays, leadGroupDays } = inputs;
  const plan = await cohortSendPlan(db, { to, template, reach: reachBinding(reached), gapDays, leadGroupDays, now });
  if (plan === null) return "not_found";
  // MSG91 skips a template WhatsApp has not approved, so the send would be said to go to people it never reaches.
  if (c.var.config.settings.messaging.msg91 !== null && AWAITING_APPROVAL.has(template)) return "template_awaiting";
  const counts = { members: plan.members, to_call: plan.toCall.length, had_it: plan.hadIt };
  if (!confirm) return { ...counts, sending: plan.sending.length, sent: false };
  if (plan.sending.length === 0) return "nobody_to_send";

  const { sends, statements } = await cohortSendStatements(db, { to, template, sending: plan.sending, gapDays, now });
  const ids = sends.map((send) => send.id);
  const entry = opsEntry(
    { actor: actorOf(c), requestId: c.var.requestId, now },
    "cohort.send",
    { kind: to.kind, id: String(to.id) },
    { template, sent: ids.length, to_call: counts.to_call },
  );
  await db.batch([...statements, auditStatementCountingSends(db, entry, now, ids)]);
  const written = await writtenSends(db, sends);
  // Confirmed at once by another, or a second tap: this one wrote no one, so it has no entry of its own.
  if (written.length === 0) return "nobody_to_send";
  await queuePacedMessages(
    c,
    written.map((send) => ({ id: send.messageId, delaySeconds: send.delaySeconds })),
  );
  return { ...counts, sending: written.length, sent: true };
}

/** A cohort's members the caller reaches by a call, newest first; null for one closed or unknown. */
export async function callsOf(c: Context<AppEnv>, to: CohortSentTo) {
  const [reached, { leadGroupDays }] = await Promise.all([routeReach(c), opsInputs(c)]);
  const asked = { to, reach: reachBinding(reached), leadGroupDays, now: c.var.deps.now() };
  const calls = await cohortCalls(c.env.DB, asked);
  return calls?.map(({ id, name, city, mobile_e164 }) => ({ id, name, city, mobile: mobile_e164 })) ?? null;
}
