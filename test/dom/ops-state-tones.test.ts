// The colour of every state the console shows, as the design standard gives it (docs/design-standard.md, rule 19), so one
// changed by mistake is seen. That screens read it from the map: test/node/architecture/state-tones.test.ts.

import { expect, it } from "vitest";
import { STATE_TONES } from "../../apps/ops/src/lib/state-tones.ts";

/** What each state is, by its colour: grey asks nothing, green is done, amber waits on someone, red is late or wrong. */
const BY_COLOUR = {
  neutral: [
    ...["due.week", "due.later", "visit.booked", "visit.arrived", "visit.started", "visit.in_progress"],
    ...["visit.cancelled", "pays.credit", "pays.free", "pays.at_visit", "stage.consulted", "lead.talking"],
    ...["lead.deciding", "lead.lost", "client.not_a_client", "client.own_patch", "payment.refunded"],
    ...["payment.partially_refunded", "refund.processed", "link.lapsed", "books.invoice", "books.not_applied"],
    ...["books.bill", "books.next_sync", "order.cancelled", "technician.training", "technician.off"],
    ...["phone.signed_out", "phone.revoked"],
    ...["technician.away_on_today", "offer.off", "offer.planned", "remedy.declined", "call.other", "kind.retired"],
    ...["kind.not_approved", "tried.same", "tried.not_rung"],
  ],
  done: [
    ...["visit.done", "visit.completed", "pays.prepaid", "stage.fitted", "stage.active", "lead.booked"],
    ...["payment.captured", "link.paid", "books.applied", "stock.enough", "order.received", "order.closed"],
    ...[
      "recall.closed",
      "count.done",
      "technician.working",
      "phone.signed_in",
      "offer.on",
      "remedy.given",
      "call.done",
    ],
    ...["call.reviewed", "kind.on", "tried.better", "tried.rung", "words.reviewed", "figures.agree"],
  ],
  attention: [
    ...["due.today", "due.open", "visit.closing", "visit.move_asked", "stage.lead", "lead.new", "lead.trying"],
    ...["lead.not_contacted", "order.waits"],
    ...["client.number_unchecked", "client.same_as", "client.no_consent", "payment.authorized", "payment.owed"],
    ...["payment.upi_due", "refund.created", "link.making", "link.open", "books.customer", "books.vendor"],
    ...["books.by_hand", "stock.low", "lot.soon", "order.drafted", "order.approved", "order.sent"],
    ...["order.part_received", "claim.open", "recall.open", "count.open", "count.recount", "count.sign_off"],
    ...["tool.in_repair", "tool.on_its_way", "technician.away", "technician.kit_short", "offer.retiring"],
    ...["offer.unpriced", "offer.paused", "offer.no_technician", "chat.waits_reply", "remedy.awaiting"],
    ...["concern.open", "call.problem", "kind.draft", "kind.new", "kind.not_tested", "kind.updating"],
    ...["kind.getting_ready", "words.waiting", "figures.differ", "sum.watch"],
  ],
  error: [
    ...["due.overdue", "visit.missed", "visit.late", "visit.unassigned", "visit.partial", "visit.no_show"],
    ...["visit.terminated", "client.replacement_late", "payment.failed", "refund.failed", "link.refused"],
    ...["books.refused", "stock.below", "stock.out", "stock.taken", "lot.expired", "order.late", "limit.over"],
    ...["tool.not_received", "tool.missing", "tool.lost", "technician.no_grade", "chat.first", "chat.alerts_off"],
    ...["call.told_wrong", "call.rule_broken", "call.low", "kind.not_updated", "tried.worse", "activity.refused"],
  ],
};

it("is the one the design standard gives each state", () => {
  const drawn = Object.entries(STATE_TONES).flatMap(([of, states]) =>
    Object.entries(states).map(([state, tone]) => `${tone} ${of}.${state}`),
  );
  const meant = Object.entries(BY_COLOUR).flatMap(([tone, states]) => states.map((state) => `${tone} ${state}`));
  expect(drawn.sort()).toEqual(meant.sort());
});
