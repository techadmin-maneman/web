// The printed care card (scripts/build/care-card-words.ts) names the policy it was made from, and opens it.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARE_CARD_MARK, careCard, careCardMark } from "../../../scripts/build/care-card-words.ts";
import { aftercarePolicy } from "../../../site/src/content/site/aftercare.ts";

describe("the printed care card", () => {
  it("names the Aftercare Policy in force: a new version needs the card checked and made again", () => {
    expect(careCard.policy).toEqual(aftercarePolicy.version);
    expect(careCard.policyName).toBe(aftercarePolicy.title);
  });

  it("opens with the same hours of keeping dry as the policy", () => {
    expect(careCard.front[0]?.heading).toBe(aftercarePolicy.sections[0]?.heading);
  });

  it("is printed from the words as they stand: changed words need node scripts/build/make-care-card.ts", () => {
    expect(readFileSync(CARE_CARD_MARK, "utf8").trim()).toBe(careCardMark());
  });

  it("opens the policy's page, at the address it prints", () => {
    expect(careCard.link).toBe(`https://${careCard.shownLink}`);
    expect(new URL(careCard.link).pathname).toBe("/aftercare");
  });
});
