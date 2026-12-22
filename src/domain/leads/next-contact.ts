// When a lead is contacted next, and why (docs/decisions/0413-leads-for-growth.md): the soonest of the follow-up set with
// their last contact, the call owed to one who left their details, the answer to a message they wrote, the call before
// a patch we did not supply ends, and the one once its service is past due. One with a visit booked waits for that, and one lost for the day they are tried again.

import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { clockOf, replyBy, type CareHours } from "../../policy/care-hours.ts";
import { callUpDay } from "../../policy/current-patch.ts";
import { firstContactBy, type LeadRules, type LeadStep } from "../../policy/leads.ts";

export const NEXT_REASONS = [
  "new",
  "again",
  "reply",
  "follow_up",
  "try_again",
  "patch_ending",
  "patch_service_due",
] as const;
type NextReason = (typeof NEXT_REASONS)[number];

export interface NextContact {
  readonly at: string;
  readonly why: NextReason;
  /** Whether the moment has passed; a call about their patch is due all day. */
  readonly late: boolean;
}

/** What a lead's next contact is worked out from. */
export interface ContactFacts {
  readonly step: LeadStep;
  readonly follow_up_at: string | null;
  readonly follow_up_why: "contact" | "try_again" | null;
  readonly follow_up_set_at: string | null;
  /** When they left their details, where they are owed a call none of us has made since (./lead-steps.ts). */
  readonly call_owed_since: string | null;
  /** When they last wrote, where that waits on us. */
  readonly waiting_since: string | null;
  /** The month the patch they wear ends, where we may call about it and nobody has closed that call. */
  readonly patch_ends: string | null;
  readonly patch_recorded_at: string | null;
  /** India's day its next service falls due, where we may call about it and know when it was last serviced. */
  readonly patch_service_due: string | null;
  /** When the last contact with them was logged. */
  readonly contacted_at: string | null;
  /** When one of us last wrote to them, read for one with a follow-up or `patch_service_due`. */
  readonly replied_at: string | null;
  /** When the last visit done began, read for one with `patch_service_due` alone. */
  readonly seen_at: string | null;
}

/** What it is worked out with: now, Care's hours, and the figures ops set. */
export interface ContactClock {
  readonly now: Date;
  readonly hours: CareHours;
  readonly rules: LeadRules;
  readonly patchCallDays: number;
  /** The days past a service's due day that its client is at risk, and the days lapsed after which they count as lost. */
  readonly atRiskAfterDue: number;
  readonly lostAfter: number;
}

/**
 * When they are called about the patch they wear, from Care's opening; null once a contact is logged after the call came
 * up, as its task goes then too (../ops/patch-tasks.ts).
 */
function patchCall(lead: ContactFacts, { hours, patchCallDays }: ContactClock): Date | null {
  if (lead.patch_ends === null || lead.patch_recorded_at === null) return null;
  const recorded = new Date(lead.patch_recorded_at);
  const day = callUpDay(lead.patch_ends, patchCallDays, indiaDate(recorded));
  const up = Math.max(recorded.getTime(), indiaInstant(day, "00:00").getTime());
  if (lead.contacted_at !== null && new Date(lead.contacted_at).getTime() >= up) return null;
  return indiaInstant(day, clockOf(hours.opens));
}

/**
 * When they are called about their patch's service, some days past due, from Care's opening; null once we have been in
 * touch since it came up, or they have lapsed long enough to count as lost, as its task goes then too.
 */
function serviceCall(lead: ContactFacts, { now, hours, atRiskAfterDue, lostAfter }: ContactClock): Date | null {
  if (lead.patch_service_due === null || lead.patch_recorded_at === null) return null;
  const from = addDays(lead.patch_service_due, atRiskAfterDue);
  if (addDays(from, 1 + lostAfter) <= indiaDate(now)) return null;
  const recorded = new Date(lead.patch_recorded_at);
  const up = Math.max(recorded.getTime(), indiaInstant(from, "00:00").getTime());
  if ([lead.contacted_at, lead.replied_at, lead.seen_at].some((at) => at !== null && new Date(at).getTime() >= up))
    return null;
  return indiaInstant(indiaDate(new Date(up)), clockOf(hours.opens));
}

/**
 * Whether one of us has written to them since the follow-up `at` fell due: from that day on, or today if it is later, and
 * never before it was set.
 */
function answered(at: string, { follow_up_set_at: setAt, replied_at: repliedAt }: ContactFacts, now: Date): boolean {
  if (repliedAt === null || indiaDate(new Date(at)) > indiaDate(now)) return false;
  const due = Math.min(new Date(at).getTime(), indiaInstant(indiaDate(now), "00:00").getTime());
  const from = setAt === null ? due : Math.max(due, new Date(setAt).getTime());
  return new Date(repliedAt).getTime() >= from;
}

const ABOUT_THEIR_PATCH: readonly NextReason[] = ["patch_ending", "patch_service_due"];

export function nextContact(lead: ContactFacts, clock: ContactClock): NextContact | null {
  if (lead.step === "booked" || lead.step === "lost") return null;
  const { now, hours } = clock;
  const asks: { at: Date; why: NextReason }[] = [];
  if (lead.follow_up_at !== null && !answered(lead.follow_up_at, lead, now))
    asks.push({ at: new Date(lead.follow_up_at), why: lead.follow_up_why === "try_again" ? "try_again" : "follow_up" });
  if (lead.call_owed_since !== null) {
    const at = firstContactBy(new Date(lead.call_owed_since), clock.rules, hours);
    asks.push({ at, why: lead.step === "new" ? "new" : "again" });
  }
  if (lead.waiting_since !== null) asks.push({ at: replyBy(new Date(lead.waiting_since), hours), why: "reply" });
  const patchDue = patchCall(lead, clock);
  if (patchDue !== null) asks.push({ at: patchDue, why: "patch_ending" });
  const serviceDue = serviceCall(lead, clock);
  // One thing asked of them at a time: a service past due waits behind anything else due by today.
  if (serviceDue !== null && !asks.some(({ at }) => indiaDate(at) <= indiaDate(now)))
    asks.push({ at: serviceDue, why: "patch_service_due" });
  const [next] = asks.sort((one, other) => one.at.getTime() - other.at.getTime());
  if (next === undefined) return null;
  const late = ABOUT_THEIR_PATCH.includes(next.why) ? indiaDate(next.at) < indiaDate(now) : next.at < now;
  return { at: next.at.toISOString(), why: next.why, late };
}

/** Whether a lead is to be contacted today, or was to be before. */
export const dueToday = (next: NextContact | null, now: Date): boolean =>
  next !== null && indiaDate(new Date(next.at)) <= indiaDate(now);
