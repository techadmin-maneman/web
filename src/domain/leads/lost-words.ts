// Why a lead is lost, as staff pick it and the console words it (docs/decisions/0413-leads-for-growth.md): the job sheet's
// lost reasons, which ops keep, and the two no visit tells of.

import { LEADS_OWN_REASONS } from "../../policy/leads.ts";
import { jobSheet } from "../field/job-sheet-settings.ts";

export interface LostReasons {
  /** Those offered now, in their order. */
  readonly offered: readonly { readonly id: string; readonly label: string }[];
  /** Every one's words by its code, those taken off the list since included. */
  readonly words: ReadonlyMap<string, string>;
}

export async function leadLostReasons(db: D1Database): Promise<LostReasons> {
  const { items, retired } = (await jobSheet(db)).lostReasons;
  const offered = [...items, ...LEADS_OWN_REASONS].map(({ id, label }) => ({ id, label }));
  return { offered, words: new Map([...retired, ...offered].map((reason) => [reason.id, reason.label])) };
}
