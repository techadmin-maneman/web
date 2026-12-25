// The list of everyday words (src/policy/everyday-words.ts), held against every set of what none may be: it is all that
// stands between what somebody wrote and whoever places our calls.

import { describe, expect, it } from "vitest";
import { EVERYDAY } from "../../../src/policy/everyday-words.ts";
import { HEALTH, MONEY, NAMES, NUMBERS, ORDERS, WAYS_IN } from "./words-kept-back.ts";

describe("no everyday word is", () => {
  it.each([
    ["a name", NAMES, 1500],
    ["a number", NUMBERS, 70],
    ["of money", MONEY, 100],
    ["of health", HEALTH, 100],
    ["of a way in or a place", WAYS_IN, 100],
    ["an order", ORDERS, 80],
  ])("%s", (_, words, atLeast) => {
    expect(new Set(words).size).toBeGreaterThanOrEqual(atLeast);
    expect(words.filter((word) => EVERYDAY.has(word))).toEqual([]);
  });

  it('anything but one word in small English letters, of two or more but for "a" and "i"', () => {
    expect([...EVERYDAY].filter((word) => !/^(?:[ai]|[a-z]{2,})$/.test(word))).toEqual([]);
    expect(EVERYDAY.size).toBeGreaterThan(1000);
  });
});
