// The guides and the cities page (site/src/content/guides.ts): each at an address of its own, described for a search
// engine within what it shows, and no price typed into any of them.

import { describe, expect, it } from "vitest";
import { cityRewrites, guideRewrites, newGuides } from "../../../site/src/content/guide-drafts.ts";
import { areasPage, guides } from "../../../site/src/content/guides.ts";
import { cityWordsFor, guidesAfter, guidesFor } from "../../../site/src/lib/guides.ts";
import { publishProblems } from "../../../site/src/lib/publish-gate.ts";

const everyGuide = [...guides, ...guidesFor("staging")];

describe("wording awaiting approval", () => {
  it("never reaches production: neither a guide's new words, a new guide nor a city's", () => {
    expect(guidesFor("production")).toEqual(guides.filter((guide) => guide.publish));
    for (const city of Object.keys(cityRewrites)) expect(cityWordsFor("production", city)).toBeUndefined();
  });

  it("stands in on staging, tagged as unpublished", () => {
    const staged = guidesFor("staging");
    for (const slug of [...Object.keys(guideRewrites), ...newGuides.map((guide) => guide.slug)]) {
      const guide = staged.find((each) => each.slug === slug);
      expect(guide?.publish, slug).toBe(false);
      expect(guide?.questions?.length, slug).toBeGreaterThan(2);
    }
    expect(staged.length).toBe(guides.length + newGuides.length);
  });

  it("sets each comparison beneath a section the guide has, a cell for every column", () => {
    for (const guide of everyGuide) {
      if (guide.compare === undefined) continue;
      expect(guide.sections.map((section) => section.heading)).toContain(guide.compare.after);
      for (const row of guide.compare.rows) expect(row.cells.length, row.label).toBe(guide.compare.columns.length);
    }
  });
});

describe("the guides", () => {
  it("each have an address of their own, in lower-case words", () => {
    const slugs = guidesFor("staging").map((guide) => guide.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
  });

  it("each link the others in turn, never themselves", () => {
    for (const environment of ["staging", "production"] as const) {
      const slugs = guidesFor(environment).map((guide) => guide.slug);
      for (const [at, slug] of slugs.entries()) {
        const after = guidesAfter(environment, slug).map((guide) => guide.slug);
        expect(after, slug).toEqual([...slugs.slice(at + 1), ...slugs.slice(0, at)]);
      }
    }
  });

  it("are described within the 160 characters a search engine shows", () => {
    for (const page of [...everyGuide, ...Object.values(cityRewrites), areasPage])
      expect(page.description.length, page.description).toBeLessThanOrEqual(160);
  });

  it("each answer under at least two headings", () => {
    for (const guide of everyGuide) {
      expect(guide.sections.length, guide.slug).toBeGreaterThanOrEqual(2);
      for (const section of guide.sections) expect(section.paragraphs.length, section.heading).toBeGreaterThan(0);
    }
  });

  it("type no price, which the publish gate would refuse", () => {
    const priced = publishProblems(undefined, undefined, [everyGuide, cityRewrites, areasPage]).filter((line) =>
      line.startsWith("a price is typed by hand"),
    );
    expect(priced).toEqual([]);
  });
});
