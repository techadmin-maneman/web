// What the client app's card says of a consultation and fit in one visit (apps/app/src/home/one-visit-words.ts), and
// what it calls the visit and how long it says it is. It is paid once fitted, by a link, never UPI at the visit (ADR
// 0272), or in the app before the fit (ADR 0358), and it says no price before the consultation (ADR 0361).

import { describe, expect, it } from "vitest";
import type { VisitSummary } from "../../../apps/app/src/api.ts";
import { home, visitLength } from "../../../apps/app/src/content.ts";
import { oneVisitLines } from "../../../apps/app/src/home/one-visit-words.ts";
import { summaryName } from "../../../apps/app/src/lib/visit.ts";
import { plain } from "./plain-text.ts";

const PRICE = { covered: false, code: null };

describe("a one visit’s card", () => {
  it("says no price before the visit, only that it is paid if the client goes ahead, once fitted (ADR 0361)", () => {
    expect(oneVisitLines(PRICE, false)).toEqual(["You pay only if you go ahead", "Paid once fitted"]);
  });

  it("names the code on it, and gives no amount off", () => {
    expect(oneVisitLines({ covered: false, code: "TENPC" }, false)).toEqual([
      "You pay only if you go ahead",
      "Code TENPC applied",
      "Paid once fitted",
    ]);
  });

  it("says nothing is to pay when the code covers it", () => {
    expect(oneVisitLines({ covered: true, code: "FITFREE" }, false)).toEqual([
      "Nothing to pay: code FITFREE covers it",
    ]);
  });
});

describe("a one visit’s card where the client pays for the fit in the app", () => {
  it("says it is paid in the app before the fit (ADR 0358)", () => {
    expect(oneVisitLines(PRICE, true)).toEqual(["You pay only if you go ahead", "Pay in the app before your fit"]);
  });
});

describe("a visit’s name and length", () => {
  const summary = (oneVisit: VisitSummary["one_visit"]) => ({ type: "first_fit", one_visit: oneVisit }) as VisitSummary;

  it("calls a one visit a consultation and fit, and a first fit by its own name", () => {
    expect(summaryName(summary(PRICE))).toBe("Consultation and fit");
    expect(summaryName(summary(null))).toBe("First fit");
  });

  it("gives the length as the site does, after when the technician arrives", () => {
    expect(plain(home.next.arrives("9–9:30 am", 180))).toBe("Arrives 9–9:30 am · about 3 hours");
    expect(plain(home.next.arrives("12–12:30 pm", 90))).toBe("Arrives 12–12:30 pm · about 90 minutes");
    expect(visitLength(60)).toBe("60 minutes");
    expect(visitLength(45)).toBe("45 minutes");
  });
});
