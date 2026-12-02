// What the client app's card says of a consultation and fit in one visit (apps/app/src/home/one-visit-words.ts), and
// what it calls the visit and how long it says it is. It read "First fit · 180 minutes", with no price
// and no word of the link it is paid by; it is paid through a Razorpay link, never UPI at the visit (ADR 0272).

import { describe, expect, it } from "vitest";
import type { VisitSummary } from "../../../apps/app/src/api.ts";
import { home, visitLength } from "../../../apps/app/src/content.ts";
import { oneVisitLines } from "../../../apps/app/src/home/one-visit-words.ts";
import { summaryName } from "../../../apps/app/src/lib/visit.ts";

const PRICE = { amount: 3_000_000, from: false, code: null };

describe("a one visit’s card", () => {
  it("says what it costs once fitted, only if the client goes ahead, and that it is paid once fitted", () => {
    expect(oneVisitLines(PRICE, false)).toEqual([
      "Rs. 30,000 including GST, only if you go ahead",
      "By a Razorpay link, once fitted",
    ]);
  });

  it("says where the prices start when the hair systems differ, and names the code taken off", () => {
    expect(oneVisitLines({ amount: 2_700_000, from: true, code: "TENPC" }, false)).toEqual([
      "From Rs. 27,000 including GST, only if you go ahead",
      "Code TENPC applied",
      "By a Razorpay link, once fitted",
    ]);
  });

  it("says nothing is to pay when the code covers it, and only that it is paid once fitted while nothing is priced", () => {
    expect(oneVisitLines({ amount: 0, from: false, code: "FITFREE" }, false)).toEqual([
      "Nothing to pay: code FITFREE covers it",
    ]);
    expect(oneVisitLines({ amount: null, from: false, code: null }, false)).toEqual([
      "You pay only if you go ahead",
      "By a Razorpay link, once fitted",
    ]);
  });
});

describe("a one visit’s card where the client pays for the fit in the app", () => {
  it("says it is paid in the app before the fit (ADR 0358)", () => {
    expect(oneVisitLines(PRICE, true)).toEqual([
      "Rs. 30,000 including GST, only if you go ahead",
      "Pay in the app before your fit",
    ]);
  });
});

describe("a visit’s name and length", () => {
  const summary = (oneVisit: VisitSummary["one_visit"]) => ({ type: "first_fit", one_visit: oneVisit }) as VisitSummary;

  it("calls a one visit a consultation and fit, and a first fit by its own name", () => {
    expect(summaryName(summary(PRICE))).toBe("Consultation and fit");
    expect(summaryName(summary(null))).toBe("First fit");
  });

  it("gives the length as the site does, after when the technician arrives", () => {
    expect(home.next.arrives("9–9:30 am", 180)).toBe("Arrives 9–9:30 am · about 3 hours");
    expect(home.next.arrives("12–12:30 pm", 90)).toBe("Arrives 12–12:30 pm · about 90 minutes");
    expect(visitLength(60)).toBe("60 minutes");
    expect(visitLength(45)).toBe("45 minutes");
  });
});
