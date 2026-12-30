// Whose call it is that the provider asks something of us on (docs/decisions/0473-free-times-on-a-call.md): by our own
// record of the call alone, found by the reference of ours the provider hands back.

import { MINUTE_MS } from "../../lib/durations.ts";
import { personOfNumberSql, standingRecordSql } from "../../lib/second-numbers.ts";
import { ANSWERS_OUR_LINE, type CallKindShape } from "../../policy/call-kinds.ts";
import { versionShapes } from "./call-kinds.ts";
import { isStaffs } from "./settling-calls.ts";

/** Longer than any call goes on: an agent ends one at five minutes, and one passed on may go on. */
export const LIVE_FOR_MS = 30 * MINUTE_MS;

/** A call to us has no tries, and ours are counted from 1. */
const TO_US = 0;
/** What the provider knows a call to us by, as referenceOf gives one we placed. */
export const referenceToUs = (id: string): string => `${id}.${String(TO_US)}`;

/** A call that is going on now. */
export interface LiveCall {
  readonly id: string;
  /** Null for somebody on no record of ours yet. */
  readonly personId: string | null;
  /** When it began, as our own record has it. */
  readonly began: Date;
  /** The number a call to us is from; null for one we placed. */
  readonly mobileE164: string | null;
  /** What its kind may book. */
  readonly books: CallKindShape["books"];
}

interface Row {
  readonly person_id: string | null;
  readonly kind: string | null;
  readonly version: number | null;
  readonly began: string;
  readonly mobile_e164: string | null;
}

/** One we placed, by that very try. */
const PLACED = `SELECT c.person_id, c.kind_id AS kind, c.kind_version AS version,
    c.placed_at AS began, NULL AS mobile_e164
  FROM calls c JOIN people p ON p.id = c.person_id
  WHERE c.id = ?1 AND c.provider = ?2 AND c.tries = ?4 AND c.made_to_us = 0 AND c.state IN ('placing', 'placed')
    AND c.placed_at > ?3 AND c.number_left_at IS NULL AND p.erased_at IS NULL`;

/** One made to us that is not settled, nor left to Care since. */
const MADE_TO_US = `SELECT mobile_e164, maybe_erased, '${ANSWERS_OUR_LINE}' AS kind, kind_version AS version,
    COALESCE(began_at, heard_at) AS began, (SELECT p.id FROM people p WHERE p.id = ${standingRecordSql(personOfNumberSql("h.mobile_e164"))}
       AND p.erased_at IS NULL) AS person_id
  FROM calls_to_us h
  WHERE id = ?1 AND provider = ?2 AND settled_at IS NULL AND heard_at > ?3 AND mobile_e164 IS NOT NULL
    AND let_go_by IS NULL`;

/** Somebody on no record is left to Care where they are of our own team, or may have been erased as they called. */
async function foundToUs(db: D1Database, values: readonly string[]): Promise<Row | null> {
  const row = await db
    .prepare(MADE_TO_US)
    .bind(...values)
    .first<Row & { readonly mobile_e164: string; readonly maybe_erased: number }>();
  if (row?.person_id !== null) return row;
  return row.maybe_erased === 1 || (await isStaffs(db, row.mobile_e164)) ? null : row;
}

/** Our ID of the call a reference names, and which try of it; null where it is no reference of ours. */
export function callNamed(reference: string): { readonly id: string; readonly tried: number } | null {
  const [, id, tried] = /^([\w-]{1,64})\.(\d{1,3})$/.exec(reference) ?? [];
  return id === undefined ? null : { id, tried: Number(tried) };
}

/** The live call a reference is of; null for one of no call, or of one that is over. */
export async function liveCall(
  db: D1Database,
  { reference, provider, now }: { readonly reference: string; readonly provider: string; readonly now: Date },
): Promise<LiveCall | null> {
  const named = callNamed(reference);
  if (named === null) return null;
  const { id, tried } = named;
  const values = [id, provider, new Date(now.getTime() - LIVE_FOR_MS).toISOString()];
  const row =
    tried === TO_US
      ? await foundToUs(db, values)
      : await db
          .prepare(PLACED)
          .bind(...values, tried)
          .first<Row>();
  if (row === null) return null;
  const { kind, version, began, mobile_e164: mobileE164 } = row;
  const [held] = kind === null || version === null ? [] : await versionShapes(db, [{ kind, version }]);
  return { id, personId: row.person_id, began: new Date(began), mobileE164, books: held?.shape.books ?? "none" };
}
