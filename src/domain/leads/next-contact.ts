// When a lead is contacted next, and why (docs/decisions/0413-leads-for-growth.md): the soonest of the follow-up set with
// their last contact, the call owed to one who left their details, the answer to a message they wrote, and the call before
// a patch we did not supply ends. One with a visit booked waits for that, and one lost for the day they are tried again.

import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { clockOf, replyBy, type CareHours } from "../../policy/care-hours.ts";
import { callUpDay } from "../../policy/current-patch.ts";
import { firstContactBy, type LeadRules, type LeadStep } from "../../policy/leads.ts";

export const NEXT_REASONS = ["new", "again", "reply", "follow_up", "try_again", "patch_ending"] as const;
type NextReason = (typeof NEXT_REASONS)[number];

export interface NextContact {
  readonly at: string;
  readonly why: NextReason;
  /** Whether the moment has passed; a patch's call is due all day. */
  readonly late: boolean;
}

/** What a lead's next contact is worked out from. */
export interface ContactFacts {
  readonly step: LeadStep;
  readonly follow_up_at: string | null;
  readonly follow_up_why: "contact" | "try_again" | null;
  /** When they left their details, where they are owed a call none of us has made since (./lead-steps.ts). */
  readonly call_owed_since: string | null;
  /** When they last wrote, where that waits on us. */
  readonly waiting_since: string | null;
  /** The month the patch they wear ends, where we may call about it and nobody has closed that call. */
  readonly patch_ends: string | null;
  readonly patch_recorded_at: string | null;
  /** When the last contact with them was logged. */
  readonly contacted_at: string | null;
}

/** What it is worked out with: now, Care's hours, and the figures ops set. */
export interface ContactClock {
  readonly now: Date;
  readonly hours: CareHours;
  readonly rules: LeadRules;
  readonly patchCallDays: number;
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

export function nextContact(lead: ContactFacts, clock: ContactClock): NextContact | null {
  if (lead.step === "booked" || lead.step === "lost") return null;
  const { now, hours } = clock;
  const asks: { at: Date; why: NextReason }[] = [];
  if (lead.follow_up_at !== null)
    asks.push({ at: new Date(lead.follow_up_at), why: lead.follow_up_why === "try_again" ? "try_again" : "follow_up" });
  if (lead.call_owed_since !== null) {
    const at = firstContactBy(new Date(lead.call_owed_since), clock.rules, hours);
    asks.push({ at, why: lead.step === "new" ? "new" : "again" });
  }
  if (lead.waiting_since !== null) asks.push({ at: replyBy(new Date(lead.waiting_since), hours), why: "reply" });
  const patchDue = patchCall(lead, clock);
  if (patchDue !== null) asks.push({ at: patchDue, why: "patch_ending" });
  const [next] = asks.sort((one, other) => one.at.getTime() - other.at.getTime());
  if (next === undefined) return null;
  const late = next.why === "patch_ending" ? indiaDate(next.at) < indiaDate(now) : next.at < now;
  return { at: next.at.toISOString(), why: next.why, late };
}

/** Whether a lead is to be contacted today, or was to be before. */
export const dueToday = (next: NextContact | null, now: Date): boolean =>
  next !== null && indiaDate(new Date(next.at)) <= indiaDate(now);
