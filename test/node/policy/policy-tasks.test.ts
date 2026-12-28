// The task queue (src/policy/tasks.ts).
// The groups are queues the database already keeps, so the policy's job is to
// say which they are and how long each may wait.

import { describe, expect, it } from "vitest";
import {
  CLOSABLE_TASK_GROUPS,
  dueAt,
  isClosable,
  isClosedByHand,
  mayOwnTasks,
  TASK_GROUPS,
  TASK_SLA_HOURS,
} from "../../../src/policy/tasks.ts";

/** A task starts waiting at 10:00 on Monday 21 September, in India. */
const SINCE = new Date("2026-09-21T04:30:00Z");

describe("tasks", () => {
  it("queues the replacement orders", () => {
    expect(TASK_GROUPS).toContain("replacement_order");
  });

  // The review's reason is src/policy/decision-reasons.ts's rule; the queue it waits in is this one's.
  it("queues the grants the fraud rules held for review", () => {
    expect(TASK_GROUPS).toContain("referral_review");
  });

  it("queues the no-shows for ops to charge or waive", () => {
    expect(TASK_GROUPS).toContain("no_show_decision");
  });

  // A disputed charge once waited on No-shows alone, with no row, count or link on the Tasks board.
  it("queues a client's dispute of a no-show's charge, with two days to rule on it", () => {
    expect(TASK_GROUPS).toContain("no_show_dispute");
    expect(TASK_SLA_HOURS.no_show_dispute).toBe(48);
  });

  it("queues number changes to confirm and deletion requests to decide", () => {
    // One rule, two queues: a number change ops confirm, and an erasure they decide.
    expect(TASK_GROUPS).toContain("number_change");
    expect(TASK_GROUPS).toContain("erasure_request");
  });

  // A visit left partly done made no task.
  it("queues a visit left partly done", () => {
    expect(TASK_GROUPS).toContain("partial_visit");
  });

  // Not one of the prompt's rules: the queue is new, and it is here because a
  // consultation asked for while self-serve booking is off is work for ops
  // (docs/decisions/0060-an-invited-friend-reaches-ops-and-the-crm.md).
  it("queues a consultation asked for while self-serve booking is off", () => {
    expect(TASK_GROUPS).toContain("consultation_request");
  });

  it("gives every group an allowance, the placeholder two days but where something else is promised", () => {
    const promised: Partial<Record<string, number>> = {
      // A client who does not know their visit moved will not be home for it (ADR 0069).
      untold_move: 4,
      // A move to another day the client has not answered (ADR 0115).
      move_unanswered: 4,
      // A fit paid for that no hair patch can be matched to, while one can still be moved or ordered (ADR 0408).
      fit_details_missing: 4,
      // A visit its technician has not begun past its arrival window: the client is waiting (ADR 0277).
      visit_not_begun: 1,
      // A next visit an add-on may make late: its client told before they wait (ADR 0431).
      late_for_next_visit: 1,
      // A visit nobody attended or closed: the client is owed a new time the next day.
      visit_left_open: 24,
      // A visit with no technician falls due the day before it in any case.
      unassigned_visit: 24,
      // A client wearing a recalled piece: Care calls them within the day.
      recall_call: 24,
      // A chat falls due by the reply clock, which comes first; a day bounds it (ADR 0132).
      unanswered_chat: 24,
      // A new lead by the minutes ops set, a follow-up at its time, a lead's chat by the reply clock: each comes first.
      lead_to_contact: 24,
      lead_follow_up: 24,
      lead_chat: 24,
      // A message WhatsApp refused: Care tell the client another way within the day (ADR 0276).
      message_undelivered: 24,
      // Someone waiting on the person they asked our assistant for: the same day (ADR 0441).
      asked_for_person: 4,
      told_problem: 4,
      // Told on a call that WhatsApp will confirm, and it is not so (ADR 0476).
      told_booked: 4,
      told_moved: 4,
      call_not_known: 24,
      call_this_number: 24,
      // A client waiting on their city: within the day (ADR 0135).
      city_matter: 24,
      // A remedy awaiting a manager: within the day (ADR 0143).
      remedy_approval: 24,
      // An erasure finished in the CRM the day it was made (ADR 0066).
      erasure_follow_up: 8,
      // "The 30 days run from the client's request to ops' decision" (ADR 0049).
      erasure_request: 30 * 24,
      // The client's app: "within 30 days at the latest" (docs/open-points.md, item 51).
      grievance: 30 * 24,
      // Money owed back to a client: refunded within the day.
      payment_to_refund: 24,
      // A client told their size is made to order: ordered, and messaged, within the day (ADR 0253).
      made_to_order_ask: 24,
      custom_order_to_send: 24,
      // A UPI payment at the visit: recorded the same day it is made (ADR 0209).
      upi_due: 12,
      // A technician's ask for leave: answered within the day, so they can plan theirs.
      leave_request: 24,
      // A technician's ask to move a visit: the client is called the same day (ADR 0249).
      reschedule_request: 4,
      // A kit short of its week's need: in its next transfer, within the day (ADR 0249).
      kit_request: 24,
      items_missing: 48,
      kit_to_issue: 48,
    };
    for (const group of TASK_GROUPS) expect(TASK_SLA_HOURS[group], group).toBe(promised[group] ?? 48);
    expect(Object.keys(TASK_SLA_HOURS).sort()).toEqual([...TASK_GROUPS].sort());
  });

  // A client's grievance waits for an answer as their erasure waits for a decision.
  it("counts down an open grievance, as it does the other requests about a client's own data", () => {
    expect(TASK_GROUPS).toContain("grievance");
  });

  it("falls due its group's allowance after it started waiting", () => {
    expect(dueAt(SINCE, "referral_review")).toEqual(new Date("2026-09-23T04:30:00Z"));
  });

  it("names no group twice, so a task belongs to one queue", () => {
    expect(new Set(TASK_GROUPS).size).toBe(TASK_GROUPS.length);
  });

  // The members of staff are those who have signed in to the
  // console, as Access named them (src/domain/ops/task-owners.ts).
  it("lets a task be owned only by someone on the Staff list, whatever the case of their e-mail", () => {
    const staff = ["anil@maneman.in", "priya@maneman.in"];
    expect(mayOwnTasks("priya@maneman.in", staff)).toBe(true);
    // Access gives every e-mail in lower case; one typed otherwise is the same member of staff.
    expect(mayOwnTasks("Priya@Maneman.in", staff)).toBe(true);
    expect(mayOwnTasks("priya@maneman.com", staff)).toBe(false);
  });

  // Every other task leaves the board only when its thing is done.
  it("lets ops close a partial visit's task, a City matter, an at-risk client, a patch ending soon, consumables short, a fit closed without sign-off, a fit guarantee claim, a technician's ask to move a visit, a client's ask for a size made to order, a message not delivered, an erasure's CRM leftovers and a call nobody can say whose it was, and no other", () => {
    expect(CLOSABLE_TASK_GROUPS).toEqual([
      "erasure_follow_up",
      "partial_visit",
      "consumables_short",
      "fit_unsigned",
      "fit_guarantee_claim",
      "low_rating",
      "at_risk_client",
      "patch_ending",
      "city_matter",
      "reschedule_request",
      "made_to_order_ask",
      "message_undelivered",
      "payment_to_refund",
      "call_not_known",
    ]);
    expect(TASK_GROUPS.filter(isClosable).sort()).toEqual([
      "at_risk_client",
      "call_not_known",
      "city_matter",
      "consumables_short",
      "erasure_follow_up",
      "fit_guarantee_claim",
      "fit_unsigned",
      "low_rating",
      "made_to_order_ask",
      "message_undelivered",
      "partial_visit",
      "patch_ending",
      "payment_to_refund",
      "reschedule_request",
    ]);
    const person = { id: "p" };
    expect(isClosedByHand({ group: "call_not_known", person })).toBe(false);
    expect(isClosedByHand({ group: "call_not_known", person: null })).toBe(true);
    expect(isClosedByHand({ group: "low_rating", person })).toBe(true);
  });
});
