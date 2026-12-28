// The last time we and someone were in touch, as the Leads list and a cohort's list both show it.

import type { ContactOutcome, ContactWay } from "../../policy/leads.ts";
import { lastRepliedSql, lastWroteSql } from "./lead-steps.ts";

/** A contact logged, a message or a call of theirs, or a reply of ours. */
export type LastContact =
  | { readonly kind: "contact"; readonly at: string; readonly way: ContactWay; readonly outcome: ContactOutcome }
  | { readonly kind: "wrote" | "called" | "replied"; readonly at: string };

/** What `lastOf` reads, as columns of a query over the column naming the person. */
export const lastContactColumns = (person: string): string => `(SELECT
      json_object('way', k.way, 'outcome', k.outcome, 'at', k.at) FROM lead_contacts k
       WHERE k.person_id = ${person} ORDER BY k.at DESC LIMIT 1) AS contact,
    ${lastWroteSql(person)} AS wrote_at, ${lastRepliedSql(person)} AS replied_at,
    (SELECT MAX(c.placed_at) FROM calls c WHERE c.person_id = ${person} AND c.made_to_us = 1) AS called_at`;

export interface LastContactRow {
  readonly contact: string | null;
  readonly wrote_at: string | null;
  readonly replied_at: string | null;
  readonly called_at: string | null;
}

/** The latest of `all`; null for none. */
export const latestOf = <Contact extends { readonly at: string }>(all: readonly Contact[]): Contact | null =>
  all.toSorted((one, other) => other.at.localeCompare(one.at))[0] ?? null;

export function lastOf(row: LastContactRow): LastContact | null {
  const contact =
    row.contact === null ? null : (JSON.parse(row.contact) as { way: ContactWay; outcome: ContactOutcome; at: string });
  return latestOf<LastContact>([
    ...(contact === null ? [] : [{ kind: "contact" as const, ...contact }]),
    ...(row.wrote_at === null ? [] : [{ kind: "wrote" as const, at: row.wrote_at }]),
    ...(row.called_at === null ? [] : [{ kind: "called" as const, at: row.called_at }]),
    ...(row.replied_at === null ? [] : [{ kind: "replied" as const, at: row.replied_at }]),
  ]);
}
