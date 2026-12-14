// Care told of the messages waiting on us (docs/decisions/0388-every-message-in-the-chat.md): the banner on every console
// page, the count beside Messages, and the phones that ring, each minute, for what src/policy/message-alerts.ts says is
// due. Those on shift are told first; none of them with a phone to ring, or no reply in 15 minutes, and all of Care and
// the admins are. A lead's chat rings their owner in Growth first, as they answer it
// (docs/decisions/0413-leads-for-growth.md), then goes the same way. A push says why a chat waits and for how long, never
// whose it is.

import type { CallBudget } from "../../lib/call-budget.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { replyBy, type CareHours } from "../../policy/care-hours.ts";
import { everyoneIsTold, priorityOn, ringDue, type PriorityReason } from "../../policy/message-alerts.ts";
import type { Push, PushKeys } from "../../providers/web-push.ts";
import { onGrowthTeam } from "../clients/leads.ts";
import { onCareTeam } from "./care-people.ts";
import { waitingChats, type WaitingChat } from "./waiting-chats.ts";

/**
 * How long a push waits for a phone that is off: a priority one until the chat rings again, so a phone turned on hears
 * of each chat once, and not of one answered since; any other, which may not ring again, an hour.
 */
const pushWaits = (ring: DueChat["ring"], hours: CareHours): number =>
  (ring.reason === null ? 60 : hours.lead_alert) * 60;

/** The outside calls the rings may take of a cron run's 40 (src/scheduled/schedule.ts): the jobs after them have the rest. */
const RING_CALLS = 20;

/** The phones one person's alerts go to: their newest. */
const PHONES_EACH = 3;

/** That the staff member at `email` is an admin everywhere, whom Care's messages reach once those on shift have not answered. */
const isAdmin = (email: string): string =>
  `EXISTS (SELECT 1 FROM staff_roles held WHERE held.email = ${email} AND held.role = 'admin' AND held.geography = 'national')`;

/** Whether any message may reach them: on the Care team, or an admin. */
const ANY_REACHES = `(${onCareTeam("s.email")} OR ${isAdmin("s.email")})`;
/** Everyone a message may reach: active, and so; or in Growth, whom their own leads' do. */
const TOLD = `s.active = 1 AND (${ANY_REACHES} OR ${onGrowthTeam("s.email")})`;
const ON_SHIFT = `(s.on_shift_since IS NOT NULL AND ${onCareTeam("s.email")})`;

/**
 * This phone takes the person's alerts, a phone someone else used before theirs now, and their oldest past three let
 * go; false where they are not on the Staff list.
 */
export async function keepStaffPhone(
  db: D1Database,
  {
    email,
    endpoint,
    keys,
    now,
  }: { readonly email: string; readonly endpoint: string; readonly keys: PushKeys; readonly now: Date },
): Promise<boolean> {
  const [kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO staff_push_subscriptions (endpoint, email, subscribed_at, p256dh, auth)
         SELECT ?1, email, ?3, ?4, ?5 FROM staff WHERE email = ?2
         ON CONFLICT (endpoint) DO UPDATE SET email = excluded.email, subscribed_at = excluded.subscribed_at,
           p256dh = excluded.p256dh, auth = excluded.auth`,
      )
      .bind(endpoint, email, now.toISOString(), keys.p256dh, keys.auth),
    db
      .prepare(
        `DELETE FROM staff_push_subscriptions WHERE email = ?1 AND endpoint NOT IN (
           SELECT endpoint FROM staff_push_subscriptions WHERE email = ?1 ORDER BY subscribed_at DESC, rowid DESC LIMIT ?2)`,
      )
      .bind(email, PHONES_EACH),
  ]);
  return (kept?.meta.changes ?? 0) > 0;
}

/** This phone takes the person's alerts no more; one that took none, or is someone else's by now, is left as it is. */
export async function dropStaffPhone(
  db: D1Database,
  { email, endpoint }: { readonly email: string; readonly endpoint: string },
): Promise<void> {
  await db
    .prepare("DELETE FROM staff_push_subscriptions WHERE endpoint = ?1 AND email = ?2")
    .bind(endpoint, email)
    .run();
}

/** A priority chat, as the banner names it. */
interface PriorityChat {
  readonly conversation_id: string;
  readonly name: string | null;
  readonly mobile: string;
  readonly reason: PriorityReason;
  readonly since: string;
}

export interface MessagesWaiting {
  /** Whether messages ring this person's phones: they are on the Care team, an admin, or in Growth. */
  readonly rings: boolean;
  /** The priority chats they are told of now, the longest waiting first. */
  readonly priority: PriorityChat[];
  /** How many chats wait on us in the cities asked for. */
  readonly waiting: number;
  /** Whether one of those is a priority, or past its reply time. */
  readonly urgent: boolean;
}

/** What one person's console says of the messages waiting on us. */
export async function messagesWaiting(
  db: D1Database,
  asked: {
    readonly me: string;
    readonly cities?: readonly string[] | undefined;
    readonly now: Date;
    readonly hours: CareHours;
  },
): Promise<MessagesWaiting> {
  const { me, cities, now, hours } = asked;
  const today = indiaDate(now);
  const [chats, mine] = await Promise.all([
    waitingChats(db, { today, cities }),
    db
      .prepare(
        `SELECT (SELECT ${ON_SHIFT} FROM staff s WHERE s.email = ?1 AND ${TOLD}) AS on_shift,
           (SELECT ${ANY_REACHES} FROM staff s WHERE s.email = ?1 AND s.active = 1) AS any_reaches,
           EXISTS (SELECT 1 FROM staff s CROSS JOIN staff_push_subscriptions p ON p.email = s.email
             WHERE s.active = 1 AND ${ON_SHIFT}) AS anyone_rung,
           (SELECT json_group_array(DISTINCT s.email) FROM staff s CROSS JOIN staff_push_subscriptions p
              ON p.email = s.email WHERE s.active = 1 AND ${onGrowthTeam("s.email")}) AS growth_rung`,
      )
      .bind(me)
      .first<{ on_shift: number | null; any_reaches: number | null; anyone_rung: number; growth_rung: string }>(),
  ]);
  const rings = mine !== null && mine.on_shift !== null;
  const growthRung = new Set(JSON.parse(mine?.growth_rung ?? "[]") as string[]);
  // A lead's is their owner's first; anyone else is told of it once it rings everyone, or where no phone of theirs does.
  const told = (chat: WaitingChat) => {
    if (!rings) return false;
    if (chat.lead_owner === me) return true;
    if (mine.any_reaches !== 1) return false;
    if (everyoneIsTold(chat, true, now, hours)) return true;
    if (chat.lead_owner !== null && growthRung.has(chat.lead_owner)) return false;
    return mine.on_shift === 1 || mine.anyone_rung === 0;
  };
  const priority = chats.flatMap((chat): PriorityChat[] => {
    const reason = priorityOn(today, chat);
    if (reason === null || !told(chat)) return [];
    return [{ conversation_id: chat.id, name: chat.name, mobile: chat.mobile, reason, since: chat.waiting_since }];
  });
  const within = chats.filter((chat) => chat.within);
  const late = (chat: WaitingChat) => replyBy(new Date(chat.waiting_since), hours) <= now;
  return {
    rings,
    priority,
    waiting: within.length,
    urgent: within.some((chat) => priorityOn(today, chat) !== null || late(chat)),
  };
}

interface Phone {
  readonly email: string;
  /** Whether any message may ring it, not their own leads' alone. */
  readonly any_reaches: number;
  readonly endpoint: string;
  readonly p256dh: string | null;
  readonly auth: string | null;
  readonly on_shift: number;
}

interface Alerting {
  readonly push: Push;
  readonly budget: CallBudget;
  readonly now: Date;
  readonly hours: CareHours;
}

/** A chat and the ring it is due. */
type DueChat = WaitingChat & { readonly ring: NonNullable<ReturnType<typeof ringDue>> };

/** What a push says, for the console's service worker to put in words: never whose chat it is. */
const pushWords = ({ id, ring, waiting_since: since }: DueChat, now: Date): string =>
  JSON.stringify({ chat: id, reason: ring.reason, waited: Math.floor((now.getTime() - Date.parse(since)) / 60_000) });

/**
 * A chat's turn to ring: one no phone has rung for yet, priority first and the longest waiting; then one ringing again,
 * the longest since it last did.
 */
const turnOf = ({ ring, rang_for: heard, rang_at: last, waiting_since: since }: DueChat): string => {
  if (heard === since) return `3 ${last ?? ""}`;
  return `${ring.reason === null ? "2" : "1"} ${since}`;
};

/**
 * Rings the phones for the chats due it, in turn; the number of pushes sent. A phone the push service says is gone is
 * forgotten, and one it did not answer for is left alone till the next minute. A chat no push went for, the calls run
 * out or the push service down, is due again then.
 */
export async function ringForMessages(db: D1Database, { push, budget, now, hours }: Alerting): Promise<number> {
  // The phones first, from the few rows of the two teams: with none taking alerts, no chat is read. In the order they
  // ring: those on shift, and each person's newest before anyone's second.
  const { results: phones } = await db
    .prepare(
      `SELECT s.email, p.endpoint, p.p256dh, p.auth, ${ON_SHIFT} AS on_shift, ${ANY_REACHES} AS any_reaches
       FROM staff s CROSS JOIN staff_push_subscriptions p ON p.email = s.email WHERE ${TOLD}
       ORDER BY on_shift DESC, ROW_NUMBER() OVER (PARTITION BY p.email ORDER BY p.subscribed_at DESC), p.email`,
    )
    .all<Phone>();
  if (phones.length === 0) return 0;
  const onShift = phones.filter((phone) => phone.on_shift === 1);
  /** Whose phones a chat rings: the lead's owner's and those on shift, in turn; everyone's once it is due them. */
  const ringsFor = (chat: DueChat): { readonly to: Phone[]; readonly everyone: boolean } => {
    const owners = phones.filter((phone) => phone.email === chat.lead_owner);
    if (!chat.ring.everyone && owners.length > 0) return { to: owners, everyone: false };
    if (!chat.ring.everyone && onShift.length > 0) return { to: onShift, everyone: false };
    const others = phones.filter((phone) => phone.any_reaches === 1 && phone.email !== chat.lead_owner);
    return { to: [...owners, ...others], everyone: true };
  };
  const due = (await waitingChats(db, { today: indiaDate(now) }))
    .filter((chat) => !chat.technician)
    .flatMap((chat): DueChat[] => {
      const ring = ringDue(chat, now, hours);
      return ring === null ? [] : [{ ...chat, ring }];
    })
    .sort((one, other) => turnOf(one).localeCompare(turnOf(other)));
  const gone = new Set<string>();
  const silent = new Set<string>();
  const writes: D1PreparedStatement[] = [];
  let sent = 0;
  let left = RING_CALLS;
  for (const chat of due) {
    const { to: ringing, everyone } = ringsFor(chat);
    const to = ringing.filter((phone) => !silent.has(phone.endpoint)).slice(0, RING_CALLS);
    if (to.length === 0) continue;
    if (to.length > left || !budget.spend(to.length)) break;
    left -= to.length;
    const answers = await Promise.all(
      to.map(async (phone) => {
        const answer = await push(phone.endpoint, pushWaits(chat.ring, hours), {
          keys: keysOf(phone),
          text: pushWords(chat, now),
        });
        if (answer === "gone") gone.add(phone.endpoint);
        if (answer !== "sent") silent.add(phone.endpoint);
        return answer;
      }),
    );
    const heard = answers.filter((answer) => answer === "sent").length;
    if (heard === 0) continue;
    sent += heard;
    writes.push(rang(db, chat, everyone, now));
  }
  writes.push(
    ...[...gone].map((endpoint) =>
      db.prepare("DELETE FROM staff_push_subscriptions WHERE endpoint = ?1").bind(endpoint),
    ),
  );
  if (writes.length > 0) await db.batch(writes);
  return sent;
}

const keysOf = ({ p256dh, auth }: Phone): PushKeys | null =>
  p256dh === null || auth === null ? null : { p256dh, auth };

/** Keeps that a chat rang, for which message, and to whom. */
const rang = (db: D1Database, chat: DueChat, everyone: boolean, now: Date): D1PreparedStatement =>
  db
    .prepare(
      "UPDATE conversations SET rang_at = ?2, rang_for = ?3, everyone_rang_at = COALESCE(?4, everyone_rang_at) WHERE id = ?1",
    )
    .bind(chat.id, now.toISOString(), chat.waiting_since, everyone ? now.toISOString() : null);
