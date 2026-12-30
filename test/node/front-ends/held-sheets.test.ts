// A sheet of the client's or the technician's app that sends stays open until it is answered (packages/ui/Sheet.tsx,
// `held`): left while its answer was on its way, it was gone before it could say what came of it.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Those that may be left while they work, each with why. */
const MAY_BE_LEFT: Readonly<Record<string, string>> = {
  "apps/app/src/booking/BookingSheet.tsx": "closed before it is paid for, it lets the held time go",
  "apps/app/src/booking/ChangeSheet.tsx":
    "it shows the terms and what came of them; the question between them sends, and holds itself open",
  "apps/app/src/refer/ShareSheet.tsx": "it makes a picture to share, and tells its page what changed as it closes",
  "apps/tech/src/frame/Safety.tsx": "a person in danger may always put it away; an SOS that fails opens it again",
  "apps/tech/src/job/Reschedule.tsx": "the SOS is behind it, and the card says what came of the ask",
  "apps/tech/src/me/MeScreen.tsx": "it holds the two ways to ops alone; what is busy is its page's Sign out",
  "apps/tech/src/steps/Advance.tsx": "it shows the figures alone; the question after it sends, and holds itself open",
  "apps/tech/src/steps/ServiceInstead.tsx":
    "it shows the offer alone; the question after it sends, and holds itself open",
};

const SENDS = execFileSync("git", ["ls-files", "--", "apps/app/src/*.tsx", "apps/tech/src/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "")
  .map((file) => [file, readFileSync(file, "utf8")] as const)
  .filter(([, code]) => /<Sheet\b/.test(code) && /\b(useOneAtATime|busy|sending)\b/.test(code));

describe("a sheet that sends", () => {
  it("is found, so the check below checks something", () => {
    expect(SENDS.length).toBeGreaterThanOrEqual(10);
  });

  it("stays open until it is answered, but for those that say why not", () => {
    const left = SENDS.filter(([, code]) => !/\bheld=\{/.test(code)).map(([file]) => file);
    expect(left).toEqual(Object.keys(MAY_BE_LEFT));
  });
});
