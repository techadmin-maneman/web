// The log's entry for a payment link sent again that sent nothing: the call's own entry is written before it runs, and
// says the link went. Activity shows this one in its place, as it does any action logged beside its call
// (src/domain/ops/activity.ts).

import type { Context } from "hono";
import { visitOfOwnLink } from "../domain/money/payment-links.ts";
import { auditStatement, type AuditActor } from "../domain/platform/audit.ts";
import type { AppEnv } from "./context.ts";

/** What sending again came to where nothing went: paid, closed or refused, or a number messaging may not text. */
const NOTHING_SENT: ReadonlySet<string> = new Set(["not_texted", "paid", "refused", "closed"]);

/** Logs that nothing was sent, by whom and for which link's visit, where `outcome` says so. Never throws. */
export async function logIfNothingSent(
  c: Context<AppEnv>,
  { actor, link, outcome }: { readonly actor: AuditActor; readonly link: string; readonly outcome: string },
): Promise<void> {
  if (!NOTHING_SENT.has(outcome)) return;
  const action = "payment.link_not_sent";
  try {
    const visit = await visitOfOwnLink(c.env.DB, link);
    if (visit === null) return;
    const entry = {
      surface: c.var.surface,
      actor,
      action,
      subject: { kind: "appointment", id: visit },
      requestId: c.var.requestId,
      detail: { outcome },
    } as const;
    await auditStatement(c.env.DB, entry, c.var.deps.now()).run();
  } catch (error) {
    // The answer says what came of it, whatever the log says of it.
    c.var.log.error("audit_write_failed", { action, error });
  }
}
