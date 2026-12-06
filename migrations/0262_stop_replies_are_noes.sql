-- Migration number: 0262
-- A STOP reply received before ADR 0367 (4), from a client who had said nothing on a WhatsApp purpose, recorded nothing:
-- this records their no, dated at their first, and its audit entry, as src/domain/messages/stop-messages.ts does now. It
-- finds the replies isStopReply does (src/policy/consents.ts; test/node/database/migration-0262.test.ts).
-- backfill: one read of the inbound chat messages; two consents and two audit entries for each client found, a handful.

INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, ip_hash, source)
WITH replies AS (
  SELECT c.person_id, m.sent_at, UPPER(m.text) AS said
  FROM chat_messages m
  JOIN conversations c ON c.id = m.conversation_id
  JOIN people p ON p.id = c.person_id
  WHERE m.direction = 'in' AND m.text IS NOT NULL AND p.erased_at IS NULL
),
stops AS (
  SELECT person_id, MIN(sent_at) AS said_at
  FROM replies
  WHERE (LENGTH(said) - LENGTH(REPLACE(said, 'STOP', '')) = 4
         AND REPLACE(said, 'STOP', '') NOT GLOB '*[A-Z]*')
     OR (LENGTH(said) - LENGTH(REPLACE(said, 'STOP', '')) = 4
         AND LENGTH(said) - LENGTH(REPLACE(said, 'ALL', '')) = 3
         AND INSTR(said, 'ALL') > INSTR(said, 'STOP') + 4
         AND REPLACE(REPLACE(said, 'STOP', ''), 'ALL', '') NOT GLOB '*[A-Z]*')
     OR (LENGTH(said) - LENGTH(REPLACE(said, 'UNSUBSCRIBE', '')) = 11
         AND REPLACE(said, 'UNSUBSCRIBE', '') NOT GLOB '*[A-Z]*')
  GROUP BY person_id
),
purposes (purpose) AS (VALUES ('whatsapp_visits'), ('whatsapp_launches'))
SELECT 'stop-0262-' || w.purpose || '-' || s.person_id, s.person_id, w.purpose, 'withdrawal', 0, s.said_at, NULL,
  'whatsapp_stop'
FROM stops s CROSS JOIN purposes w
WHERE NOT EXISTS (SELECT 1 FROM consents k WHERE k.person_id = s.person_id AND k.purpose = w.purpose);

INSERT INTO audit_log (at, surface, actor_kind, actor, action, subject_kind, subject_id, request_id, detail)
SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'public', 'client', k.person_id, 'consent.switch', NULL, NULL, NULL,
  json_object('purpose', k.purpose, 'granted', json('false'), 'source', 'whatsapp_stop')
FROM consents k
WHERE k.id GLOB 'stop-0262-*'
ORDER BY k.person_id, k.purpose;
