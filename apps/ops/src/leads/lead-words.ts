// How a lead reads, on the Leads page and on their own: where they stand, when they were last in touch, when they are
// contacted next, and where they came from.

import type { BadgeTone } from "@maneman/ui/Badge";
import { addDays, fullDate, indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { areaWhole, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import type { VisitType } from "@rules/config/visit-types.ts";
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

/** A lead's step and the kind of their next visit, all that says where they stand. */
interface StandsAt {
  readonly step: Lead["step"];
  readonly visit: (Partial<NonNullable<Lead["visit"]>> & { readonly type: VisitType }) | null;
}

/** Where they stand, one with a visit booked by the visit. */
export function stepWords({ step, visit }: StandsAt): string {
  if (step !== "booked" || visit === null) return copy.steps[step];
  if (visit.type === "consultation" || visit.type === "first_fit") return copy.booked[visit.type];
  return copy.booked.other;
}

/** How far off a day is, either way, before it needs its year to be told from the next one's. */
const SAME_YEAR_DAYS = 300;

/** "Sat 12 Dec", or "12 Dec 2025" where that could be another year's. */
export const dayNear = (day: string, today: string): string =>
  keptWhole(
    day > addDays(today, -SAME_YEAR_DAYS) && day < addDays(today, SAME_YEAR_DAYS) ? shortDate(day) : fullDate(day),
  );

/** "Today", "Yesterday", "Tomorrow" or the day itself. */
function dayTold(day: string, today: string): string {
  if (day === today) return copy.days.today;
  if (day === addDays(today, -1)) return copy.days.yesterday;
  return day === addDays(today, 1) ? copy.days.tomorrow : dayNear(day, today);
}

/** A moment to come, or one gone: "Today, 11 am", "Wed 16 Dec, 11 am". */
const momentTold = (instant: string, today: string): string =>
  `${dayTold(indiaDate(instant), today)}, ${keptWhole(indiaClock(instant))}`;

/** When they were last in touch: by the hour for today and yesterday, by the day before that. */
export function lastTold(instant: string, today: string): string {
  const day = indiaDate(instant);
  return day >= addDays(today, -1) ? momentTold(instant, today) : dayNear(day, today);
}

/** A contact as the Leads list has it, or as a cohort's does, which counts its own message as one. */
type LastContact = Omit<NonNullable<Lead["last"]>, "kind"> & {
  readonly kind: NonNullable<Lead["last"]>["kind"] | "messaged";
};

/** What the last contact came to: "Call, no answer", "Spoke to them", "They wrote". */
export function lastWords(last: LastContact): string {
  if (last.kind === "wrote") return copy.wrote;
  if (last.kind === "messaged") return copy.messaged;
  if (last.way === null || last.outcome === null) return copy.replied;
  if (last.outcome === "spoke") return copy.log.outcomes.spoke;
  return `${copy.log.ways[last.way]}, ${copy.log.after[last.outcome]}`;
}

/** When they are contacted next: its moment, or the day alone for a patch's call, which is due all day. */
export const nextTold = (next: NonNullable<Lead["next"]>, today: string): string =>
  next.why === "patch_ending" ? dayTold(indiaDate(next.at), today) : momentTold(next.at, today);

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
