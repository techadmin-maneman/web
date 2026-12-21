-- Migration number: 0305
-- contract: docs/decisions/0419-a-number-not-checked.md
-- Sign-ins before a code was kept on the lead go there from the sessions still held: the earliest client session since
-- the number last changed, on the last lead, where none says so already; erased records and given-up numbers left out.
-- backfill: one UPDATE of leads, reading sessions by subject and number changes by person: a few thousand rows.

WITH proved AS (
  SELECT s.subject_id AS person_id, MIN(s.created_at) AS at
  FROM sessions s JOIN people p ON p.id = s.subject_id
  WHERE s.subject_kind = 'client' AND p.erased_at IS NULL AND p.mobile_e164 LIKE '+%'
    AND NOT EXISTS (SELECT 1 FROM number_change_requests c
                    WHERE c.person_id = s.subject_id AND c.state = 'confirmed' AND c.decided_at > s.created_at)
  GROUP BY s.subject_id
)
UPDATE leads SET number_proved_at = (SELECT proved.at FROM proved WHERE proved.person_id = leads.person_id)
WHERE leads.person_id IN (SELECT person_id FROM proved)
  AND leads.id = (SELECT l.id FROM leads l WHERE l.person_id = leads.person_id ORDER BY l.created_at DESC, l.id DESC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM leads said WHERE said.person_id = leads.person_id AND said.number_proved_at IS NOT NULL);
