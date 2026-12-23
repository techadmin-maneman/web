// What an AI call comes to (src/policy/calls.ts), and that only the provider's own file says who places it.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CALL_ENDS } from "../../../src/config/my-data-words.ts";
import { answersOf, CALL_RESULTS, isTriedAgain } from "../../../src/policy/calls.ts";
import type { Ask } from "../../../src/policy/flows.ts";

const ASKS: Ask[] = [
  { key: "wears", name: "Wears one now", type: "yes_no" },
  { key: "day", name: "Best day", type: "day" },
  { key: "years", name: "For how long", type: "number" },
  { key: "why", name: "Why now", type: "words" },
  { key: "hair", name: "Hair", type: "one_of", options: ["Straight", "Wavy"] },
];

describe("the answers a call gives", () => {
  it("are kept where each fits what was asked", () => {
    const given = { wears: false, day: "2027-02-28", years: 3, why: " A wedding ", hair: "Wavy" };
    expect(answersOf(ASKS, given)).toEqual({ ...given, why: "A wedding" });
  });

  it("are not known where one is missing, of another type, or was never asked", () => {
    const given = { wears: "yes", day: "2027-02-30", years: "3", why: "  ", hair: "Curly", extra: true };
    expect(answersOf(ASKS, given)).toEqual({});
  });
});

it("has words in its person's own data for each thing a call can come to", () => {
  expect(Object.keys(CALL_ENDS).toSorted()).toEqual(CALL_RESULTS.toSorted());
});

describe("a call that reached nobody", () => {
  it("is tried again while tries are left", () => {
    for (const result of ["no_answer", "busy", "voicemail", "failed"] as const) {
      expect(isTriedAgain({ result, seconds: 0 }, { made: 1, most: 2 })).toBe(true);
      expect(isTriedAgain({ result, seconds: 0 }, { made: 2, most: 2 })).toBe(false);
    }
  });

  it("is not the one where somebody spoke, however it ended", () => {
    expect(isTriedAgain({ result: "failed", seconds: 12 }, { made: 1, most: 3 })).toBe(false);
    expect(isTriedAgain({ result: "call_later", seconds: 12 }, { made: 1, most: 3 })).toBe(false);
  });
});

describe("who places the calls", () => {
  it("is named in the provider's own folder and in configuration alone", () => {
    const files = ["src", "apps", "packages"].flatMap((folder) =>
      readdirSync(folder, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.(ts|tsx)$/.test(file) && !/node_modules|[\\/]dist[\\/]/.test(file))
        .map((file) => join(folder, file).replaceAll("\\", "/")),
    );
    const naming = files.filter((file) => /bolna/i.test(readFileSync(file, "utf8")));
    const allowed = /^src\/(providers\/calling\/|config\/environments\.ts$|worker-configuration\.d\.ts$)/;
    expect(naming.filter((file) => !allowed.test(file))).toEqual([]);
  });
});
