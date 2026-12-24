// What the call library says of the site is src/config/library.json (scripts/lib/library-catalogue.ts), and the item
// made from it (src/domain/calls/library-site.ts) follows the words published, the rules in Settings and the areas.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { libraryCatalogue, libraryFile } from "../../../scripts/lib/library-catalogue.ts";
import { guides } from "../../../site/src/content/guides.ts";
import { partText, siteParts } from "../../../src/domain/calls/library-site.ts";
import type { RulesNow, Served } from "../../../src/policy/library-rules.ts";
import { LATE_CHANGE_CHARGES } from "../../../src/policy/moving-a-visit.ts";
import { holdsPrice } from "../../../src/policy/price-figures.ts";
import { REFERRAL_REWARD } from "../../../src/policy/referral-reward.ts";

const RULES: RulesNow = {
  noticeHours: 24,
  lateCharges: LATE_CHANGE_CHARGES,
  referral: REFERRAL_REWARD,
  servicesOthers: true,
};
const SERVED: Served = {
  cities: ["Gurgaon", "Delhi"],
  areas: { Gurgaon: ["DLF Phase 1", "Sector 45"], Delhi: ["Saket"] },
  pincodes: { Gurgaon: ["122002", "122003"], Delhi: ["110017"] },
};
const siteText = (...site: Parameters<typeof siteParts>) =>
  siteParts(...site)
    .map(partText)
    .join("\n\n");
const textWith = (changed: { published?: Record<string, string>; rules?: Partial<RulesNow> } = {}) =>
  siteText(changed.published ?? {}, { ...RULES, ...changed.rules }, SERVED);

/** The lines under one title. */
const under = (title: string, text: string): string[] =>
  text
    .split("\n\n")
    .map((part) => part.split("\n"))
    .find(([first]) => first === title)
    ?.slice(1) ?? [];

describe("what the call library says of the site", () => {
  it("is src/config/library.json as it stands", () => {
    expect(readFileSync("src/config/library.json", "utf8")).toBe(libraryFile());
  });

  it("covers how it works, each hair patch, aftercare and the guides", () => {
    const titles = libraryCatalogue().map((section) => section.title);
    expect(titles).toEqual(
      expect.arrayContaining([
        "How it works",
        "The guarantee",
        "Questions",
        "Mane Man Essential",
        "Mane Man Active",
        "Mane Man Natural",
        "Mane Man Celebrity",
        "Aftercare: Every day",
        "Looking after a hair patch",
      ]),
    );
  });

  it("holds no price, on the site's real copy", () => {
    expect(holdsPrice(textWith())).toBe(false);
  });

  it("leaves out the guide on cost, what the other guides say of it, and what other treatments cost", () => {
    const text = textWith();
    const onCost = guides.filter((guide) => /\bcost\b/i.test(guide.title));
    expect(onCost.length).toBeGreaterThan(0);
    for (const guide of onCost) expect(text).not.toContain(guide.title);
    expect(text).not.toContain("What each one costs");
    expect(under("Beside a transplant and medication", text).join()).not.toMatch(/cost|quoted/i);
  });

  it("leaves no key and no gap to fill in the text", () => {
    expect(textWith()).not.toMatch(/[{}]|undefined/);
  });

  it("stays under two thirds of what one file may hold, so a kind has room for its files", () => {
    expect(textWith().length).toBeLessThan(30_000);
  });
});

describe("the item made from it", () => {
  it("says the words last published in place of the code's", () => {
    const published = { "site:home/faq.items.3.a": "Yes to all three. Rinse it after the pool." };
    expect(under("Questions", textWith()).join("\n")).toContain("Heavy sweating is fine.");
    const questions = under("Questions", textWith({ published })).join("\n");
    expect(questions).toContain("Yes to all three. Rinse it after the pool.");
    expect(questions).not.toContain("Heavy sweating is fine.");
  });

  it("takes no notice of a published line it does not hold", () => {
    expect(textWith({ published: { "site:home/hero.title": "Another title" } })).toBe(textWith());
  });

  it("says until when a visit is free to move, and what each kind costs after", () => {
    expect(under("Moving or cancelling a visit", textWith({ rules: { noticeHours: 36 } }))).toEqual([
      "A visit can be moved or cancelled in the app, or by asking us on WhatsApp.",
      "It is free until 36 hours before the visit.",
      "After that, a demo is still free to move or cancel.",
      "After that, a first fit or a new hair patch has a late fee.",
      "After that, what was paid for a service visit is not given back, and a free visit is used up.",
    ]);
  });

  it("says moving is free at any time once no kind is charged", () => {
    const free = { consultation: "nothing", first_fit: "nothing", replacement: "nothing", service: "nothing" } as const;
    expect(under("Moving or cancelling a visit", textWith({ rules: { lateCharges: free } }))).toEqual([
      "A visit can be moved or cancelled in the app, or by asking us on WhatsApp.",
      "It is free at any time.",
    ]);
  });

  it("says whether another brand's hair patch is serviced, as it is on sale", () => {
    const title = "A hair patch from another brand";
    expect(under(title, textWith())[0]).toBe("We service a hair patch from another brand, at home.");
    expect(under(title, textWith({ rules: { servicesOthers: false } }))).toEqual([
      "We service only the hair patches we supply.",
    ]);
  });

  it.each([
    [
      { referrer_visits: 3, friend_visits: 1, valid_days: 365 },
      "Once an invited friend’s first fit is done, whoever invited them gets 3 free service visits and the friend gets 1 free service visit.",
    ],
    [
      { referrer_visits: 0, friend_visits: 2, valid_days: 90 },
      "Once an invited friend’s first fit is done, the friend gets 2 free service visits.",
    ],
    [{ referrer_visits: 0, friend_visits: 0, valid_days: 90 }, "There is no reward for inviting a friend now."],
  ])("says what a referral earns: %o", (referral, first) => {
    expect(under("Inviting a friend", textWith({ rules: { referral } }))[0]).toBe(first);
  });

  it("names the cities served, and the areas and the pincodes in each", () => {
    expect(under("Areas served", textWith())).toEqual([
      "We come to homes in Gurgaon and Delhi, by pincode.",
      "Gurgaon: DLF Phase 1, Sector 45.",
      "Pincodes in Gurgaon: 122002, 122003.",
      "Delhi: Saket.",
      "Pincodes in Delhi: 110017.",
    ]);
    expect(siteText({}, RULES, { cities: [], areas: {}, pincodes: {} })).toMatch(/No area is open yet\.$/);
  });
});
