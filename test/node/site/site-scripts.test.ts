// A page of the site with no island draws the shared parts (packages/ui) to plain HTML and ships no script for them: a
// part given a client: word on such a page, or on what every page has, would send every visitor its code.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCE = "site/src";
const files = (readdirSync(SOURCE, { recursive: true }) as string[])
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".astro"));
/** A part of the shared library an Astro file imports, and whether it is woken by a script there. */
const woken = (text: string): string[] =>
  [...text.matchAll(/import \{([^}]*)\} from "@maneman\/ui\//g)]
    .flatMap(([, names = ""]) => names.split(",").map((name) => name.trim()))
    .filter((name) => new RegExp(`<${name}\\b[^>]*\\sclient:`).test(text));
const islandsOf = (text: string): number => text.match(/\sclient:\w+/g)?.length ?? 0;

describe("the shared parts on the site's pages", () => {
  it("are drawn with no script of their own", () => {
    const found = files.flatMap((file) =>
      woken(readFileSync(`${SOURCE}/${file}`, "utf8")).map((part) => `${file} ${part}`),
    );
    expect(found).toEqual([]);
  });

  it("would catch one that is woken", () => {
    const page =
      'import { Button, ButtonLink } from "@maneman/ui/Button";\n<Button variant="gold" client:load>Go</Button>';
    expect(woken(page)).toEqual(["Button"]);
  });

  it("leave what every page draws with no island", () => {
    const frame = files.filter((file) =>
      /^(layouts|components)\/(Site|TextPage|Header|Footer|ConsentBar|StickyBar)\.astro$/.test(file),
    );
    expect(frame).toHaveLength(6);
    expect(frame.filter((file) => islandsOf(readFileSync(`${SOURCE}/${file}`, "utf8")) > 0)).toEqual([]);
  });
});
