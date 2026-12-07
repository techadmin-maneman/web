// The GST place of supply and a supplier's GST (src/config/gst.ts), and when a city's reminder hour has come (src/policy/city-settings.ts),
// as docs/decisions/0198-cities-as-data.md has them.

import { describe, expect, it } from "vitest";
import { gstOn, NO_GST, placeOfSupply, stateOfGstin } from "../../../src/config/gst.ts";
import { CITY_SETTING_NAMES, hourHasCome, isCitySetting } from "../../../src/policy/city-settings.ts";

const REGISTERED = { gstin: "06AAACM1234A1Z5", stateCode: "HR", sac: "999721" };

describe("the place of supply", () => {
  it("is the state of the client's city, else the state registered in", () => {
    expect(placeOfSupply("MH", REGISTERED)).toBe("MH");
    expect(placeOfSupply(null, REGISTERED)).toBe("HR");
  });

  it("is none while GST is off, which Books then refuses", () => {
    expect(placeOfSupply("MH", NO_GST)).toBeNull();
  });
});

describe("a supplier's GST", () => {
  it("is on the price before it, to the paisa", () => {
    expect(gstOn(100_000, 18)).toBe(18_000);
    expect(gstOn(333, 18)).toBe(60);
    expect(gstOn(100_000, 0)).toBe(0);
  });

  it("is charged from the state its GSTIN starts with", () => {
    expect(["07AABCK1234M1Z5", "06AAACM1234A1Z5", "27AAACM1234A1Z5"].map(stateOfGstin)).toEqual(["DL", "HR", "MH"]);
    expect(stateOfGstin("99AAACM1234A1Z5")).toBeNull();
  });
});

describe("a city's own rules", () => {
  it("are the check-in radius and the reminder hour, and no other", () => {
    expect(CITY_SETTING_NAMES).toEqual(["checkin_radius_m", "reminder_hour"]);
    expect(isCitySetting("care_hours")).toBe(false);
  });

  it("send a city's reminders from its own hour in India", () => {
    const tenAm = new Date("2026-09-21T04:30:00.000Z");
    expect(hourHasCome(10, tenAm)).toBe(true);
    expect(hourHasCome(11, tenAm)).toBe(false);
  });
});
