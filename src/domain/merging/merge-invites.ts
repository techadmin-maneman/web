// The invites of two records merged (docs/decisions/0048-referrals.md, 0397-merging-two-clients.md): those shared from
// either, and the one the client came by.

import type { Pair } from "./merge-records.ts";

/** An invite not yet settled, which makes way for one that is. */
const UNSETTLED = "grant_state IN ('pending', 'held', 'expired')";
const INVITED = ["referral_attributions", "channel_attributions"] as const;

/** That person ?`person` came by an invite, a client's or a partner's, which `where` holds of. */
const invited = (person: 1 | 2, where = "1 = 1"): string =>
  `(${INVITED.map(
    (table) => `EXISTS (SELECT 1 FROM ${table} WHERE referred_person_id = ?${String(person)} AND ${where})`,
  ).join(" OR ")})`;

/**
 * Who invited them, kept once a client (docs/decisions/0048-referrals.md): the invite that has been settled, else the
 * kept record's own. One the two records gave each other is nobody's. An invite shared from the record let go is the
 * kept client's from now on, under their own code (inviteOf, ../referrals/referrals.ts).
 */
export function inviteStatements(db: D1Database, { kept, merged }: Pair): D1PreparedStatement[] {
  const ofPair = (sql: string) => db.prepare(sql).bind(merged, kept);
  return [
    ofPair(
      `UPDATE referral_codes SET person_id = ?2
       WHERE person_id = ?1 AND NOT EXISTS (SELECT 1 FROM referral_codes WHERE person_id = ?2)`,
    ),
    ...(
      [
        ["referral_attributions", "code"],
        ["consultation_requests", "referral_code"],
        ["waitlist_entries", "referral_code"],
      ] as const
    ).map(([table, column]) =>
      ofPair(
        `UPDATE ${table} SET ${column} = (SELECT code FROM referral_codes WHERE person_id = ?2)
         WHERE ${column} = (SELECT code FROM referral_codes WHERE person_id = ?1)`,
      ),
    ),
    // Where both have a code, the one let go shows its card no more: the kept client's is shown for it.
    ofPair(
      `UPDATE referral_codes SET opens = opens + COALESCE((SELECT opens FROM referral_codes WHERE person_id = ?1), 0)
       WHERE person_id = ?2`,
    ),
    db.prepare("UPDATE referral_codes SET opens = 0, card_state = 'house' WHERE person_id = ?1").bind(merged),
    ofPair(
      `DELETE FROM referral_attributions WHERE referred_person_id IN (?1, ?2) AND ${UNSETTLED}
         AND code = (SELECT code FROM referral_codes WHERE person_id = ?2)`,
    ),
    ...INVITED.map((table) =>
      ofPair(
        `DELETE FROM ${table} WHERE referred_person_id = ?2 AND ${UNSETTLED} AND ${invited(1, `NOT (${UNSETTLED})`)}`,
      ),
    ),
    ...INVITED.map((table) =>
      ofPair(`DELETE FROM ${table} WHERE referred_person_id = ?1 AND ${UNSETTLED} AND ${invited(2)}`),
    ),
    // Both settled: the one let go keeps its own, as the record of what was given for it.
    ...INVITED.map((table) =>
      ofPair(`UPDATE ${table} SET referred_person_id = ?2 WHERE referred_person_id = ?1 AND NOT ${invited(2)}`),
    ),
  ];
}
