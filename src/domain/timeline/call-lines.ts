// The Timeline's lines of the assistant's calls (docs/decisions/0441-calls-in-the-flows.md), each once a try of it came
// to something, or once Care are asked to call because nobody can say it was made; and of the calls they made to us
// (docs/decisions/0470-calls-to-us.md). What was said on one is read apart, by those who may read their chats.

import type { CallKindShape } from "../../policy/call-kinds.ts";
import type { Answers, ToldResult } from "../../policy/calls.ts";
import type { Ask } from "../../policy/flow-asks.ts";
import { NAME_SAID } from "../../policy/said-names.ts";
import type { Turn } from "../../providers/calling/index.ts";
import { ledTo, ledToSql, NOT_CONFIRMED, type LedToRow } from "../calls/call-tasks.ts";
import { askedSql } from "../calls/calls.ts";
import { toldLateOf, visitOfCallSql, type VisitOfCall } from "../calls/came-of-calls.ts";
import { toldToUs, toldToUsSql, type ToldToUsRow } from "../calls/told-of-calls.ts";
import { CLIENT, newest, NOBODY, rowsOf, type TimelineLine } from "./lines.ts";

/** While a try is under way the line tells of the one before; `steps`: the calls of its version, in the flow's order. */
const CALLS = `SELECT c.id, IIF(c.is_going, c.ended_at, c.placed_at) AS at, f.name AS flow, c.flow_step,
    IIF(c.is_lost, 'not_confirmed', c.result) AS result, IIF(c.is_lost, NULL, c.seconds) AS seconds,
    c.tries - c.is_going AS tries, c.tries_most, IIF(c.is_lost, NULL, c.note) AS note,
    IIF(c.is_lost, '{}', COALESCE(c.answers, '{}')) AS answers,
    (SELECT json_group_array(s.value ->> '$.id' ORDER BY s.key)
       FROM flow_versions v, json_each(v.definition, '$.steps') s
      WHERE v.flow_id = c.flow_id AND v.version = c.flow_version AND s.value ->> '$.kind' = 'call') AS steps,
    ${askedSql("c")} AS asked
  FROM (SELECT c.*, (${NOT_CONFIRMED}) AS is_lost, c.state IN ('placing', 'placed') AND NOT (${NOT_CONFIRMED}) AS is_going
          FROM calls c WHERE c.person_id = ?1 AND c.placed_at IS NOT NULL) c JOIN flows f ON f.id = c.flow_id
  WHERE c.result IS NOT NULL OR c.is_lost
    ${newest("c.placed_at")}`;

interface CallRow {
  readonly id: string;
  readonly at: string;
  readonly flow: string;
  readonly flow_step: string;
  readonly result: ToldResult;
  readonly seconds: number | null;
  readonly tries: number;
  readonly tries_most: number;
  readonly note: string | null;
  readonly answers: string;
  readonly steps: string;
  readonly asked: string;
}

const TO_US = `SELECT c.id, c.placed_at AS at, ${toldToUsSql("c")}, COALESCE(c.answers, '{}') AS answers, ${askedSql("c")} AS asked,
    ${ledToSql("c")},
    ${visitOfCallSql("c")} AS visit
  FROM calls c WHERE c.person_id = ?1 AND c.made_to_us = 1 ${newest("c.placed_at")}`;

interface ToUsRow extends ToldToUsRow, LedToRow {
  readonly id: string;
  readonly at: string;
  readonly answers: string;
  readonly asked: string;
  readonly visit: string | null;
}

/** What the call was to find out, with what they said; their name only where they gave it. */
function foundOn({ asked, answers }: { readonly asked: string; readonly answers: string }) {
  const given = JSON.parse(answers) as Answers;
  const asks = (JSON.parse(asked) as Ask[]).filter(({ key }) => key !== NAME_SAID || Object.hasOwn(given, key));
  return asks.map(({ key, name, type }) => ({ name, type, answer: given[key] ?? null }));
}

/** The calls they made to us. `asOf`: when the tasks they led to are read, and the days one lapses after. */
export async function callsToUsLines(
  db: D1Database,
  personId: string,
  asOf: { readonly now: Date; readonly lapseDays: number },
): Promise<TimelineLine[]> {
  const calls = await rowsOf<ToUsRow>(db, TO_US, personId);
  if (calls.length === 0) return [];
  const told = await toldLateOf(db, personId, asOf);
  return calls.map((call) => ({
    ...{ id: call.id, at: call.at, by: CLIENT, kind: "call_to_us" as const },
    ...toldToUs(call),
    ...{ found: foundOn(call), led_to: [told.get(call.id) ?? [], ledTo(call)].flat() },
    visit: call.visit === null ? null : (JSON.parse(call.visit) as VisitOfCall),
  }));
}

/** The calls the assistant made to them. */
export async function callLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const calls = await rowsOf<CallRow>(db, CALLS, personId);
  return calls.map(({ id, at, flow, flow_step, result, seconds, tries, tries_most, note, steps, ...said }) => {
    const nth = (JSON.parse(steps) as string[]).indexOf(flow_step);
    return {
      ...{ id, at, by: NOBODY, kind: "call" as const, flow, nth: nth + 1, result, text: note },
      ...{ seconds: seconds ?? 0, tries, tries_most, found: foundOn(said) },
    };
  });
}

/** What was said on a call of the person's, in its order, and in whose voice; null for no such call of theirs. */
export async function callTranscript(db: D1Database, personId: string, callId: string) {
  const call = await db
    .prepare(
      `SELECT COALESCE(c.transcript, '[]') AS transcript, v.shape ->> '$.voice' AS voice
       FROM calls c LEFT JOIN call_kind_versions v ON v.kind_id = c.kind_id AND v.version = c.kind_version
       WHERE c.id = ?1 AND c.person_id = ?2`,
    )
    .bind(callId, personId)
    .first<{ transcript: string; voice: CallKindShape["voice"] }>();
  return call === null ? null : { turns: JSON.parse(call.transcript) as Turn[], voice: call.voice };
}
