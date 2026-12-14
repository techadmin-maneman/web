// The patch a person wears that we did not supply: when each type ends, and the day Care call before it.

import { describe, expect, it } from "vitest";
import { PATCH_KINDS } from "../../../src/config/patch-kinds.ts";
import { callDay, endsForCallOn, endsMonth } from "../../../src/policy/current-patch.ts";

describe("the month a patch ends", () => {
  it("is as long after its fit as its type is worn, over the year's end", () => {
    const ends = Object.fromEntries(PATCH_KINDS.map((kind) => [kind, endsMonth(kind, "2026-09")]));
    expect(ends).toEqual({
      ...{ none: null, french_lace: "2027-03", mono: "2027-05", silk: "2027-03", skin: "2027-01", not_known: null },
    });
  });

  it("is not known without the month it was fitted", () => {
    expect(endsMonth("silk", null)).toBeNull();
  });
});

describe("the day Care call", () => {
  it("is four weeks before the month it ends", () => {
    expect([callDay("2027-03"), callDay("2027-01")]).toEqual(["2027-02-01", "2026-12-04"]);
  });

  it("is due on a day for every month whose call has come by then", () => {
    for (const month of ["2026-12", "2027-01", "2027-03"]) {
      const day = callDay(month);
      expect(endsForCallOn(day) >= month).toBe(true);
      const before = new Date(Date.parse(day) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      expect(endsForCallOn(before) >= month).toBe(false);
    }
  });
});
