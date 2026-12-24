// The Timeline's lines of what came of a call to a number nobody had proved (docs/decisions/0447-who-may-be-called.md):
// Growth's answer, nobody's in time, or the proof itself. One wanted no longer has none.

import type { AskOutcome } from "../../policy/calls.ts";
import { nthSql } from "../calls/ask-task.ts";
import { CLIENT, newest, rowsOf, staff, type TimelineLine } from "./lines.ts";

/** A proof is told of once the call it let go has gone. */
const ASKS = `SELECT a.id, a.ended_at AS at, a.outcome, a.decided_by, f.name AS flow, ${nthSql("c")} AS nth
  FROM call_asks a JOIN calls c ON c.id = a.call_id JOIN flows f ON f.id = a.flow_id
  WHERE a.person_id = ?1 AND (a.outcome IN ('call', 'dont_call', 'passed') OR a.outcome = 'proved' AND c.placed_at IS NOT NULL)
  ${newest("a.ended_at")}`;

interface AskRow {
  readonly id: string;
  readonly at: string;
  readonly outcome: AskOutcome;
  readonly decided_by: string | null;
  readonly flow: string;
  readonly nth: number;
}

export async function askLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const asks = await rowsOf<AskRow>(db, ASKS, personId);
  return asks.map(({ decided_by: decidedBy, ...ask }) => {
    return { ...ask, by: ask.outcome === "proved" ? CLIENT : staff(decidedBy), kind: "call_ask" as const };
  });
}
