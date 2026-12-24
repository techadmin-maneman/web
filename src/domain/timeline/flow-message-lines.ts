// The Timeline's lines of the messages our flows sent (docs/decisions/0439-the-flow-engine.md), each as it went. One
// still waiting has told them nothing yet, and one WhatsApp refused is Care's task.

import { newest, NOBODY, rowsOf, type TimelineLine } from "./lines.ts";

const MESSAGES = `SELECT m.id, m.sent_at AS at, m.kind AS message, f.name AS flow, m.text,
    (SELECT own.name FROM message_wordings w JOIN flow_messages own ON own.id = w.message WHERE w.name = m.template_version) AS called
  FROM outbound_messages m JOIN flow_runs r ON r.id = m.flow_run_id JOIN flows f ON f.id = r.flow_id
  WHERE m.person_id = ?1 AND m.state = 'sent' AND m.sent_at IS NOT NULL ${newest("m.sent_at")}`;

interface MessageRow {
  readonly id: string;
  readonly at: string;
  readonly message: string;
  readonly called: string | null;
  readonly flow: string;
  readonly text: string | null;
}

export async function flowMessageLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const messages = await rowsOf<MessageRow>(db, MESSAGES, personId);
  return messages.map((row) => ({ ...row, by: NOBODY, kind: "message" as const }));
}
