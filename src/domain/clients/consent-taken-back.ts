// Whether a consent refused was a yes taken back, which the console calls withdrawn, or a first no, which it does not.

/** The person's last word on a purpose before the moment `at`, of the row `no` of consents: 1, 0 or NULL. */
const wordBefore = (no: string, purpose: "contact" | "whatsapp_visits", at: string): string =>
  `(SELECT said.granted FROM consents said WHERE said.person_id = ${no}.person_id AND said.purpose = '${purpose}'
    AND said.created_at < ${at} ORDER BY said.created_at DESC, said.rowid DESC LIMIT 1)`;

/**
 * Whether `no`, a row of consents that refuses, takes back a yes, as SQL: one they gave to that purpose before, however far
 * back; or the one news of launches read as (../booking/city-waitlist.ts) until they first answered it, as they waited for a city, or
 * for a pincode, whose place keeps it.
 */
export const takesBackSql = (no: string): string => {
  const first = `(SELECT MIN(answer.created_at) FROM consents answer
    WHERE answer.person_id = ${no}.person_id AND answer.purpose = ${no}.purpose)`;
  const [contact, visits] = [wordBefore(no, "contact", first), wordBefore(no, "whatsapp_visits", first)];
  return `(EXISTS (SELECT 1 FROM consents yes WHERE yes.person_id = ${no}.person_id AND yes.purpose = ${no}.purpose
      AND yes.granted = 1 AND (yes.created_at, yes.rowid) < (${no}.created_at, ${no}.rowid))
    OR (${no}.purpose = 'whatsapp_launches' AND EXISTS (SELECT 1 FROM waitlist_entries joined
      WHERE joined.person_id = ${no}.person_id AND joined.pincode IS NOT NULL AND joined.launch_alert = 1
        AND joined.created_at <= ${first} AND (joined.alerted_at IS NULL OR joined.alerted_at >= ${first})))
    OR (${no}.purpose = 'whatsapp_launches' AND (${contact} = 1 OR ${visits} = 1) AND ${visits} IS NOT 0
      AND EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.person_id = ${no}.person_id AND w.pincode IS NULL
        AND w.created_at <= ${first} AND (w.alerted_at IS NULL OR w.alerted_at >= ${first}))
      AND NOT EXISTS (SELECT 1 FROM waitlist_entries unticked
        WHERE unticked.person_id = ${no}.person_id AND unticked.pincode IS NOT NULL AND unticked.launch_alert = 0)))`;
};
