// What Home's prompt says of the next visit it offers (apps/app/src/home/next-visit-words.ts): the day it falls due,
// or the day it was due once that has passed, and never the day offered as though it were the day due.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../apps/app/src/api.ts";
import { nextVisitWords } from "../../../apps/app/src/home/next-visit-words.ts";
import { paidLine, payAtVisitLine } from "../../../apps/app/src/home/paid-line.ts";
import { hairSystems, refer } from "../../../apps/app/src/content.ts";
import { plain } from "./plain-text.ts";

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-12T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

type NextVisitPrompt = Extract<NonNullable<Me["prompt"]>, { kind: "next_visit" }>;

const prompt = (fields: Partial<NextVisitPrompt>): NextVisitPrompt => ({
  kind: "next_visit",
  type: "service",
  tier: "standard",
  due_on: "2026-10-27",
  date: "2026-10-27",
  window: "morning",
  replacement_bookable: false,
  ...fields,
});

describe("Home’s prompt for the next visit", () => {
  it("names the day a service falls due, and books it for then", () => {
    expect(plain(nextVisitWords(prompt({}), "2026-10"))).toEqual({
      line: "Your next service visit is due on Tue 27 Oct, in the morning.",
      book: "Book this visit",
    });
  });

  it("says the day a service was due once it has passed, and the day offered on the button", () => {
    expect(plain(nextVisitWords(prompt({ due_on: "2026-09-24", date: "2026-10-03" }), "2026-10"))).toEqual({
      line: "Your service visit was due on Thu 24 Sep.",
      book: "Book it for Sat 3 Oct",
    });
  });

  it("says the month an overdue replacement was due, never a day, and the day offered on the button", () => {
    const overdue = prompt({ type: "replacement", due_on: "2026-09-24", date: "2026-10-03", window: null });
    expect(plain(nextVisitWords(overdue, "2026-10"))).toEqual({
      line: "Your replacement was due in September.",
      book: "Book it for Sat 3 Oct",
    });
  });

  it("says the month a replacement falls due, and books it for its own day", () => {
    const coming = prompt({ type: "replacement", due_on: "2026-10-15", date: "2026-10-15", window: null });
    expect(nextVisitWords(coming, "2026-10")).toEqual({
      line: "Your replacement is due in October.",
      book: "Book this visit",
    });
    // Another brand's is replaced by our first fit, and said the same way.
    expect(nextVisitWords({ ...coming, type: "first_fit" }, "2026-10")).toEqual(nextVisitWords(coming, "2026-10"));
  });
});

describe("the next visit card's money line", () => {
  const visit = { pay_at_visit: null, prepaid: false, type: "service" } as const;

  it("says what is left to pay at the visit, that it is paid ahead, or a consultation's nothing", () => {
    expect(plain(paidLine({ ...visit, pay_at_visit: 220000 }))).toBe("Pay Rs. 2,200 at the visit");
    expect(paidLine({ ...visit, prepaid: true })).toBe("Paid");
    expect(paidLine({ ...visit, type: "consultation" })).toBe("Free");
  });

  it("says nothing of money for a visit neither paid ahead nor owed at it", () => {
    expect(paidLine(visit)).toBeNull();
  });

  // The one line the next visit's card, the live card and Visits' list all give.
  it("says what is left to pay at the visit with no GST beside it: that is said where it is paid", () => {
    expect(plain(payAtVisitLine(220000))).toBe("Pay Rs. 2,200 at the visit");
  });
});

describe("a service's interval, beneath its price", () => {
  it("is in weeks where it is whole weeks, with no GST beside it: the screen says it once (ADR 0361)", () => {
    expect(plain(hairSystems.every(30))).toBe("every 30 days");
    expect(plain(hairSystems.every(28))).toBe("every 4 weeks");
  });

  it("stands alone before the consultation, when no price is given", () => {
    expect(plain(hairSystems.everyAlone(28))).toBe("Every 4 weeks");
  });
});

describe("how an invite works", () => {
  const last = (reward: Parameters<typeof refer.how.steps>[0]) => refer.how.steps(reward)[2];

  it("ends on the reward ops set, never one the promise above does not make", () => {
    expect(plain(last({ referrer_visits: 3, friend_visits: 3 }))).toBe(
      "Once they’re fitted, you both get 3 free service visits.",
    );
    expect(plain(last({ referrer_visits: 2, friend_visits: 0 }))).toBe(
      "Once they’re fitted, you get 2 free service visits.",
    );
    expect(plain(last({ referrer_visits: 0, friend_visits: 1 }))).toBe(
      "Once they’re fitted, they get 1 free service visit.",
    );
    expect(plain(last({ referrer_visits: 3, friend_visits: 1 }))).toBe(
      "Once they’re fitted, you get 3 free service visits, and your friend gets 1.",
    );
    expect(last({ referrer_visits: 0, friend_visits: 0 })).toBe("Once they’re fitted, we tell you.");
    expect(last(null)).toBe("Once they’re fitted, we tell you.");
  });
});
