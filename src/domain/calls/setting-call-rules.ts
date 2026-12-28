// Setting the rules for the calls made to us (./call-rules.ts), one at a time and each on record.

import { CALL_RULES, type CallRuleKey } from "../../policy/call-rules.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { callRules } from "./call-rules.ts";

/**
 * Sets one, or lets it go back to how it comes with null; `conflict` where somebody set it since it was read as `was`.
 * One that is so already changes nothing, and one number is never both Care's and the assistant's, whoever sets them at once.
 */
export async function setCallRule(
  db: D1Database,
  { key, value, was }: { readonly key: CallRuleKey; readonly value: string | null; readonly was: string | null },
  written: Written,
): Promise<{ readonly outcome: "done" | "conflict" }> {
  const next = value === CALL_RULES[key] ? null : value;
  const isAsRead = `(SELECT value FROM call_rules WHERE key = ?1) IS ?2`;
  const held = was === CALL_RULES[key] ? null : was;
  const change =
    next === null
      ? db.prepare(`DELETE FROM call_rules WHERE key = ?1 AND value IS ?2`).bind(key, held)
      : db
          .prepare(
            `INSERT INTO call_rules (key, value, set_by, set_at) SELECT ?1, ?3, ?4, ?5 WHERE ${isAsRead} AND ?2 IS NOT ?3
               AND NOT EXISTS (SELECT 1 FROM call_rules o WHERE o.key <> ?1 AND o.value = ?3 AND o.key IN ('care_number', 'line_number'))
             ON CONFLICT (key) DO UPDATE SET value = excluded.value, set_by = excluded.set_by, set_at = excluded.set_at`,
          )
          .bind(key, held, next, written.actor.id, written.now.toISOString());
  const entry = opsEntry(written, "call_rule.set", { kind: "setting", id: key });
  const [changed] = await db.batch([change, auditStatementWhen(db, entry, written.now, ITS_OWN)]);
  if (changed?.meta.changes === 1) return { outcome: "done" };
  // Sent again after its answer was lost, it is as it was asked to be.
  return { outcome: (await callRules(db))[key] === (next ?? CALL_RULES[key]) ? "done" : "conflict" };
}
