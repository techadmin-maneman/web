// The guides and the cities page (site/src/content/guides.ts): each at an address of its own, described for a search
// engine within what it shows, and no price typed into any of them.

import { describe, expect, it } from "vitest";
import { areasPage, cityWords, guides } from "../../../site/src/content/guides.ts";
import { termsIn } from "../../../site/src/lib/guide-terms.ts";
import { publishProblems } from "../../../site/src/lib/publish-gate.ts";
import { llmsText } from "../../../site/src/lib/llms.ts";
import { pageDates } from "../../../site/src/lib/page-dates.ts";

describe("the guides", () => {
  it("each have an address of their own, in lower-case words", () => {
    const slugs = guides.map((guide) => guide.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
  });

  it("are all in production's sitemap and llms.txt, as Gurgaon's own words are in its sitemap", () => {
    const dates = pageDates("production", ["Gurgaon"]);
    const listed = llmsText("production");
    for (const guide of guides) {
      expect(dates.get(`/guides/${guide.slug}`), guide.slug).toBe(guide.updated);
      expect(listed, guide.slug).toContain(`(https://maneman.in/guides/${guide.slug}): ${guide.description}`);
    }
    expect(dates.get("/areas/gurgaon")).toBe(cityWords.Gurgaon?.updated);
  });

  it("name the terms a section explains, and take no sentence for one", () => {
    const named = (slug: string) =>
      (guides.find((guide) => guide.slug === slug)?.sections ?? []).flatMap((section) =>
        termsIn(section.paragraphs).flatMap((term) => term?.term ?? []),
      );
    const range = ["Essential", "Active", "Natural", "Celebrity"];
    expect(named("hair-patch-for-men")).toEqual(["The front and temples", "The crown", "The whole top", ...range]);
    expect(named("what-a-hair-patch-costs")).toEqual([
      ...["Mono", "Lace", "Silk", "Thin skin"],
      ...["Rinse after a swim", "Keep heat low", "Keep oil off the hairline", "Keep your service visits"],
    ]);
    // Its first section opens with a sentence that has a colon of its own.
    const materials = named("hair-patch-materials");
    expect(materials.slice(0, 4)).toEqual(["Lace", "Mono", "Skin", "Silk, multi-layer"]);
    expect(materials).toContain("80%, light");
  });

  it("compare with a cell for every column", () => {
    const compared = guides.flatMap((guide) => guide.sections).flatMap((section) => section.compare ?? []);
    expect(compared.length).toBeGreaterThan(0);
    for (const { columns, rows } of compared)
      for (const row of rows) expect(row.cells.length, row.label).toBe(columns.length);
  });

  it("are described within the 160 characters a search engine shows", () => {
    for (const page of [...guides, ...Object.values(cityWords), areasPage])
      expect(page.description.length, page.description).toBeLessThanOrEqual(160);
  });

  it("each answer under at least two headings", () => {
    for (const guide of guides) {
      expect(guide.sections.length, guide.slug).toBeGreaterThanOrEqual(2);
      for (const section of guide.sections) expect(section.paragraphs.length, section.heading).toBeGreaterThan(0);
    }
  });

  it("type no price, which the publish gate would refuse", () => {
    const priced = publishProblems(undefined, undefined, [guides, cityWords, areasPage]).filter((line) =>
      line.startsWith("a price is typed by hand"),
    );
    expect(priced).toEqual([]);
  });
});
