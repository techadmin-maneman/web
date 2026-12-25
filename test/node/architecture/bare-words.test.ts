// What does something is a button with a box (packages/ui/Button.tsx); what goes to another page is an underlined link
// (packages/ui/TextLink.tsx). A TextButton, underlined words that act, is for one thing: a record's name in a list, or a
// piece of content, that opens it. The console's are counted file by file in ./console-action-icons.test.ts. Each count
// here only falls.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** How many each surface has: the console's names in lists, and the site's, whose own words wait to be drawn again. */
const LEFT = { "apps/app/src": 0, "apps/tech/src": 0, "packages/ui": 0, "apps/ops/src": 48, "site/src": 11 } as const;

const count = (directory: string): number =>
  readdirSync(directory, { withFileTypes: true }).reduce((total, entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return total + (entry.name === "shown" ? 0 : count(path));
    if (!entry.name.endsWith(".tsx")) return total;
    return total + (readFileSync(path, "utf8").match(/^\s*(?!\/\/).*<TextButton\b/gm) ?? []).length;
  }, 0);

describe("words that act", () => {
  it("have a box, but for a record's name", () => {
    expect(Object.fromEntries(Object.keys(LEFT).map((surface) => [surface, count(surface)]))).toEqual(LEFT);
  });
});
