// Where a role is given, as the Staff page says it and as its boxes hold it (apps/ops/src/lib/staff-places.ts).

import { describe, expect, it } from "vitest";
import type { StaffPerson } from "../../../../../apps/ops/src/api.ts";
import { alreadyListed, placeWords, whereOf, whereValue } from "../../../../../apps/ops/src/lib/staff-places.ts";

const LEAD: StaffPerson = {
  email: "noida.lead@maneman.in",
  active: true,
  added_by: "owner@maneman.in",
  added_at: "2026-10-01T06:30:00.000Z",
  changed_by: null,
  changed_at: null,
  mobile: null,
};

describe("a role's place in the console", () => {
  it("reads as national, a zone or a city", () => {
    expect(placeWords({ geography: "national", place: null })).toBe("National");
    expect(placeWords({ geography: "zone", place: "NCR" })).toBe("NCR zone");
    expect(placeWords({ geography: "city", place: "Delhi" })).toBe("Delhi");
  });

  it("keeps its place in one box value and reads it back", () => {
    for (const where of [
      { geography: "national", place: null },
      { geography: "zone", place: "NCR" },
      { geography: "city", place: "Delhi" },
    ] as const) {
      expect(whereOf(whereValue(where))).toEqual(where);
    }
  });
});

describe("adding a person", () => {
  it("finds one already listed, whatever the case or spaces typed, so they are changed from their record", () => {
    expect(alreadyListed([LEAD], "  Noida.Lead@ManeMan.in ")).toBe(true);
    expect(alreadyListed([LEAD], "delhi.lead@maneman.in")).toBe(false);
  });
});
