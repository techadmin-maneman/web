// The Timeline's lines of the follow-up and the talk (./timeline.ts): contacts logged, follow-ups set, how they reached
// us, the campaign link staff tagged them to, when they were marked lost and reopened, and their chats, a line a day.

import { indiaDateSql } from "../../lib/india-time.ts";
import { onInstagramSql } from "../../lib/instagram-account.ts";
import { recordsOfSql } from "../../lib/second-numbers.ts";
import type { ChannelCode } from "../../policy/channels.ts";
import type { ContactOutcome, ContactWay } from "../../policy/leads.ts";
import { AUTO_REPLY } from "../care/after-hours.ts";
import { leadLostReasons } from "../leads/lost-words.ts";
import { CLIENT, type LeadSource, newest, NO_STAGE, rowsOf, staff, type TimelineLine } from "./lines.ts";

/** An audit entry stays with the record it was made on, merged since or not. */
const THEIRS = recordsOfSql("?1");

const CONTACTS = `SELECT id, at, way, outcome, note, logged_by FROM lead_contacts WHERE person_id = ?1 ${newest("at")}`;

interface ContactRow {
  readonly id: string;
  readonly at: string;
  readonly way: ContactWay;
  readonly outcome: ContactOutcome;
  readonly note: string | null;
  readonly logged_by: string;
}

/** Each follow-up set with a contact, from the log, and the one that stands, which alone may have been set by itself. */
const FOLLOW_UPS = `SELECT 'set-' || a.id AS id, a.at, a.actor AS "by", json_extract(a.detail, '$.follow_up_at') AS due
    FROM audit_log a
   WHERE a.subject_kind = 'person' AND a.subject_id IN ${THEIRS} AND a.action = 'lead.contact'
     AND json_extract(a.detail, '$.follow_up') = 1
     AND NOT EXISTS (SELECT 1 FROM lead_follow_ups f WHERE f.person_id = ?1 AND f.set_at = a.at)
  UNION ALL
  SELECT 'stands', f.set_at, f.set_by, f.at FROM lead_follow_ups f WHERE f.person_id = ?1
  ${newest("2")}`;

/** Not a lead their own call to us made: the call's line says so (./call-lines.ts). */
const REACHED_US = `SELECT l.id, l.created_at AS at, l.source, h.channel,
    COALESCE((SELECT k.name FROM campaign_links k WHERE k.id = h.link_id), h.utm_campaign, l.utm_campaign) AS campaign
  FROM leads l LEFT JOIN touches h ON h.id = l.touch_id WHERE l.person_id = ?1
   AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = l.id) ${newest("l.created_at")}`;

interface ReachedRow {
  readonly id: string;
  readonly at: string;
  readonly source: LeadSource | null;
  readonly channel: ChannelCode | null;
  readonly campaign: string | null;
}

/** Tagged to a campaign link and the tag taken off (docs/decisions/0421-one-campaign-link-a-person.md), from the log. */
const TAGGED = `SELECT a.id, a.at, a.action, a.actor AS "by",
    (SELECT k.name FROM campaign_links k WHERE k.id = json_extract(a.detail, '$.link_id')) AS campaign
  FROM audit_log a WHERE a.subject_kind = 'person' AND a.subject_id IN ${THEIRS}
   AND a.action IN ('client.link_tag', 'client.link_untag') ${newest("a.at")}`;

interface TaggedRow {
  readonly id: number;
  readonly at: string;
  readonly action: "client.link_tag" | "client.link_untag";
  readonly by: string;
  readonly campaign: string | null;
}

/** Marked lost and reopened, from the log; the loss that stands keeps the client's own words too. */
const LOST = `SELECT a.id, a.at, a.action, a.actor AS "by", json_extract(a.detail, '$.lost_reason') AS reason,
    (SELECT p.lost_objection FROM person_attribution p WHERE p.person_id = ?1 AND p.lost_at = a.at) AS objection
  FROM audit_log a WHERE a.subject_kind = 'person' AND a.subject_id IN ${THEIRS}
   AND a.action IN ('client.lost', 'client.lost_taken_back') ${newest("a.at")}`;

interface LostRow {
  readonly id: number;
  readonly at: string;
  readonly action: "client.lost" | "client.lost_taken_back";
  readonly by: string;
  readonly reason: string | null;
  readonly objection: string | null;
}

/**
 * Each India day of each chat, with its last message. SQLite gives the other columns of the row MAX picks. The buttons
 * they pressed and our automatic messages are in the chat, not here.
 */
const CHATS = `SELECT c.id || ' ' || ${indiaDateSql("m.sent_at")} AS id, MAX(m.sent_at) AS at, COUNT(*) AS messages,
    iif(${onInstagramSql("c.mobile_e164")}, 'instagram', 'whatsapp') AS "on", m.direction, m.author, m.text
  FROM conversations c JOIN chat_messages m ON m.conversation_id = c.id
  WHERE c.person_id = ?1 AND m.menu IS NULL AND m.direction <> 'note'
    AND (m.direction = 'in' OR m.author NOT IN ('system', '${AUTO_REPLY}'))
  GROUP BY 1 ${newest("2")}`;

interface ChatRow {
  readonly id: string;
  readonly at: string;
  readonly messages: number;
  readonly on: "whatsapp" | "instagram";
  readonly direction: "in" | "out";
  readonly author: string;
  readonly text: string | null;
}

const CHAT_NOTES = `SELECT m.id, m.sent_at AS at, m.author, m.text FROM conversations c
  JOIN chat_messages m ON m.conversation_id = c.id
  WHERE c.person_id = ?1 AND m.direction = 'note' AND m.text IS NOT NULL ${newest("m.sent_at")}`;

export async function contactLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const [contacts, followUps] = await Promise.all([
    rowsOf<ContactRow>(db, CONTACTS, personId),
    rowsOf<{ id: string; at: string; by: string; due: string | null }>(db, FOLLOW_UPS, personId),
  ]);
  return [
    ...contacts.map(({ id, at, way, outcome, note, logged_by }) => {
      return { id, at, by: staff(logged_by), kind: "contact" as const, way, outcome, text: note };
    }),
    ...followUps.map(({ id, at, by, due }) => ({ id, at, by: staff(by), kind: "follow_up" as const, due })),
  ];
}

/** How they reached us, and each time they were tagged to a link, marked lost or reopened. */
export async function stageLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const [reached, tagged, lost, reasons] = await Promise.all([
    rowsOf<ReachedRow>(db, REACHED_US, personId),
    rowsOf<TaggedRow>(db, TAGGED, personId),
    rowsOf<LostRow>(db, LOST, personId),
    leadLostReasons(db),
  ]);
  const stage = { ...NO_STAGE, kind: "stage" as const };
  return [
    ...lost.map(({ id, at, by, action, reason, objection }) => ({
      ...{ ...stage, id: `lost ${String(id)}`, at, by: staff(by), text: objection },
      event: action === "client.lost" ? ("lost" as const) : ("reopened" as const),
      reason: reason === null ? null : (reasons.words.get(reason) ?? null),
    })),
    ...tagged.map(({ id, at, by, action, campaign }) => ({
      ...{ ...stage, id: `tag ${String(id)}`, at, by: staff(by), campaign },
      event: action === "client.link_tag" ? ("tagged" as const) : ("untagged" as const),
    })),
    ...reached.map((row) => ({ ...stage, ...row, by: CLIENT, event: "reached_us" as const })),
  ];
}

export async function chatLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const chats = await rowsOf<ChatRow>(db, CHATS, personId);
  return chats.map(({ id, at, messages, on, direction, author, text }) => ({
    ...{ id, at, kind: "chat" as const, on, messages, text },
    by: direction === "in" ? CLIENT : staff(author),
  }));
}

export async function chatNoteLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const notes = await rowsOf<{ id: string; at: string; author: string; text: string }>(db, CHAT_NOTES, personId);
  return notes.map(({ id, at, author, text }) => {
    return { id, at, by: staff(author), kind: "note" as const, in_chat: true, text };
  });
}
