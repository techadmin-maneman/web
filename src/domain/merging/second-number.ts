// A second number taken off its client (docs/decisions/0397-merging-two-clients.md): it is nobody's from then on, so
// whoever writes from it next is a new lead. Their chat on it closes and lets the number go, and stays theirs with what
// was said in it.

import { goneNumberSql } from "../../lib/mobile.ts";
import { numbersBeside } from "../../lib/second-numbers.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";

/** That the number ?`number` is a second one of the person ?`person`. */
const isTheirs = (person: number, number: number): string =>
  `EXISTS (SELECT 1 FROM second_numbers s WHERE s.mobile_e164 = ?${String(number)} AND s.person_id = ?${String(person)})`;

/** Takes the number off the client, audited without it; the numbers left them. One not theirs changes nothing. */
export async function removeSecondNumber(
  db: D1Database,
  removal: Written & { readonly personId: string; readonly mobileE164: string },
): Promise<string[]> {
  const { personId, mobileE164, now } = removal;
  await db.batch([
    auditStatementWhen(db, opsEntry(removal, "client.number_remove", { kind: "person", id: personId }), now, {
      sql: isTheirs(10, 11),
      binds: [personId, mobileE164],
    }),
    // A task that left the board while the chat was nobody's kept the number, which goes with it (as chatsFollowNumber).
    db
      .prepare(
        `UPDATE task_exits SET subject = NULL, facts = NULL
         WHERE person_id IS NULL AND task_group IN ('unanswered_chat', 'lead_chat')
           AND subject_id IN (SELECT id FROM conversations WHERE mobile_e164 = ?2 AND ${isTheirs(1, 2)})`,
      )
      .bind(personId, mobileE164),
    db
      .prepare(
        `UPDATE conversations SET person_id = COALESCE(person_id, ?1), mobile_e164 = ${goneNumberSql("released")},
           state = 'closed', closed_at = COALESCE(closed_at, ?3), updated_at = ?3
         WHERE mobile_e164 = ?2 AND ${isTheirs(1, 2)}`,
      )
      .bind(personId, mobileE164, now.toISOString()),
    db.prepare("DELETE FROM second_numbers WHERE mobile_e164 = ?2 AND person_id = ?1").bind(personId, mobileE164),
  ]);
  return numbersBeside(db, personId);
}
