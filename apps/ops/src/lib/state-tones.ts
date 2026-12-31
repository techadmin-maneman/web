// The colour of every state the console shows (docs/design-standard.md, rule 19): grey for nothing to do, green for done,
// amber for waiting, red for late or failed. By what the state is of, then its name, the API's own where it has one; no
// screen writes a tone by hand (test/node/architecture/state-tones.test.ts).

import type { BadgeTone } from "@maneman/ui/Badge";
import type { ChartTone } from "@maneman/ui/chart-tone";
import type { CohortStatus } from "@rules/policy/lead-groups.ts";

export const STATE_TONES = {
  /** Anything by its day, wherever it is counted; open, a task of any day where a client's row names only one. */
  due: { overdue: "error", today: "attention", open: "attention", week: "neutral", later: "neutral" },
  /** A client's visit, by its stage, then by how it ended: over early is red, whether partly done or nobody was home. */
  visit: {
    ...{ booked: "neutral", arrived: "neutral", started: "neutral", in_progress: "neutral" },
    ...{ closing: "attention", missed: "error", late: "error", unassigned: "error" },
    ...{ done: "done", completed: "done", partial: "error", no_show: "error" },
    ...{ cancelled: "neutral", terminated: "error", move_asked: "attention" },
  },
  /** What a visit still asks of the client's money. */
  pays: { prepaid: "done", credit: "neutral", free: "neutral", at_visit: "neutral" },
  stage: { lead: "attention", consulted: "neutral", fitted: "done", active: "done" },
  lead: {
    ...{ new: "attention", trying: "attention", booked: "done" },
    ...{ talking: "neutral", deciding: "neutral", lost: "neutral" },
    /** A cohort's people nobody has contacted, by their count. */
    not_contacted: "attention",
  },
  client: {
    ...{ number_unchecked: "attention", same_as: "attention", no_consent: "attention" },
    ...{ replacement_late: "error", not_a_client: "neutral", own_patch: "neutral" },
  },
  payment: {
    ...{ authorized: "attention", captured: "done", failed: "error" },
    ...{ refunded: "neutral", partially_refunded: "neutral", owed: "attention", upi_due: "attention" },
  },
  refund: { created: "attention", processed: "neutral", failed: "error" },
  link: { making: "attention", open: "attention", paid: "done", refused: "error", lapsed: "neutral" },
  books: {
    ...{ applied: "done", customer: "attention", vendor: "attention", by_hand: "attention", refused: "error" },
    ...{ invoice: "neutral", not_applied: "neutral", bill: "neutral", next_sync: "neutral" },
  },
  stock: { below: "error", out: "error", low: "attention", enough: "done", taken: "error" },
  lot: { expired: "error", soon: "attention" },
  order: {
    ...{ drafted: "attention", approved: "attention", sent: "attention", part_received: "attention" },
    ...{ received: "done", closed: "done", cancelled: "neutral", late: "error" },
    /** What Purchasing counts as waiting on someone, its open claims with it. */
    waits: "attention",
  },
  claim: { open: "attention" },
  recall: { open: "attention", closed: "done" },
  /** A rate or a share past its limit, and how many are. */
  limit: { over: "error" },
  count: { open: "attention", recount: "attention", sign_off: "attention", done: "done" },
  tool: {
    ...{ in_repair: "attention", on_its_way: "attention" },
    ...{ not_received: "error", missing: "error", lost: "error" },
  },
  technician: {
    ...{ working: "done", away: "attention", kit_short: "attention", training: "neutral" },
    ...{ off: "neutral", no_grade: "error", away_on_today: "neutral" },
  },
  /** A technician's phone. */
  phone: { signed_in: "done", signed_out: "neutral", revoked: "neutral" },
  /** What is on offer, live or served, and what is not. */
  offer: {
    ...{ on: "done", off: "neutral", retiring: "attention", unpriced: "attention" },
    ...{ paused: "attention", planned: "neutral", no_technician: "attention" },
  },
  chat: { first: "error", alerts_off: "error", waits_reply: "attention" },
  remedy: { given: "done", awaiting: "attention", declined: "neutral" },
  concern: { open: "attention" },
  /** What a call came to, and how it is judged. */
  call: {
    ...{ done: "done", other: "neutral", problem: "attention", told_wrong: "error" },
    ...{ reviewed: "done", rule_broken: "error", low: "error" },
  },
  kind: {
    ...{ on: "done", retired: "neutral", not_approved: "neutral", draft: "attention", new: "attention" },
    ...{ not_tested: "attention", updating: "attention", getting_ready: "attention", not_updated: "error" },
  },
  tried: { better: "done", worse: "error", same: "neutral", rung: "done", not_rung: "neutral" },
  words: { reviewed: "done", waiting: "attention" },
  /** Two figures that should agree. */
  figures: { agree: "done", differ: "attention" },
  /** A sum to look at: used over what was expected, or about to expire. */
  sum: { watch: "attention" },
  activity: { refused: "error" },
} as const satisfies Readonly<Record<string, Readonly<Record<string, BadgeTone>>>>;

/** Where someone in a cohort stands, the same on its bar as beside the word. */
export const COHORT_TONES: Readonly<Record<CohortStatus, ChartTone>> = {
  booked: "done",
  contacted: "quiet",
  not_contacted: "attention",
  dont_contact: "faint",
  lost: "edge",
};
