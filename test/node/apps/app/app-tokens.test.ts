// Each app, and the components they share (packages/ui), takes every
// colour, size and space from packages/brand, as the public site does
// (test/node/site/site-tokens.test.ts): no stylesheet writes a raw value, and every
// token one uses is defined in tokens.css or tokens-apps.css, or is a
// property the stylesheet declares for itself, as the compare's divider
// position is. What the site or the console alone sets for a shared part is in its
// own tokens, so no other carries it, and the part reads it with a value of its own
// to fall to.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rawValues } from "../../raw-values.ts";

const APPS = [
  ["the client app", "apps/app/src"],
  ["the ops console", "apps/ops/src"],
  ["the technician app", "apps/tech/src"],
  ["the apps' shared components", "packages/ui"],
] as const;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, "/");
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const tokenNames = (path: string) =>
  [...readFileSync(path, "utf8").matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1] ?? "");
const defined = new Set([
  ...tokenNames("packages/brand/tokens.css"),
  ...tokenNames("packages/brand/tokens-apps.css"),
  // The sizes each app gives its buttons, and the focus ring's colour (packages/ui/base.css).
  ...tokenNames("packages/ui/base.css"),
]);

const setByOne = new Set(["site/src/styles/tokens-site.css", "apps/ops/src/styles/tokens.css"].flatMap(tokenNames));

describe.each(APPS)("%s’s design tokens", (_app, source) => {
  // An app's own sizes, which it alone reads (apps/<app>/src/styles/tokens.css), are where its raw values are written.
  const ownTokens = `${source}/styles/tokens.css`;
  const appDefined = new Set([...defined, ...(existsSync(ownTokens) ? tokenNames(ownTokens) : [])]);
  const stylesheets = files(source).filter((path) => path.endsWith(".css") && path !== ownTokens);
  const components = files(source).filter((path) => path.endsWith(".tsx"));

  it("has stylesheets to check", () => {
    expect(stylesheets.length).toBeGreaterThan(0);
  });

  // A weight, a leading, a duration, a curve or a named colour counts as much as a px.
  it.each(stylesheets)("%s uses no raw colour, size, weight, leading or motion", (path) => {
    expect(rawValues(readFileSync(path, "utf8"))).toEqual([]);
  });

  it.each(stylesheets)("%s uses only tokens that are defined", (path) => {
    const css = readFileSync(path, "utf8");
    const own = new Set(tokenNames(path));
    const used = [...css.matchAll(/var\((--[a-z0-9-]+)(,?)/g)].map(([, name = "", falls]) => ({ name, falls }));
    const fallsBack = ({ name, falls }: (typeof used)[number]) =>
      source === "packages/ui" && falls === "," && setByOne.has(name);
    const missing = used.filter((each) => !appDefined.has(each.name) && !own.has(each.name) && !fallsBack(each));
    expect(missing.map(({ name }) => name)).toEqual([]);
  });

  it.each(components)("%s sets no inline style, which the policy would refuse", (path) => {
    expect(readFileSync(path, "utf8")).not.toMatch(/\bstyle=\{/);
  });
});
