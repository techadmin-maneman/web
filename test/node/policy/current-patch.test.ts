// The patch a person wears that we did not supply: when each type ends, and the day Care call before it.

import { describe, expect, it } from "vitest";
import { PATCH_KINDS } from "../../../src/config/patch-kinds.ts";
import { callDay, endsForCallOn, endsMonth, PATCH_RULE } from "../../../src/policy/current-patch.ts";

describe("the month a patch ends", () => {
  it("is as long after its fit as its type is worn, over the year's end", () => {
    const ends = Object.fromEntries(PATCH_KINDS.map((kind) => [kind, endsMonth(kind, "2026-09", PATCH_RULE)]));
    expect(ends).toEqual({
      ...{ none: null, french_lace: "2027-03", mono: "2027-05", silk: "2027-03", skin: "2027-01", not_known: null },
    });
  });

  it("is not known without the month it was fitted", () => {
    expect(endsMonth("silk", null, PATCH_RULE)).toBeNull();
    // Typed, where the browser has no picker for a month.
    for (const part of ["2", "2026", "2026-", "2026-1", "2026-13"]) {
      expect(endsMonth("silk", part, PATCH_RULE), part).toBeNull();
    }
  });

  it("follows the months ops set for its type", () => {
    expect(endsMonth("silk", "2026-09", { ...PATCH_RULE, silk: 3 })).toBe("2026-12");
  });
});

describe("the day Care call", () => {
  it("is four weeks before the month it ends", () => {
    expect([callDay("2027-03", 28), callDay("2027-01", 28)]).toEqual(["2027-02-01", "2026-12-04"]);
  });

  it("is due on a day for every month whose call has come by then", () => {
    for (const [month, days] of [
      ["2026-12", 28],
      ["2027-01", 1],
      ["2027-03", 90],
    ] as const) {
      const day = callDay(month, days);
      expect(endsForCallOn(day, days) >= month).toBe(true);
      const before = new Date(Date.parse(day) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      expect(endsForCallOn(before, days) >= month).toBe(false);
    }
  });
});
