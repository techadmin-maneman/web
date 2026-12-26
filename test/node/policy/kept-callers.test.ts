// What a caller kept from a real call may say (src/policy/kept-callers.ts). Everyone and everything in it is made up.

import { describe, expect, it } from "vitest";
import { callerAsKept, callerRefusal, LONGEST_CALLER } from "../../../src/policy/kept-callers.ts";

const ROHAN = { name: "Rohan K Bedi ji", places: ["Gurugram", "Navi Mumbai", "Lotus Court", "A", ""] };
const CALLER = { name: "Has to ask at home", part: "You have two minutes.", goes_well: "It agrees to call again" };
const refusal = (changes: Partial<typeof CALLER>) => callerRefusal({ ...CALLER, ...changes }, ROHAN);

describe("a caller kept", () => {
  it.each([
    "Say you will ask at home, and to call at 6:30.",
    "You are 34. Ask if 2 patches last a year.",
    "K, theek hai ji. Call me a bit later.",
    "Ask about beding and the lotus colour.",
  ])("may say %s", (part) => {
    expect(refusal({ part })).toBeNull();
  });

  it.each([
    ["person", "You are ROHAN."],
    ["person", "Say Mr. Bedi's wife is asking."],
    ["number", "Say 9810000062."],
    ["number", "Say 98 10 00 00 62."],
    ["number", "Say ९८१० twice."],
    ["number", "The pincode is 122 001."],
    ["place", "You live in navi  mumbai."],
    ["place", "You are at Lotus Court, first floor."],
  ] as const)("is refused for a %s in it: %s", (why, part) => {
    expect(refusal({ part })).toEqual({ at: "part", why });
  });

  it("is refused empty, too long, or with a second line where one is asked", () => {
    expect(refusal({ name: " " })).toEqual({ at: "name", why: "empty" });
    expect(refusal({ goes_well: "x".repeat(LONGEST_CALLER.goes_well + 1) })).toEqual({
      at: "goes_well",
      why: "length",
    });
    expect(refusal({ name: "One\nTwo" })).toEqual({ at: "name", why: "line_break" });
  });

  it("is kept a line each, with no empty one", () => {
    expect(callerAsKept({ ...CALLER, part: " One. \r\n\r\nTwo.\n" }).part).toBe("One.\nTwo.");
  });
});
