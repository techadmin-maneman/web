// The hair systems' pages (site/src/content/hair-systems.ts, site/src/lib/hair-systems.ts): the range's four, in its
// order and saying what its table says, with no price, no model and none of the words ruled out
// (docs/decisions/0373-the-hair-system-pages.md).

import { describe, expect, it } from "vitest";
import * as copy from "../../../site/src/content/hair-systems.ts";
import { range } from "../../../site/src/content/site.ts";
import {
  againstOthers,
  detailsOf,
  givesAwayRows,
  hairSystemPath,
  rangeRows,
} from "../../../site/src/lib/hair-systems.ts";
import { LANDINGS, landingPath } from "../../../src/policy/campaign-links.ts";
import { publishProblems } from "../../../site/src/lib/publish-gate.ts";

const { hairSystems, rangePage } = copy;
const slugs = hairSystems.map((system) => system.slug);
const words = JSON.stringify(copy);

const detail = (system: copy.HairSystem, label: string) =>
  detailsOf(system).find((each) => each.label === label)?.value;

describe("the hair systems' pages", () => {
  it("are the range's four, by the product guide's names and in its order", () => {
    expect(hairSystems.map((system) => system.name)).toEqual(["Essential", "Active", "Natural", "Celebrity"]);
    expect(slugs).toEqual(["essential", "active", "natural", "celebrity"]);
  });

  it("can each be where a campaign link lands", () => {
    for (const slug of slugs) expect(landingPath(slug, null)).toBe(hairSystemPath(slug));
    expect([...LANDINGS]).toEqual(expect.arrayContaining(slugs));
  });

  it("are titled and described for a search engine, each within what it shows", () => {
    const pages = [rangePage, ...hairSystems];
    expect(new Set(pages.map((page) => page.pageTitle)).size).toBe(pages.length);
    expect(new Set(pages.map((page) => page.description)).size).toBe(pages.length);
    for (const page of pages) {
      expect(page.pageTitle.length, page.pageTitle).toBeLessThanOrEqual(60);
      expect(page.description.length, page.description).toBeLessThanOrEqual(160);
    }
  });

  it("name no price, and no model by its code", () => {
    expect(publishProblems(undefined, undefined, [copy]).filter((line) => line.includes("typed by hand"))).toEqual([]);
    expect(words).not.toMatch(/\b(?:[A-Z]+\d|\d+[A-Z])[A-Z\d]*\b/);
  });

  it("give every one 100% real human hair and a bleached lace front, Celebrity's included", () => {
    for (const system of hairSystems) {
      expect(detail(system, "Hair"), system.name).toBe("100% real human hair");
      expect(detail(system, "Hairline"), system.name).toBe("Lace front, knots bleached");
      expect(system.parts[1]?.title, system.name).toBe("A bleached lace front");
    }
  });

  it("say of each what the range's table says of it", () => {
    for (const [at, system] of hairSystems.entries()) {
      for (const label of ["Base", "Lasts", "Service visit"]) {
        const cell = range.rows.find((row) => row.label === label)?.cells[at] ?? "";
        expect(cell, label).not.toBe("");
        // Celebrity's page adds how thin its base is.
        expect(detail(system, label)?.startsWith(cell), `${system.name}, ${label}`).toBe(true);
      }
    }
  });

  it("give no detail twice, and none empty", () => {
    for (const system of hairSystems) {
      const details = detailsOf(system);
      expect(new Set(details.map((each) => each.label)).size, system.name).toBe(details.length);
      for (const each of details) expect(each.value, `${system.name}, ${each.label}`).not.toBe("");
    }
    // A hair system with no rim of its own, or no weight from its supplier, says nothing of it.
    expect(hairSystems.map((system) => detail(system, "Rim") !== undefined)).toEqual([true, true, true, false]);
    expect(hairSystems.map((system) => detail(system, "Weight") !== undefined)).toEqual([true, true, false, true]);
  });

  it("send a visitor to look at another, never at itself", () => {
    for (const system of hairSystems) {
      expect(system.lookAt.length).toBe(2);
      for (const other of system.lookAt) {
        expect(slugs).toContain(other.slug);
        expect(other.slug).not.toBe(system.slug);
      }
    }
  });

  it("ask no question twice on a page", () => {
    for (const system of hairSystems) {
      const asked = system.questions.map((question) => question.q);
      expect(new Set(asked).size, system.name).toBe(asked.length);
      expect(asked).toContain("When do I hear the price?");
    }
  });

  // The Words page sets a line on its own object: one shared by two pages would change both.
  it("share no object between two pages, so the Words page can change one page's words alone", () => {
    const objects = hairSystems.flatMap((system) => [
      ...system.questions,
      ...system.parts,
      system.against.knots,
      system.against.edge,
    ]);
    expect(new Set<object>(objects).size).toBe(objects.length);
  });
});

describe("the comparisons", () => {
  it("set one hair system last, against the other three, with the range's own answers", () => {
    const [, active] = hairSystems;
    if (active === undefined) throw new Error("no Active");
    const { columns, rows } = againstOthers(active);
    expect(columns).toEqual(["Essential", "Natural", "Celebrity", "Active"]);
    expect(rows.map((row) => row.label)).toEqual(range.rows.map((row) => row.label));
    expect(rows.find((row) => row.label === "Base")?.cells).toEqual([
      "Fine mono",
      "Silk over lace",
      "Thin skin",
      "French lace",
    ]);
  });

  it("add the knots, the rim and the density to the range after its base", () => {
    expect(rangeRows().map((row) => row.label)).toEqual([
      "Made for",
      "Base",
      "Knots",
      "Rim",
      "Density",
      "Hairline",
      "Breathes",
      "Lasts",
      "Service visit",
    ]);
    for (const row of rangeRows()) expect(row.cells, row.label).toHaveLength(4);
  });

  it("say what gives a poor one away against each of ours, and against them all", () => {
    const all = givesAwayRows();
    expect(all.map((row) => row.label)).toEqual(["The hairline", "The knots", "The hair", "How much of it", "The fit"]);
    for (const system of hairSystems) {
      const rows = givesAwayRows(system);
      expect(rows.map((row) => row.label)).toEqual([
        "The hairline",
        "The knots",
        "The hair",
        "How much of it",
        "The edge",
        "The fit",
      ]);
      expect(rows[1]?.cells, system.name).toEqual([system.against.knots.poor, system.against.knots.ours]);
    }
    for (const row of [...all, ...hairSystems.flatMap((system) => givesAwayRows(system))]) {
      expect(row.cells).toHaveLength(2);
      for (const cell of row.cells) expect(cell).not.toBe("");
    }
  });
});
