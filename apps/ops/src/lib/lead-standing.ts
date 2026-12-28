// Where a lead stands and what the last contact with them came to, in the words the Leads list, their own page and the
// Cohorts page share. Apart from the Leads feature's other words, as its index brings the whole of a lead's page with it.

import type { VisitType } from "@rules/config/visit-types.ts";
import type { ContactOutcome, ContactWay, LeadStep } from "@rules/policy/leads.ts";
import { leads as copy } from "../content/leads.ts";

/** Where they stand, one with a visit booked by the visit. */
export function stepWords({
  step,
  visit,
}: {
  readonly step: LeadStep;
  readonly visit: { readonly type: VisitType } | null;
}): string {
  if (step !== "booked" || visit === null) return copy.steps[step];
  if (visit.type === "consultation" || visit.type === "first_fit") return copy.booked[visit.type];
  return visit.type === "service" ? copy.booked.service : copy.booked.other;
}

/** What the last contact came to: "Call, no answer", "Spoke to them", "They wrote"; a cohort's message counts as one. */
export function lastWords(last: {
  readonly kind: "contact" | "wrote" | "called" | "replied" | "messaged";
  readonly way: ContactWay | null;
  readonly outcome: ContactOutcome | null;
}): string {
  if (last.kind === "wrote") return copy.wrote;
  if (last.kind === "called") return copy.called;
  if (last.kind === "messaged") return copy.messaged;
  if (last.way === null || last.outcome === null) return copy.replied;
  if (last.outcome === "spoke") return copy.log.outcomes.spoke;
  return `${copy.log.ways[last.way]}, ${copy.log.after[last.outcome]}`;
}
