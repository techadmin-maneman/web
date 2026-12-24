// Growth's answer to whether a number nobody has proved may be rung (docs/decisions/0446-who-may-be-called.md). The first
// stands, and only while the call still waits for one.

import { auditStatementWhen, type AuditActor } from "../platform/audit.ts";
import { closesSql, isComingSql, waitsForYesSql } from "./call-asks.ts";
import { RUNG_OR_NOT } from "./calls.ts";
import { mayCallThemSql, mayRingSql } from "./who-may-be-called.ts";

export type AskAnswer = "call" | "dont_call";

/** How an ask stands once somebody has answered it: with an answer, theirs or an earlier one, or past answering. */
export interface AskStands {
  readonly outcome: AskAnswer | "proved" | "stopped" | "passed" | "let_go";
  /** The e-mail of whoever answered; null where nobody did. */
  readonly decidedBy: string | null;
}

/** This answer to the ask ?1, by ?2 at ?3, is the one that stands. */
const stoodSql = (answer: AskAnswer): string =>
  `a.id = ?1 AND a.outcome = '${answer}' AND a.decided_by = ?2 AND a.ended_at = ?3`;

const callOf = (ask: string, is: (c: string) => string): string =>
  `EXISTS (SELECT 1 FROM calls c WHERE c.id = ${ask}.call_id AND ${is("c")})`;

/**
 * Answers an ask, and says how it stands: an earlier answer is left as it was. A yes is for the number, so it answers
 * whatever else asks about it; a no is for its call alone. Null for no such ask, or one whose person is erased.
 */
export async function decideAsk(
  db: D1Database,
  decided: {
    readonly id: string;
    readonly answer: AskAnswer;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<AskStands | null> {
  const { id, answer, actor, requestId, now } = decided;
  const by = [id, actor.id, now.toISOString()] as const;
  const follows =
    answer === "call"
      ? db.prepare(
          `UPDATE call_asks SET outcome = 'call', decided_by = ?2, ended_at = ?3
           WHERE outcome IS NULL AND number_left_at IS NULL AND ${callOf("call_asks", (c) => isComingSql(c, "?3"))}
             AND person_id = (SELECT a.person_id FROM call_asks a WHERE ${stoodSql(answer)})`,
        )
      : db.prepare(
          `UPDATE flow_steps_done SET state = 'done', result = ${RUNG_OR_NOT}, at = ?3
           WHERE state = 'waiting' AND (run_id, step) = (SELECT c.flow_run_id, c.flow_step FROM call_asks a
             JOIN calls c ON c.id = a.call_id WHERE ${stoodSql(answer)})`,
        );
  await db.batch([
    db
      .prepare(
        `UPDATE call_asks SET outcome = '${answer}', decided_by = ?2, ended_at = ?3
         WHERE id = ?1 AND outcome IS NULL AND number_left_at IS NULL
           AND ${callOf("call_asks", (c) => waitsForYesSql(c, "?3"))}`,
      )
      .bind(...by),
    follows.bind(...by),
    auditStatementWhen(
      db,
      {
        surface: "ops",
        actor,
        action: answer === "call" ? "call_ask.agree" : "call_ask.decline",
        subject: { kind: "call_ask", id },
        requestId,
      },
      now,
      {
        sql: `EXISTS (SELECT 1 FROM call_asks a WHERE a.id = ?10 AND a.outcome = '${answer}' AND a.decided_by = ?11
            AND a.ended_at = ?12) AND NOT EXISTS (SELECT 1 FROM audit_log l WHERE l.subject_kind = 'call_ask' AND l.subject_id = ?10)`,
        binds: by,
      },
    ),
  ]);
  return standsOf(db, id, now);
}

/** Read from the rows and not from the ask alone, which the next minute ends. */
async function standsOf(db: D1Database, id: string, now: Date): Promise<AskStands | null> {
  const row = await db
    .prepare(
      `SELECT a.decided_by, CASE WHEN a.decided_by IS NOT NULL THEN a.outcome WHEN NOT (${mayCallThemSql("p")}) THEN 'stopped'
           WHEN a.outcome = 'passed' OR EXISTS (SELECT 1 FROM calls c JOIN flow_steps_done d
             ON d.run_id = c.flow_run_id AND d.step = c.flow_step WHERE c.id = a.call_id AND ${closesSql("c")} <= ?2) THEN 'passed'
           WHEN a.outcome = 'proved' OR (a.number_left_at IS NULL AND ${mayRingSql("p")}) THEN 'proved'
           ELSE 'let_go' END AS outcome
       FROM call_asks a JOIN people p ON p.id = a.person_id WHERE a.id = ?1 AND p.erased_at IS NULL`,
    )
    .bind(id, now.toISOString())
    .first<{ decided_by: string | null; outcome: AskStands["outcome"] }>();
  return row === null ? null : { outcome: row.outcome, decidedBy: row.decided_by };
}
