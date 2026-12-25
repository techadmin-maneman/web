// How a lead reads, on the Leads page and on their own: when they were last in touch, when they are contacted next, and
// where they came from. Where they stand is in ../lib/lead-standing.ts, which Cohorts shares.

import type { BadgeTone } from "@maneman/ui/Badge";
import { plainDay } from "@maneman/web-kit/plain-date";
import { addDays, clockOf, indiaDate } from "@maneman/web-kit/dates";
import { areaWhole, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { channelNamed } from "@rules/policy/channels.ts";
import { leads as copy } from "../content/leads.ts";
import type { Lead } from "./leads-api.ts";

export const STEP_TONES: Readonly<Record<Lead["step"], BadgeTone>> = {
  new: "attention",
  trying: "attention",
  talking: "neutral",
  booked: "done",
  deciding: "neutral",
  lost: "neutral",
};

/** "Today", "Yesterday", "Tomorrow" or the day itself. */
function dayTold(day: string, today: string): string {
  if (day === today) return copy.days.today;
  if (day === addDays(today, -1)) return copy.days.yesterday;
  return day === addDays(today, 1) ? copy.days.tomorrow : keptWhole(plainDay(day));
}

/** A moment to come, or one gone: "Today, 11:00 am", "Wed 16 Dec, 11:00 am". */
const momentTold = (instant: string, today: string): string =>
  `${dayTold(indiaDate(instant), today)}, ${keptWhole(clockOf(instant))}`;

/** When they were last in touch: by the hour for today and yesterday, by the day before that. */
export function lastTold(instant: string, today: string): string {
  const day = indiaDate(instant);
  return day >= addDays(today, -1) ? momentTold(instant, today) : keptWhole(plainDay(day));
}

/** When they are contacted next: its moment, or the day alone for a patch's call, which is due all day. */
export const nextTold = (next: NonNullable<Lead["next"]>, today: string): string =>
  next.why === "patch_ending" || next.why === "patch_service_due"
    ? dayTold(indiaDate(next.at), today)
    : momentTold(next.at, today);

/** Why it is due, where nobody set the time; of one tried again, with why they were lost. */
export function whyNext({ next, was_lost: was }: Pick<Lead, "next" | "was_lost">): string | null {
  if (next === null || next.why === "follow_up") return null;
  return dotted(copy.why[next.why], next.why === "try_again" ? (was?.label ?? null) : null);
}

/** The channel that brought them. */
export const sourceWords = ({ channel }: Lead): string => channelNamed(channel);

/** The channel, with the campaign or the friend behind it. */
export const broughtBy = (lead: Lead): string =>
  dotted(sourceWords(lead), lead.brought_by === null ? null : areaWhole(lead.brought_by));
