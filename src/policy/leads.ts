// Leads, whom Growth follow up from the moment they reach us until their first fit
// (docs/decisions/0413-leads-for-growth.md): the steps one stands at, what a contact with one came to, how soon a new
// one is called and after how many unanswered calls the console offers to mark one lost. Ops set both figures.

import { replyBy, type CareHours } from "./care-hours.ts";

/** Where a lead stands, in order. Each is read from what happened, but for lost, which staff say and why. */
export const LEAD_STEPS = ["new", "trying", "talking", "booked", "deciding", "lost"] as const;
export type LeadStep = (typeof LEAD_STEPS)[number];

export const CONTACT_WAYS = ["call", "whatsapp", "met"] as const;
export type ContactWay = (typeof CONTACT_WAYS)[number];

export const CONTACT_OUTCOMES = ["spoke", "later", "no_answer", "wrong", "not_interested"] as const;
/** What may come of a call with a client: a lead's other two are about winning them. */
export const CALL_OUTCOMES = [
  "spoke",
  "no_answer",
  "wrong",
] as const satisfies readonly (typeof CONTACT_OUTCOMES)[number][];
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

/** The outcomes that reached them, whatever they said. */
export const REACHED_THEM = ["spoke", "later", "not_interested"] as const satisfies readonly ContactOutcome[];

/** The longest note on a contact. */
export const CONTACT_NOTE_MAX = 1000;

export const LEAD_RULE_KEYS = ["first_contact", "tries"] as const;
export type LeadRules = Readonly<Record<(typeof LEAD_RULE_KEYS)[number], number>>;

/**
 * A new lead is called within 15 minutes of working hours; after six calls unanswered the console offers Mark lost, as
 * Velocify's study of sales calls found little gained by a seventh.
 */
export const LEAD_RULES: LeadRules = { first_contact: 15, tries: 6 };

/** When a lead who left their details at `at` is called by: in Care's hours, or by the hour the next morning's answers are due. */
export const firstContactBy = (at: Date, rules: LeadRules, hours: CareHours): Date =>
  replyBy(at, { ...hours, first_reply: rules.first_contact });

/** How many days a new lead nobody has called stays a task; on Leads it stays until somebody does. */
export const NEW_LEAD_TASK_DAYS = 7;

/** The reason of a lead lost whose number is somebody else's. */
export const WRONG_NUMBER = "wrong_number";

/** Why a lead is lost that no visit tells, beside the job sheet's lost reasons, which technicians are offered too. */
export const LEADS_OWN_REASONS = [
  { id: "never_answered", label: "Never answered" },
  { id: WRONG_NUMBER, label: "Wrong number" },
] as const;

/** The city of someone in none of ours, as staff set it. */
export const ELSEWHERE = "elsewhere";
