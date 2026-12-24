// Whether ops switched off what a message that goes at once is sent by (docs/decisions/0437-locked-flows.md): its step, or
// its whole flow, in the version in force as the message goes. What is locked is never off, and a flow whose clients were
// left to finish still sends what was written before it went off. A message a run wrote is not asked about here: the run
// goes by the version its client started on (./pass.ts), as every message of a flow ops made does.

import { ENGINE } from "../../policy/flows.ts";

export async function isSwitchedOff(
  db: D1Database,
  { messageId, template }: { readonly messageId: string; readonly template: string },
): Promise<boolean> {
  const found = await db
    .prepare(
      `SELECT 1 AS off FROM flows f
       JOIN flow_versions v ON v.flow_id = f.id AND v.version = (SELECT MAX(p.version) FROM flow_versions p
         WHERE p.flow_id = f.id AND p.live_at IS NOT NULL AND p.engine <= ${String(ENGINE)})
       JOIN json_each(v.definition, '$.steps') s
       JOIN outbound_messages m ON m.id = ?1 AND m.flow_run_id IS NULL
       WHERE s.value ->> '$.template' = ?2 AND f.locked = 0 AND f.made_at IS NULL
         AND ((f.is_on = 0 AND (f.takes_until IS NULL OR m.created_at >= f.takes_until)) OR s.value ->> '$.off' = 1)
         AND NOT EXISTS (SELECT 1 FROM json_each(f.step_locks) l WHERE l.key = s.value ->> '$.id' AND l.value = 'all')
       LIMIT 1`,
    )
    .bind(messageId, template)
    .first("off");
  return found !== null;
}
