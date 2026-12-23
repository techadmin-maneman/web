// The list of every line the Words page may change (scripts/lib/words-catalogue.ts) is src/config/words.json, which the
// API reads; it fails here until `npm run words` writes it again after the copy changes.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wordsCatalogue, wordsFile } from "../../../scripts/lib/words-catalogue.ts";

describe("the Words page's lines", () => {
  const lines = wordsCatalogue();

  it("are src/config/words.json as it stands", () => {
    expect(readFileSync("src/config/words.json", "utf8")).toBe(wordsFile());
  });

  it("each have a key of their own", () => {
    expect(new Set(lines.map((line) => line.key)).size).toBe(lines.length);
  });

  it("leave out the legal pages, the consent notices and anything that is not copy", () => {
    const keys = lines.map((line) => line.key);
    expect(keys.some((key) => key.startsWith("site:legal") || key.startsWith("site:notices"))).toBe(false);
    expect(lines.some((line) => /^[/#]|\.(?:jpe?g|png|webp)$/.test(line.text))).toBe(false);
    expect(lines.some((line) => /^\{[a-zA-Z]+\}$/.test(line.text))).toBe(false);
  });

  it("leave out llms.txt's words, which no publish reaches", () => {
    expect(lines.some((line) => line.key.startsWith("site:pages/llmsWords"))).toBe(false);
  });

  it("leave out the one visit's length, which Settings sets", () => {
    expect(lines.map((line) => line.key)).not.toContain("site:service/visitLength.oneVisit");
    expect(lines.map((line) => line.key)).toContain("site:service/visitLength.consultation");
  });

  // The page keeps "9–12 months" on one line; a review read the same words, so the line stays read.
  it("count a line read in a review as read, its figure and word kept on one line since", () => {
    const line = lines.find((each) => each.key === "site:home/comparison.rows.1.cells.0");
    expect(line).toMatchObject({ text: "9–12\u00a0months", reviewed: true });
  });

  it("hold the site's copy and the after-hours reply, and no message a flow sends", () => {
    expect(lines.filter((line) => line.surface === "site").length).toBeGreaterThan(400);
    expect(lines.filter((line) => line.surface === "message").map((line) => line.key)).toEqual([
      "message:care_after_hours_v1",
    ]);
  });
});
