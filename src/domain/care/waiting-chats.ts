// The chats waiting on us: each whose client wrote last, and which of them come first
// (docs/decisions/0388-every-message-in-the-chat.md). The inbox lists them, every console page counts them, and Care's
// phones ring for them (./message-alerts.ts).

import { addDays, indiaDateSql, indiaInstant } from "../../lib/india-time.ts";
import { accountNameSql } from "../../lib/instagram-account.ts";
import { goneNumberSql, hasNumberSql } from "../../lib/mobile.ts";
import { LIVE_VISIT_STATUSES } from "../../policy/account-deletion.ts";
import { REACHED_THEM } from "../../policy/leads.ts";
import type { PriorityFacts } from "../../policy/message-alerts.ts";
import { leadSql } from "../clients/leads.ts";
import { idWithinReach } from "../clients/places.ts";
import { AUTO_REPLY } from "./after-hours.ts";
import { FROM_APP } from "./chat-opened.ts";

/** A reply of ours in the chat `c` that went: no automatic answer is one. */
export const ourReply = (c: string): string =>
  `m.conversation_id = ${c}.id AND m.direction = 'out' AND m.author <> '${AUTO_REPLY}' AND COALESCE(m.delivery, 'sent') = 'sent'`;

/** When we last replied in the chat `c`; null where we never have. */
export const lastReplyAt = (c: string): string => `(SELECT MAX(m.sent_at) FROM chat_messages m WHERE ${ourReply(c)})`;

/** That the chat `c` waits on us: open, with no reply gone since its client last wrote. */
export const waitsOnUs = (c: string): string =>
  `(${c}.state = 'open' AND ${c}.last_inbound_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE ${ourReply(c)} AND m.sent_at >= ${c}.last_inbound_at))`;

const reachedThem = REACHED_THEM.map((outcome) => `'${outcome}'`).join(", ");

/** That the chat `c` closed because its client left the number it was on, which someone else has now (./chat-opened.ts). */
const offItsNumber = (c: string): string =>
  `${c}.mobile_e164 IN (SELECT ${goneNumberSql("released", "n.id")} FROM number_change_requests n WHERE n.state = 'confirmed')`;

/**
 * That what the client last wrote in the chat `c`, off its number since, has no answer: none of ours in any chat of
 * theirs, and none closed by hand. A chat they wrote in later asks in its place, and one whose words are archived asks
 * no more, nor one whose client has no number now to answer on.
 */
const keptItsQuestion = (c: string): string =>
  `(${offItsNumber(c)} AND ${c}.last_inbound_at IS NOT NULL AND ${c}.closed_by IS NULL
     AND EXISTS (SELECT 1 FROM people asker WHERE asker.id = ${c}.person_id AND ${hasNumberSql("asker.mobile_e164")})
     AND (${c}.archived_through IS NULL OR ${c}.archived_through < ${c}.last_inbound_at)
     AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE ${ourReply(c)} AND m.sent_at >= ${c}.last_inbound_at)
     AND NOT EXISTS (SELECT 1 FROM conversations o WHERE o.person_id = ${c}.person_id AND o.id <> ${c}.id
       AND (o.last_inbound_at > ${c}.last_inbound_at
         OR (o.closed_by IS NOT NULL AND o.closed_at >= ${c}.last_inbound_at)
         OR EXISTS (SELECT 1 FROM chat_messages m WHERE ${ourReply("o")} AND m.sent_at >= ${c}.last_inbound_at))))`;

/**
 * That the chat `c` is still owed an answer: it waits on us, or did when its client left its number, and no call logged
 * since they last wrote reached them. One nobody picked up, or to a wrong number, answers nothing.
 */
export const owedAnAnswer = (c: string): string =>
  `((${waitsOnUs(c)} OR ${keptItsQuestion(c)}) AND NOT EXISTS (SELECT 1 FROM lead_contacts lc
     WHERE lc.person_id = ${c}.person_id AND lc.at >= ${c}.last_inbound_at AND lc.outcome IN (${reachedThem})))`;

/** Where the chat `c` of the client `p` is answered, as columns: on the number they have now, once it is off its own. */
export const chatAnsweredOn = (c: string, p: string): string => {
  const mobile = `iif(${offItsNumber(c)}, ${p}.mobile_e164, ${c}.mobile_e164)`;
  return `${mobile} AS detail, json_object('mobile', ${mobile}, 'instagram', ${accountNameSql(c)},
    'number_left', json(iif(${offItsNumber(c)}, 'true', 'false'))) AS facts`;
};

const LIVE = LIVE_VISIT_STATUSES.map((status) => `'${status}'`).join(", ");

/**
 * What makes the chat `c` priority, as columns: whether they asked for a person, whether they reported a problem, and
 * the India dates of their live visits from the instant `from` up to `to`. Each is read since we last replied.
 */
export const priorityColumns = (c: string, from: string, to: string): string =>
  `(COALESCE(${c}.asked_for_person_at, '') >= ${c}.opened_at
     AND ${c}.asked_for_person_at > COALESCE(${lastReplyAt(c)}, '')) AS asked_for_person,
   EXISTS (SELECT 1 FROM chat_messages r WHERE r.conversation_id = ${c}.id AND r.direction = 'in'
     AND r.author = '${FROM_APP}' AND r.sent_at > COALESCE(${lastReplyAt(c)}, '')) AS problem,
   (SELECT group_concat(DISTINCT ${indiaDateSql("a.window_start")}) FROM appointments a
     WHERE a.person_id = ${c}.person_id AND a.deleted_at IS NULL AND a.status IN (${LIVE})
       AND a.window_start >= ${from} AND a.window_start < ${to}) AS visit_days`;

/** What priorityColumns reads for a chat. */
export interface PriorityRow {
  readonly asked_for_person: number | null;
  readonly problem: number;
  readonly visit_days: string | null;
}

export const priorityFacts = (row: PriorityRow): PriorityFacts => ({
  asked_for_person: row.asked_for_person === 1,
  problem: row.problem === 1,
  visit_days: row.visit_days?.split(",") ?? [],
});

/** The visits priority reads on an India date: from the day before, as a message may have come then, to tomorrow. */
export const visitBounds = (today: string): readonly [from: string, to: string] => [
  indiaInstant(addDays(today, -1), "00:00").toISOString(),
  indiaInstant(addDays(today, 2), "00:00").toISOString(),
];

/** A chat waiting on us, with what its ring and its place in the list are decided by. */
export interface WaitingChat extends PriorityFacts {
  readonly id: string;
  /** Null for a number we don't know. */
  readonly person_id: string | null;
  readonly name: string | null;
  readonly mobile: string;
  readonly waiting_since: string;
  readonly first_waiting_at: string;
  readonly rang_at: string | null;
  readonly rang_for: string | null;
  readonly everyone_rang_at: string | null;
  /** Whether its client is in one of the cities asked for. */
  readonly within: boolean;
  /** Their owner in Growth, by e-mail, where the client is a lead of theirs, who answers first; null for anyone else. */
  readonly lead_owner: string | null;
  /** One of our technicians', which Operations answer: never a priority, and it rings no phone of Care's. */
  readonly technician: boolean;
}

type WaitingRow = Omit<WaitingChat, keyof PriorityFacts | "first_waiting_at" | "within" | "technician"> &
  PriorityRow & { readonly first_waiting_at: string | null; readonly within: number; readonly technician: number };

/** A button pressed before they wrote asked nothing of us, Talk to us apart (./chat-opened.ts). */
const ASKED_OF_US = "COALESCE(f.menu, 'talk') = 'talk'";

const WAITING = `SELECT c.id, c.person_id, COALESCE(NULLIF(p.name, ''), c.instagram_name) AS name, c.mobile_e164 AS mobile, c.last_inbound_at AS waiting_since,
    (SELECT MIN(f.sent_at) FROM chat_messages f WHERE f.conversation_id = c.id AND f.direction = 'in' AND ${ASKED_OF_US}
       AND f.sent_at > COALESCE(${lastReplyAt("c")}, '') AND f.sent_at >= c.opened_at) AS first_waiting_at,
    c.rang_at, c.rang_for, c.everyone_rang_at, ${priorityColumns("c", "?1", "?2")},
    ${idWithinReach("client", "c.person_id", "?3")} AS within,
    (SELECT had.email FROM lead_owners had WHERE had.person_id = c.person_id AND ${leadSql("p")}) AS lead_owner,
    EXISTS (SELECT 1 FROM technicians t WHERE t.mobile_e164 = c.mobile_e164 AND t.active = 1) AS technician
  FROM conversations c LEFT JOIN people p ON p.id = c.person_id
  WHERE ${waitsOnUs("c")} ORDER BY c.last_inbound_at`;

/** Every chat waiting on us, the longest waiting first; `cities` marks those of clients there, every one where left out. */
export async function waitingChats(
  db: D1Database,
  { today, cities }: { readonly today: string; readonly cities?: readonly string[] | undefined },
): Promise<WaitingChat[]> {
  const { results } = await db
    .prepare(WAITING)
    .bind(...visitBounds(today), cities === undefined ? null : JSON.stringify(cities))
    .all<WaitingRow>();
  return results.map((row) => {
    const technician = row.technician === 1;
    const facts = technician ? { asked_for_person: false, problem: false, visit_days: [] } : priorityFacts(row);
    // A message filed a moment before its chat last opened is its first.
    const first = row.first_waiting_at ?? row.waiting_since;
    return { ...row, ...facts, first_waiting_at: first, within: row.within === 1, technician };
  });
}
