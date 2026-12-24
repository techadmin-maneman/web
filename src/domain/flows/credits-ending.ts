// The reminders that free service visits are running out, as the engine enters and reads them
// (docs/decisions/0439-the-flow-engine.md): two for the visits of a client's that end on one day, however many grants
// they came from, on the days before it that ops set. What each says is chosen as it goes
// (src/domain/money/credit-reminders.ts).

import { CREDIT_REMINDER_KEYS } from "../../policy/credit-reminders.ts";
import { GRANT_REMAINING } from "../money/credits.ts";
import { firstWaitSql } from "./first-wait.ts";
import type { FlowToRun, Pass, Source } from "./pass.ts";

/** The days in force, which a run is kept by: a reminder goes again where its day was brought nearer after it went. */
const daysInForce = ({ valueOf }: Pass): string =>
  CREDIT_REMINDER_KEYS.map((key) => String(valueOf({ setting: "credit_reminder_days", key }))).join(":");

/** When the grants of a group came to be running out: the first day of a reminder, or the first given where it came later. */
const cameToEndAt = (flow: FlowToRun, pass: Pass): string =>
  `MAX(${firstWaitSql("g.expires_at", flow, pass)}, MIN(g.created_at))`;

/** The same for a flow ops made, which names no day of its own: the days ahead ops set, from `hour`. */
export const cameToEndFrom = ({ valueOf }: Pass, hour: number): string => {
  const days = valueOf({ setting: "credit_reminder_days", key: "first" }) ?? 0;
  const first = `strftime('%Y-%m-%dT%H:%M:%fZ', date(g.expires_at, '+330 minutes', '-${String(days)} days'), '${String(hour * 60 - 330)} minutes')`;
  return `MAX(${first}, MIN(g.created_at))`;
};

/** The grants of the client's that end when grant `n` does. */
const endingWith = (grant: string): string =>
  `${grant}.person_id = n.person_id AND ${grant}.kind = 'grant' AND ${grant}.expires_at = n.expires_at`;
/** Something of those with some left. */
const ofThoseLeft = (what: string): string =>
  `(SELECT ${what} FROM credit_ledger g WHERE ${endingWith("g")} AND ${GRANT_REMAINING} > 0)`;

/** Whether nothing is left of the free visits the run `r` is about; never so of a run about none. */
export const CREDITS_USED = `(r.subject_kind = 'credit_ledger' AND NOT EXISTS (SELECT 1 FROM credit_ledger n
  JOIN credit_ledger g ON ${endingWith("g")} WHERE n.id = r.subject_id AND n.person_id = r.person_id AND ${GRANT_REMAINING} > 0))`;

export const CREDITS_ENDING: Source = {
  flow: "credits",
  waits: ["first_days", "last_days"],
  // The grant that names them may be spent or merged away, so a run any of them has is found again.
  starts: (pass, { from, to }, flow) => ({
    sql: `SELECT g.person_id, 'credit_ledger' AS subject_kind,
        COALESCE((SELECT MIN(had.subject_id) FROM credit_ledger also
          JOIN flow_runs had ON had.flow_id = 'credits' AND had.subject_id = also.id
          WHERE also.person_id = g.person_id AND also.kind = 'grant' AND also.expires_at = g.expires_at), MIN(g.id)) AS subject_id,
        'credits_ending' AS event, ?7 AS counted_from, g.expires_at AS moment_at,
        ${cameToEndAt(flow, pass)} AS came_at
      FROM credit_ledger g JOIN people p ON p.id = g.person_id
      WHERE g.kind = 'grant' AND g.expires_at >= ?5 AND g.expires_at < ?6 AND p.erased_at IS NULL AND ${GRANT_REMAINING} > 0
      GROUP BY g.person_id, g.expires_at`,
    values: [from ?? "", to, daysInForce(pass)],
  }),
  reads: (pass, bind) => ({
    joins: "JOIN credit_ledger n ON n.id = r.subject_id AND n.person_id = r.person_id",
    stands: `r.counted_from = ${bind(daysInForce(pass))} AND p.erased_at IS NULL`,
    // No city of theirs is asked: the hour is the national one, which is all the job gives.
    city: "NULL",
    about: ofThoseLeft("MIN(g.id)"),
    moment: { name: "credits_end" },
    // A reminder already written goes on by the days as they now are: its row counts as sent, so no other would follow.
    asSent: { stands: "p.erased_at IS NULL", moment: { name: "credits_end" } },
    since: ofThoseLeft("MIN(g.created_at)"),
    sent: `m.subject_id IN (SELECT s.id FROM credit_ledger s WHERE ${endingWith("s")})`,
    facts: { credits_used: `${ofThoseLeft("MIN(g.id)")} IS NULL` },
  }),
  gone: "since",
  closesBefore: ({ now }) => now,
};
