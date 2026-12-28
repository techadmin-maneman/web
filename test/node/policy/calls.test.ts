// What an AI call comes to (src/policy/calls.ts), and that only the provider's own file says who places it.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CALL_ENDS } from "../../../src/config/my-data-words.ts";
import { timeline } from "../../../apps/ops/src/content/timeline.ts";
import { answersOf, CALL_RESULTS, HUNG_UP, isTriedAgain, keptNote } from "../../../src/policy/calls.ts";
import type { Ask } from "../../../src/policy/flow-asks.ts";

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

  it("are taken from text too, as a provider writes a yes and a number", () => {
    expect(answersOf(ASKS, { wears: "false", years: " 3.5 " })).toEqual({ wears: false, years: 3.5 });
  });

  it("are not known where one is missing, of another type, or was never asked", () => {
    const given = { wears: "yes", day: "2027-02-30", years: "3 or so", why: "  ", hair: "Curly", extra: true };
    expect(answersOf(ASKS, given)).toEqual({});
  });

  it("has a time of day, for a kind that asks one, only as one", () => {
    const time = [{ key: "at", name: "Time", type: "time" as const }];
    expect(answersOf(time, { at: "16:30" })).toEqual({ at: "16:30" });
    for (const at of ["4 pm", "24:00", "16:60", 1630, null]) expect(answersOf(time, { at })).toEqual({});
  });
});

it("has words in its person's own data for each thing a call can come to", () => {
  expect(Object.keys(CALL_ENDS).toSorted()).toEqual([...CALL_RESULTS, HUNG_UP].toSorted());
});

describe("the note of a call", () => {
  it("is kept whole where it is short, and none where it is blank", () => {
    expect(keptNote(" Wants a demo on Saturday. ")).toBe("Wants a demo on Saturday.");
    expect(keptNote("  ")).toBeNull();
    expect(keptNote(null)).toBeNull();
  });

  it("is cut after a whole word where it runs on, for it stands under a task", () => {
    const kept = keptNote("Wants a demo soon. ".repeat(60)) ?? "";
    expect(kept.length).toBeLessThanOrEqual(240);
    expect(kept).toMatch(/(Wants|a|demo|soon\.)…$/);
    expect(keptNote("x".repeat(900))).toHaveLength(240);
  });
});

it("is never said not to have connected where somebody answered", () => {
  const { cameTo, what } = timeline.call;
  expect(cameTo("failed", 0)).toBe("Couldn’t connect");
  expect(cameTo("failed", 44)).toBe("Answered, result not known");
  expect(what("failed", 44)).toBe("Assistant’s call, answered, result not known");
  expect(cameTo("done", 44)).toBe("Spoke to them");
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
