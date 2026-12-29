// What the client's Payments say of a payment and a refund, of a visit they were not home for
//, and of their service-visit credits, which never appeared there. Every name and figure is made
// up.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreditLine, Entry } from "../../../apps/app/src/api.ts";
import {
  chargeEvidence,
  creditAmount,
  creditMeta,
  creditStatus,
  creditWhat,
  documentsOf,
  entryAmount,
  entryMeta,
  entryNamed,
  entryStatus,
  entryTitle,
  entryTone,
  entryWhat,
  openRefundLine,
  paymentsAndCredits,
  refundDestination,
} from "../../../apps/app/src/payments/entry.ts";
import { payments } from "../../../apps/app/src/content.ts";
import { plain } from "./plain-text.ts";

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2030-09-19T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const payment = (overrides: Record<string, unknown>) =>
  ({
    kind: "payment",
    id: "p",
    date: "2030-09-10",
    amount: 3000000,
    amount_ex_gst: 3000000,
    gst_percent: 0,
    status: "captured",
    method: "upi",
    reference: null,
    utr: null,
    visit: { id: "v", date: "2030-09-19", type: "service" },
    booking: null,
    purpose: "visit",
    hair_system: null,
    charge: null,
    no_show: null,
    ...overrides,
  }) as unknown as Extract<Entry, { kind: "payment" }>;

const refund = (overrides: Record<string, unknown>) =>
  ({
    kind: "refund",
    id: "r",
    payment_id: "p",
    date: "2030-09-14",
    amount: 3000000,
    amount_ex_gst: 3000000,
    gst_percent: 0,
    status: "processed",
    destination: "upi",
    speed: "normal",
    made_again: false,
    visit: { id: "v", date: "2030-09-19", type: "first_fit" },
    booking: null,
    ...overrides,
  }) as unknown as Extract<Entry, { kind: "refund" }>;

describe("an advance in the list", () => {
  it("is named an advance, with the hair system it is towards beside the day it was paid", () => {
    const entry = payment({ purpose: "advance", hair_system: "Mane Man Natural", visit: null, date: "2030-09-19" });
    expect(entryTitle(entry)).toBe("Advance");
    expect(entryMeta(entry, 2030)).toBe("19 Sep · Mane Man Natural · UPI");
  });
});

// After a refund the list showed two rows, both "Payment" and both "Refunded Rs. 30,000", which read as a charge
// made twice.
describe("a refund in the list", () => {
  it("is titled a refund, says what it gave back, and shows money coming back, grey once it lands", () => {
    const entry = refund({});
    expect(entryTitle(entry)).toBe("Refund");
    expect(entryMeta(entry, 2030)).toBe("14 Sep · First fit");
    expect(plain(entryAmount(entry))).toBe("+ Rs. 30,000");
    expect(entryTone(entry)).toBe("neutral");
    expect(entryTone(refund({ status: "created" }))).toBe("attention");
    expect(entryTone(refund({ status: "failed" }))).toBe("error");
    // "Back to your …": a bank account, never net banking.
    expect([refundDestination("upi"), refundDestination("netbanking"), refundDestination(null)]).toEqual([
      "UPI",
      "bank account",
      null,
    ]);
  });

  it("is delayed when the bank turned it down, until it is sent again as a refund of its own", () => {
    const failed = refund({ status: "failed" });
    expect([entryStatus(failed), entryTone(failed)]).toEqual(["Refund delayed: we’re on it", "error"]);
    const again = refund({ status: "failed", made_again: true });
    expect([entryStatus(again), entryStatus(again, true)]).toEqual(["Refund sent again", "Refund sent again"]);
    expect(entryTone(again)).toBe("neutral");
  });

  it("is named in a WhatsApp asking for its voucher by what it gave back", () => {
    expect(entryNamed(refund({}))).toBe("first fit refund on 14 Sep 2030");
  });
});

describe("a payment in the list", () => {
  it("leads with what was paid, marked paid", () => {
    const entry = payment({});
    expect(entryTitle(entry)).toBe("Service visit");
    expect(entryAmount(entry)).toBe("Rs. 30,000");
    expect(entryTone(entry)).toBe("done");
  });

  it("is named from the booking under way while there is no visit yet, and is a payment only when nothing is known", () => {
    const booking = { type: "first_fit", date: "2030-09-19", under_way: true };
    expect(entryWhat(payment({ visit: null, booking }))).toBe("First fit");
    expect(entryWhat(refund({ visit: null, booking: { ...booking, under_way: false } }))).toBe("First fit");
    expect(entryWhat(payment({ visit: null }))).toBe("Payment");
  });

  it("is named a hair patch where it paid for one made to order, and so is its refund", () => {
    expect(entryTitle(payment({ visit: null, custom_order: true }))).toBe("Hair patch");
    expect(entryMeta(refund({ visit: null, custom_order: true }), 2030)).toBe("14 Sep · Hair patch");
  });
});

describe("a refund on its payment's page, while the payment stays paid", () => {
  const open = (overrides: Record<string, unknown>) =>
    plain(
      openRefundLine(
        { id: "r", date: "2030-09-14", amount: 4_720_000, status: "created", speed: "normal", ...overrides },
        "2030-09-20",
      ),
    );

  it("says how much is on its way and how long it takes", () => {
    expect(open({})).toBe("Rs. 47,200 processing · 5 to 7 working days");
    expect(open({ speed: null })).toBe("Rs. 47,200 processing");
  });

  it("keeps how long it takes on one line", () => {
    const line = openRefundLine(
      { id: "r", date: "2030-09-14", amount: 4_720_000, status: "created", speed: "normal" },
      "2030-09-20",
    );
    expect(line).toMatch(/ · 5\u00a0to\u00a07\u00a0working\u00a0days$/u);
  });

  it("says a refund is late in a word, on the payment's page and its own", () => {
    const line = openRefundLine(
      { id: "r", date: "2030-09-02", amount: 4_720_000, status: "created", speed: "normal" },
      "2030-09-20",
    );
    expect([line, payments.lateRefund]).toEqual([expect.stringMatching(/ · late$/u), "Refund late"]);
  });

  it("says a refund past its working days is late, and one the bank turned down is delayed", () => {
    expect(open({ date: "2030-09-02" })).toBe("Rs. 47,200 processing · late");
    expect(open({ date: "2030-09-02", status: "failed" })).toBe("Rs. 47,200 delayed: we’re on it");
  });
});

const credit = (overrides: Partial<CreditLine>): CreditLine => ({
  id: "c",
  date: "2030-09-19",
  event: "used",
  visits: -1,
  visit: { id: "v", date: "2030-09-19", type: "service" },
  source: null,
  referral_side: null,
  no_show: null,
  ...overrides,
});

/** A visit the client was not home for, ruled on before its charge was recorded. */
const noShow = (decision: "undecided" | "charged" | "waived") => ({
  decision,
  waited_minutes: 16,
  charge: null,
  dispute: null,
  disputable: false,
  dispute_closed_at: null,
  dispute_until: null,
});

describe("a visit’s payment the client was not home for", () => {
  const notHome = (decision: "undecided" | "charged" | "waived") => payment({ no_show: noShow(decision) });

  // A service visit paid on 7 Jul for 30 Jul read as a visit on 7 Jul.
  it("names the visit's own day beside the day it was paid, when they differ", () => {
    expect(plain(entryMeta(payment({}), 2030))).toBe("10 Sep · UPI · for 19 Sep");
    expect(entryMeta(payment({ date: "2030-09-19" }), 2030)).toBe("19 Sep · UPI");
    // Paid by UPI at the visit, which ops recorded by its bank reference: named alike.
    expect(entryMeta(payment({ date: "2030-09-19", utr: "412345678901" }), 2030)).toBe("19 Sep · UPI");
  });

  it("names the method by its short form, as every meta line does, never how it was taken", () => {
    expect(entryMeta(payment({ date: "2030-09-19", method: "card" }), 2030)).toBe("19 Sep · card");
  });

  it("says nobody was home and how long we waited, in place of the method", () => {
    expect(plain(entryMeta(notHome("charged"), 2030))).toBe("10 Sep · missed visit, we waited 16 minutes");
  });

  it("is a charge once ops charge it, and stays paid otherwise", () => {
    expect(entryStatus(notHome("charged"))).toBe("Charged");
    expect(entryStatus(notHome("undecided"))).toBe("Paid · under review");
    expect(entryStatus(notHome("waived"))).toBe("Paid · not charged");
  });

  it("is charged for a late change, saying when it came against the visit's time, with the day where they differ", () => {
    const charge = {
      change: "cancelled",
      at: "2030-09-19T03:44:00.000Z",
      visit_started_at: "2030-09-19T04:30:00.000Z",
    };
    expect(entryStatus(payment({ charge }))).toBe("Charged");
    expect(plain(chargeEvidence(charge as never))).toBe("You cancelled at 9:14 am, for a visit at 10:00 am");
    expect(plain(chargeEvidence({ ...charge, at: "2030-09-16T10:05:00.000Z" } as never))).toBe(
      "You cancelled on Mon 16 Sep, 3:35 pm, for a visit on Thu 19 Sep, 10:00 am",
    );
  });

  it("has the receipt alone: no invoice comes for a visit that did not happen", () => {
    const detail = {
      ...notHome("charged"),
      open_refunds: [],
      documents: { invoice: null, invoice_comes: null, fitted_on: null, receipt: null },
    };
    expect(documentsOf(detail)).toEqual(["receipt"]);
  });
});

describe("the credits among the payments", () => {
  it("say a visit a free service visit covered, with Rs. 0 and the visit used, naming the reward once", () => {
    const line = credit({});
    expect(creditMeta(line, 2030)).toBe("19 Sep · free service visit");
    expect(creditStatus(line)).toBe("Covered");
    expect(creditAmount(line)).toEqual({ amount: "Rs. 0", count: "1 visit" });
  });

  it("say a free service visit is lost on a late cancel or a charged no-show, and back after a cancel in time", () => {
    expect(creditStatus(credit({ event: "lost" }))).toBe("Not returned");
    expect(plain(creditMeta(credit({ event: "lost", no_show: noShow("charged") }), 2030))).toBe(
      "19 Sep · missed visit, we waited 16 minutes",
    );
    expect(creditStatus(credit({ event: "returned", visits: 1 }))).toBe("Returned");
    expect(creditAmount(credit({ event: "returned", visits: 1 }))).toEqual({ amount: "Rs. 0", count: "1 visit" });
  });

  it("say where free service visits added came from, and how many", () => {
    const added = credit({ event: "added", visits: 3, visit: null, source: "ops" });
    expect(creditWhat(added)).toBe("Free service visits");
    expect(creditMeta(added, 2030)).toBe("19 Sep · from us");
    expect(creditStatus(added)).toBe("Added");
    expect(creditAmount(added)).toEqual({ amount: null, count: "3 visits" });
  });

  // An invited friend read that "a friend you invited was fitted", which was the referrer's line.
  it("say an invite’s visits by which side of it the client was", () => {
    const fromInvite = (side: CreditLine["referral_side"]) =>
      creditMeta(credit({ event: "added", visits: 3, visit: null, source: "referral", referral_side: side }), 2030);
    expect(fromInvite("referrer")).toBe("19 Sep · your friend was fitted");
    expect(fromInvite("friend")).toBe("19 Sep · from your invite");
    expect(fromInvite(null)).toBe("19 Sep · from an invite");
  });

  it("are listed among the payments by date, newest first", () => {
    const entries = [payment({ id: "later", date: "2030-09-20" }), payment({ id: "earlier", date: "2030-09-01" })];
    const lines = [credit({ id: "between", date: "2030-09-19" })];
    expect(
      paymentsAndCredits(entries, lines).map((row) => (row.kind === "credit" ? row.line.id : row.entry.id)),
    ).toEqual(["later", "between", "earlier"]);
  });
});
