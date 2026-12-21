// The Marketing page's counted words at one and at more (apps/ops/src/content/marketing.ts): a day chosen alone is set
// against the day before, and a count of one opens one lead or one first fit, never "1 days" or "1 leads".

import { describe, expect, it } from "vitest";
import { marketing } from "../../../../apps/ops/src/content/marketing.ts";

const steps = Object.keys(marketing.people.steps) as (keyof typeof marketing.people.steps)[];

describe("the Marketing page's counts", () => {
  it("say one day and one person in the singular", () => {
    expect(marketing.against(1, "18 Jan")).not.toMatch(/\b1\sdays\b/);
    expect(marketing.byDay.before(1)).not.toMatch(/\b1\sdays\b/);
    for (const step of steps)
      expect(marketing.people.title(1, step, "Meta Ads")).not.toMatch(/\b1\s(leads|first\sfits)\b/);
  });

  it("say more than one day and person in the plural", () => {
    expect(marketing.against(7, "6 to 12 Jan")).toMatch(/\b7\sdays\b/);
    expect(marketing.byDay.before(31)).toMatch(/\b31\sdays\b/);
    expect(marketing.people.title(2, "leads", "Meta Ads")).toMatch(/\b2\sleads\b/);
    expect(marketing.people.title(2, "fits", "Meta Ads")).toMatch(/\b2\sfirst\sfits\b/);
  });
});
