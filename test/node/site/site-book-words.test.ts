// /book's words of how long a visit takes (ADR 0265): each is the site's own (ADR 0346), through visitLength, never
// typed into a line; and the one visit is paid through a Razorpay link (ADR 0269, ADR 0272), never by UPI or in cash.

import { describe, expect, it } from "vitest";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { lengthWords } from "@maneman/web-kit/visit-length";
import { ONE_VISIT_MINUTES } from "../../../src/policy/one-visit.ts";
import { referral } from "../../../site/src/content/referral.ts";
import { capitalised, visitLength } from "../../../site/src/content/service.ts";
import { booking } from "../../../site/src/content/site.ts";

/** A length as a line would type it: "60 minutes", "2.5 hours", "an hour". */
const LENGTH = /\b\d+(\.\d+)?\s*(minutes?|mins?|hours?)\b|\b(an|one|two|three) hours?\b/i;

/** Every string in a part of the content, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(strings);
  return [];
};

/** A line with the site's lengths taken out, so a length left in it was typed; the one visit's is named by none. */
const typedIn = (line: string): string =>
  Object.entries(visitLength)
    .filter(([kind]) => kind !== "oneVisit")
    .map(([, length]) => length)
    .reduce((rest, length) => rest.replaceAll(length, "").replaceAll(capitalised(length), ""), line);

describe("/book's lengths", () => {
  // The one visit's length is ops' to set, so its lines name none (docs/decisions/0346-the-sites-visit-lengths.md).
  it("are the site's: the phone's short intro and the consultation's choice say visitLength; the one visit's, none", () => {
    expect(booking.introShort).toContain(capitalised(visitLength.consultation));
    expect(referral.consultation.plan.options.map((option) => option.label)).toEqual([
      expect.stringContaining(visitLength.consultation),
      "Consultation and fit",
      "Service my own patch",
    ]);
    expect(referral.consultation.plan.ownPatchNote).toContain(capitalised(visitLength.service));
    const oneVisit = [referral.booked.ready.oneVisit, referral.booked.ready.oneVisitInApp];
    expect(oneVisit.filter((line) => LENGTH.test(line))).toEqual([]);
  });

  // A deploy's build lays the console's length over it (scripts/lib/site-words.ts), though no line reads it.
  it("keep the one visit's length the console begins at, for a build to lay over", () => {
    expect(visitLength.oneVisit).toBe(keptWhole(lengthWords(ONE_VISIT_MINUTES)));
  });

  it("are never typed into a line of the page, its form or How it works", () => {
    const lines = [booking, referral.consultation, referral.howItWorks, referral.howServiceWorks].flatMap(strings);
    expect(lines.filter((line) => LENGTH.test(typedIn(line)))).toEqual([]);
  });
});

describe("the one visit's payment", () => {
  it("is through Razorpay alone: no line of the booking's words offers UPI or cash", () => {
    expect(referral.booked.ready.oneVisit).toContain("Razorpay");
    expect(JSON.stringify({ referral, booking })).not.toMatch(/\bUPI\b|\bcash\b/i);
  });
});

describe("the one visit's note", () => {
  it("says it is paid through a Razorpay link once fitted, never by UPI or in cash", () => {
    const { note, oneVisitNote } = referral.consultation.plan;
    expect(oneVisitNote).toBe(
      "Paid through a Razorpay link once you’re fitted. Decide against it and you pay nothing.",
    );
    expect(`${note} ${oneVisitNote}`).not.toMatch(/\bUPI\b|\bcash\b/i);
  });
});
