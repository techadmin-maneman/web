// When a message waiting on us rings Care's phones (docs/decisions/0388-every-message-in-the-chat.md): each once; and a
// priority one again, every few minutes ops set, until it is answered. Those on shift first, then everyone.

import { DAY_MS, MINUTE_MS } from "../lib/durations.ts";
import { addDays, indiaDate } from "../lib/india-time.ts";
import { careIsOn, careMinutesBetween, type CareHours } from "./care-hours.ts";

/** Why a chat waiting on us comes first, the one named where several hold first. */
export const PRIORITY_REASONS = ["asked_for_person", "problem", "visit_today", "visit_tomorrow"] as const;
export type PriorityReason = (typeof PRIORITY_REASONS)[number];

/** How long those on shift have to answer before everyone is told. */
const EVERYONE_AFTER_MINUTES = 15;

/** A chat whose client wrote longer ago rings no phone: WhatsApp no longer lets a reply through. */
const RINGS_FOR_MS = DAY_MS;

/** The cron's minute comes a little early or late: a ring due within half of it is due. */
const EARLY_MS = MINUTE_MS / 2;

/** What makes a chat waiting on us priority, as the database has it. */
export interface PriorityFacts {
  readonly asked_for_person: boolean;
  /** A problem reported, or added to, in the app since we last wrote. */
  readonly problem: boolean;
  /** The India dates of their live visits. */
  readonly visit_days: readonly string[];
}

/** Why a chat waiting on us comes first on an India date; null where it does not. */
export function priorityOn(day: string, facts: PriorityFacts): PriorityReason | null {
  if (facts.asked_for_person) return "asked_for_person";
  if (facts.problem) return "problem";
  if (facts.visit_days.includes(day)) return "visit_today";
  return facts.visit_days.includes(addDays(day, 1)) ? "visit_tomorrow" : null;
}

/** A chat waiting on us, as its ring is decided. */
export interface WaitingForRing extends PriorityFacts {
  /** The client's latest message, and their first since we last wrote. */
  readonly waiting_since: string;
  readonly first_waiting_at: string;
  readonly rang_at: string | null;
  /** The message it last rang for, by when it came. */
  readonly rang_for: string | null;
  readonly everyone_rang_at: string | null;
}

/**
 * Why a chat rings as a priority now. Outside Care's hours a visit counts only if it did when they wrote, so midnight
 * makes none of the day's chats ring.
 */
export function priorityNow(chat: WaitingForRing, now: Date, hours: CareHours): PriorityReason | null {
  const reason = priorityOn(indiaDate(now), chat);
  if (reason === null || careIsOn(now, hours)) return reason;
  return priorityOn(indiaDate(new Date(chat.waiting_since)), chat) === null ? null : reason;
}

/** Whether a chat has waited long enough for everyone to be told; one that is no priority waits in Care's hours. */
export function everyoneIsTold(
  chat: Pick<WaitingForRing, "first_waiting_at">,
  priority: boolean,
  now: Date,
  hours: CareHours,
): boolean {
  const from = new Date(chat.first_waiting_at);
  const waited = priority ? (now.getTime() - from.getTime()) / MINUTE_MS : careMinutesBetween(from, now, hours);
  return waited >= EVERYONE_AFTER_MINUTES;
}

/** A chat's ring due now: as a priority or not, and to everyone or those on shift. */
interface Ring {
  readonly reason: PriorityReason | null;
  readonly everyone: boolean;
}

/** The ring a chat is due now; null where it is due none. */
export function ringDue(chat: WaitingForRing, now: Date, hours: CareHours): Ring | null {
  if (now.getTime() - Date.parse(chat.waiting_since) > RINGS_FOR_MS) return null;
  const reason = priorityNow(chat, now, hours);
  if (reason === null && !careIsOn(now, hours)) return null;
  const everyone = everyoneIsTold(chat, reason !== null, now, hours);
  const unheard = chat.rang_for !== chat.waiting_since;
  const passedOn = everyone && (chat.everyone_rang_at ?? "") < chat.first_waiting_at;
  const again =
    reason !== null &&
    chat.rang_at !== null &&
    now.getTime() - Date.parse(chat.rang_at) >= hours.lead_alert * MINUTE_MS - EARLY_MS;
  return unheard || passedOn || again ? { reason, everyone } : null;
}
