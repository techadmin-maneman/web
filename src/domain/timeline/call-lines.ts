// The Timeline's lines of the assistant's calls (docs/decisions/0441-calls-in-the-flows.md), each once a try of it came
// to something, or once Care are asked to call because nobody can say it was made. What was said on one is read apart, by those who may read their chats.

import type { Answers, ToldResult } from "../../policy/calls.ts";
import type { Ask } from "../../policy/flows.ts";
import type { Turn } from "../../providers/calling/index.ts";
import { NOT_CONFIRMED } from "../calls/call-tasks.ts";
import { newest, NOBODY, rowsOf, type TimelineLine } from "./lines.ts";

/** `steps`: the calls of the version it was made under, in the flow's order. */
const CALLS = `SELECT c.id, c.placed_at AS at, f.name AS flow, c.flow_step, COALESCE(c.result, 'not_confirmed') AS result, c.seconds, c.tries, c.tries_most,
    c.note, COALESCE(c.answers, '{}') AS answers,
    (SELECT json_group_array(json_object('id', s.value ->> '$.id', 'asks', json(s.value -> '$.asks')) ORDER BY s.key)
       FROM flow_versions v, json_each(v.definition, '$.steps') s
      WHERE v.flow_id = c.flow_id AND v.version = c.flow_version AND s.value ->> '$.kind' = 'call') AS steps
  FROM calls c JOIN flows f ON f.id = c.flow_id
  WHERE c.person_id = ?1 AND c.placed_at IS NOT NULL AND (c.result IS NOT NULL OR (${NOT_CONFIRMED}))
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
}

export async function callLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const calls = await rowsOf<CallRow>(db, CALLS, personId);
  return calls.map(({ id, at, flow, flow_step, result, seconds, tries, tries_most, note, answers, steps }) => {
    const ofFlow = JSON.parse(steps) as { readonly id: string; readonly asks: readonly Ask[] }[];
    const nth = ofFlow.findIndex((step) => step.id === flow_step);
    const given = JSON.parse(answers) as Answers;
    const found = (ofFlow[nth]?.asks ?? []).map(({ key, name, type }) => ({ name, type, answer: given[key] ?? null }));
    return {
      ...{ id, at, by: NOBODY, kind: "call" as const, flow, nth: nth + 1, result, text: note },
      ...{ seconds: seconds ?? 0, tries, tries_most, found },
    };
  });
}

/** What was said on a call of the person's, in its order; null for no such call of theirs. */
export async function callTranscript(db: D1Database, personId: string, callId: string): Promise<Turn[] | null> {
  const call = await db
    .prepare("SELECT COALESCE(transcript, '[]') AS transcript FROM calls WHERE id = ?1 AND person_id = ?2")
    .bind(callId, personId)
    .first<{ transcript: string }>();
  return call === null ? null : (JSON.parse(call.transcript) as Turn[]);
}
