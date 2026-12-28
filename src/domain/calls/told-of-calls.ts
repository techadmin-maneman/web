// What is told of a call made to us wherever one is a line among others: on its person's Timeline, in their chat and as
// its team reviews it (docs/decisions/0470-calls-to-us.md).

import type { Passed, ResultToUs } from "../../policy/calls-to-us.ts";

/** What it came to beside its result. */
interface CameToUs {
  /** Null where it was not passed to Care. */
  readonly passed: Passed | null;
  readonly told_problem: boolean;
  /** They became a lead by it, the first they made, so no line of how they reached us stands beside it. */
  readonly new_lead: boolean;
}

export interface CallToUs extends CameToUs {
  readonly result: ResultToUs;
  /** The call in a line or two. */
  readonly text: string | null;
  readonly seconds: number;
}

/**
 * The columns of each, of the row `c` of `calls`. The lead is of the call that ended at its date; one made while a call went on
 * is dated by when that began, and is that call's own unless an earlier one was given it since.
 */
export const cameToUsSql = (c: string): string =>
  `${c}.passed, ${c}.told_problem, EXISTS (SELECT 1 FROM leads l JOIN calls made ON made.id = l.id
     WHERE l.person_id = ${c}.person_id AND (l.created_at = ${c}.ended_at OR (l.id = ${c}.id AND NOT EXISTS (
       SELECT 1 FROM calls first WHERE first.person_id = l.person_id AND first.ended_at = l.created_at)))) AS new_lead`;
export const toldToUsSql = (c: string): string => `${c}.result, ${c}.note AS text, ${c}.seconds, ${cameToUsSql(c)}`;

export interface CameToUsRow {
  readonly passed: Passed | null;
  readonly told_problem: number;
  readonly new_lead: number;
}
export type ToldToUsRow = Omit<CallToUs, keyof CameToUs> & CameToUsRow;

export const cameToUs = ({ passed, told_problem, new_lead }: CameToUsRow): CameToUs => ({
  ...{ passed, told_problem: told_problem === 1, new_lead: new_lead === 1 },
});
export const toldToUs = (row: ToldToUsRow): CallToUs => ({
  ...{ result: row.result, text: row.text, seconds: row.seconds },
  ...cameToUs(row),
});
