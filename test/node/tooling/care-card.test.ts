// The printed care card (scripts/build/care-card-words.ts) names the policy it was made from, and opens it.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARE_CARD_MARK, careCard, careCardMark } from "../../../scripts/build/care-card-words.ts";
import { guides } from "../../../site/src/content/guides.ts";
import { aftercarePolicy } from "../../../site/src/content/site/aftercare.ts";

describe("the printed care card", () => {
  it("names the Aftercare Policy in force: a new version needs the card checked and made again", () => {
    expect(careCard.policy).toEqual(aftercarePolicy.version);
    expect(careCard.policyName).toBe(aftercarePolicy.title);
  });

  it("opens with the same hours of keeping dry as the policy", () => {
    expect(careCard.front[0]?.heading).toBe(aftercarePolicy.sections[0]?.heading);
  });

  it.each([
    ["how long to keep it dry", /48\shours/i, /24|72/],
    ["washing in the first week", /first week, shampoo (it )?twice at most/i, null],
    ["how often to have a service visit", /about once a month, or every two weeks if your scalp is oily/i, null],
    ["when to see a doctor", /redness, burning, swelling or a rash.*see a doctor too/i, null],
  ])("says the same as the policy of %s", (_point, says, never) => {
    const policy = aftercarePolicy.sections.flatMap((section) => [
      section.heading,
      ...section.blocks.map((block) => JSON.stringify(block)),
    ]);
    const card = [...careCard.front, ...careCard.back].flatMap((section) => [section.heading, ...section.lines]);
    for (const words of [policy, card]) {
      expect(words.some((line) => says.test(line))).toBe(true);
      if (never !== null) expect(words.filter((line) => never.test(line))).toEqual([]);
    }
  });

  it("agrees with the guides, wherever one says how long to keep it dry or how often to have a visit", () => {
    const said = JSON.stringify(guides);
    expect(said.match(/dry for (the first )?[^.,]*?hours/gi)?.every((words) => /\b48\shours/.test(words))).toBe(true);
    expect(said).toMatch(/about once a month/i);
  });

  it("is printed from the words as they stand: changed words need node scripts/build/make-care-card.ts", () => {
    expect(readFileSync(CARE_CARD_MARK, "utf8").trim()).toBe(careCardMark());
  });

  it("opens the policy's page, at the address it prints", () => {
    expect(careCard.link).toBe(`https://${careCard.shownLink}`);
    expect(new URL(careCard.link).pathname).toBe("/aftercare");
  });
});
