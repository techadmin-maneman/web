// The line under a job's address (apps/tech/src/job/drive-line.ts), for each thing the phone may know of the drive.

import { describe, expect, it } from "vitest";
import { job as copy } from "../../../apps/tech/src/content.ts";
import { driveLine } from "../../../apps/tech/src/job/drive-line.ts";

describe("the line under a job's address", () => {
  it.each([
    ["both known", { minutes: 25, km: 9.4 }, "9.4 km, 25 min drive"],
    ["under a kilometre", { minutes: 4, km: 0.24 }, "240 m, 4 min drive"],
    ["the minutes alone", { minutes: 25, km: null }, "25 min drive"],
    ["the kilometres alone", { minutes: null, km: 9.4 }, null],
    ["nothing", { minutes: null, km: null }, null],
  ])("says the drive with %s", (_, drive, said) => {
    // A figure is kept on one line with its unit.
    expect(driveLine(true, drive)?.replaceAll("\u00a0", " ") ?? null).toBe(said);
  });

  it("says an address has no pin, whatever is known of the drive", () => {
    expect(driveLine(false, { minutes: 25, km: 9.4 })).toBe(copy.noPin);
    expect(driveLine(false, { minutes: null, km: null })).toBe(copy.noPin);
  });
});
