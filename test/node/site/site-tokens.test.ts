// Every colour, size and space on the site comes from packages/brand/tokens.css or the site's own
// site/src/styles/tokens-site.css: no component writes a raw colour, px, vw or em value, and every token a
// component uses is defined in one of them. The site does not use the apps' layer.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rawValues } from "../raw-values.ts";

const SOURCE = "site/src";
const TOKENS = "packages/brand/tokens.css";
/** The shared parts' own sizes, a field's gap among them, which the site takes with them (site/src/styles/global.css). */
const SHARED_TOKENS = "packages/ui/base.css";
/** The site's own layer, where its values are written, as tokens.css's are. */
const SITE_TOKENS = "site/src/styles/tokens-site.css";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, "/");
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/** The CSS a file holds: all of a .css file, or the <style> blocks of an .astro file. */
function cssOf(path: string): string {
  const text = readFileSync(path, "utf8");
  if (path.endsWith(".css")) return text;
  return [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? "").join("\n");
}

const styled = files(SOURCE).filter((path) => /\.(astro|css)$/.test(path) && path !== SITE_TOKENS);
const defined = new Set(
  [TOKENS, SHARED_TOKENS, SITE_TOKENS].flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1] ?? ""),
  ),
);

describe("design tokens", () => {
  // A weight, a leading, a duration, a curve or a named colour counts as much as a px.
  it.each(styled)("%s uses no raw colour, size, weight, leading or motion", (path) => {
    expect(rawValues(cssOf(path))).toEqual([]);
  });

  it.each(styled)("%s uses only tokens that are defined", (path) => {
    const css = cssOf(path);
    const local = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1] ?? ""));
    const used = [...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1] ?? "");
    expect(used.filter((name) => !defined.has(name) && !local.has(name))).toEqual([]);
  });

  it("holds the brand’s own colours as the brand README gives them", () => {
    const tokens = readFileSync(TOKENS, "utf8");
    for (const [name, value] of [
      ["--ink", "#16233a"],
      ["--gilt", "#c9a363"],
      ["--brass", "#b98b45"],
      ["--paper", "#e9e4d8"],
    ]) {
      expect(tokens).toContain(`${name ?? ""}: ${value ?? ""};`);
    }
  });

  // The redesign's table (docs/prompts/site-redesign.md, "Tokens"; ADR 0262).
  it("holds the redesign's colours as its brief gives them", () => {
    const tokens = readFileSync(TOKENS, "utf8");
    for (const [name, value] of [
      ["--ink", "#16233a"],
      ["--navy-700", "#33435f"],
      ["--navy-800", "#1f2e49"],
      ["--gilt", "#c9a363"],
      ["--gilt-pressed", "#b08b4b"],
      ["--brass", "#b98b45"],
      ["--cool-100", "#f1f3f6"],
      ["--line-200", "#d9dce1"],
      ["--ink-900", "#1f2328"],
      ["--ink-500", "#5f6670"],
      ["--mist-300", "#a9b2c1"],
      ["--red-700", "#b42318"],
      ["--red-wash", "#fbefec"],
    ]) {
      expect(tokens).toContain(`${name ?? ""}: ${value ?? ""};`);
    }
  });

  it("loads IBM Plex Sans alone", () => {
    expect(readFileSync("site/src/styles/global.css", "utf8")).toContain('@import "@maneman/brand/fonts-plex.css";');
    const others = /fonts\.css|eb-garamond|instrument-sans|EB Garamond|Instrument Sans|--font-serif|--font-sans/;
    expect(files(SOURCE).filter((path) => others.test(readFileSync(path, "utf8")))).toEqual([]);
  });

  it("reads every name its own layer sets", () => {
    const uncommented = (path: string) => readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const set = [...uncommented(SITE_TOKENS).matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1] ?? "");
    const read = new Set(
      ["site/src", "packages/ui", "packages/brand"]
        .flatMap(files)
        .filter((path) => /\.(css|astro|tsx?)$/.test(path) && !path.includes("node_modules"))
        .flatMap((path) => [...uncommented(path).matchAll(/(--[a-z0-9-]+)(?!\s*:|[a-z0-9-])/g)])
        .map((match) => match[1] ?? ""),
    );
    expect([...new Set(set)].filter((name) => !read.has(name))).toEqual([]);
  });

  it("gives a shared part's navy again on a navy ground", () => {
    const css = readFileSync(SITE_TOKENS, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, on = "", body = ""]) => ({
      on: on.trim(),
      body,
    }));
    const bodyOn = (ground: string) => blocks.flatMap(({ on, body }) => (on === ground ? body : [])).join("\n");
    const inNavy = [...bodyOn(":root").matchAll(/(--(?!site-)[a-z0-9-]+):\s*var\(--site-navy\)/g)].map(
      ([, name = ""]) => name,
    );
    expect(inNavy).not.toEqual([]);
    expect(inNavy.filter((name) => !bodyOn('[data-ground="ink"]').includes(`${name}:`))).toEqual([]);
  });

  // The code's boxes and the times drew at their words' height, since their height was the apps' alone.
  it("defines every token the shared controls it uses read", () => {
    // The shared base the site loads with its tokens (site/src/styles/global.css) sets the controls' sizes.
    const base = new Set(
      [...readFileSync("packages/ui/base.css", "utf8").matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1] ?? ""),
    );
    // The apps' column and card widths, which base.css gives the apps' drawers, columns and menus: the site draws none.
    const appsLayout = new Set(["--app-column", "--skeleton-card"]);
    // What the console alone sets for a part, which falls to its own value here.
    const consoleSets = new Set(
      [...readFileSync("apps/ops/src/styles/tokens.css", "utf8").matchAll(/(--[a-z0-9-]+)\s*:/g)].map(
        ([, name]) => name,
      ),
    );
    const missing = [{ path: TOKENS, css: readFileSync(TOKENS, "utf8") }, ...sharedStyles()].flatMap(
      ({ path, css }) => {
        const local = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1] ?? ""));
        const allowed = path === "packages/ui/base.css" ? appsLayout : new Set<string>();
        return [...css.matchAll(/var\((--[a-z0-9-]+)(,?)/g)]
          .filter(([, name, falls]) => falls === "" || !consoleSets.has(name))
          .map((match) => match[1] ?? "")
          .filter((name) => !defined.has(name) && !base.has(name) && !local.has(name) && !allowed.has(name))
          .map((name) => `${path}: ${name}`);
      },
    );
    expect([...new Set(missing)]).toEqual([]);
  });
});

/** The stylesheets of the shared controls the site imports, and of what they import in turn. */
function sharedStyles(): { path: string; css: string }[] {
  const exported = (JSON.parse(readFileSync("packages/ui/package.json", "utf8")) as { exports: Record<string, string> })
    .exports;
  const entries = new Set(
    styled
      .concat(files(SOURCE).filter((path) => /\.(tsx?|css)$/.test(path)))
      .flatMap((path) => [...readFileSync(path, "utf8").matchAll(/@maneman\/ui\/([\w.-]+)/g)])
      .map((match) => exported[`./${match[1] ?? ""}`])
      .filter((path): path is string => path !== undefined)
      .map((path) => join("packages/ui", path).replace(/\\/g, "/")),
  );
  const seen = new Set<string>();
  // By its exact name: a disk that takes ./messages.tsx for Messages.tsx would follow a page's part to another's.
  const parts = new Set(readdirSync("packages/ui"));
  const queue = [...entries];
  while (queue.length > 0) {
    const path = queue.pop() ?? "";
    if (seen.has(path)) continue;
    seen.add(path);
    if (path.endsWith(".css")) continue;
    for (const match of readFileSync(path, "utf8").matchAll(/from "\.\/([\w.-]+)"|import "\.\/([\w.-]+)"/g)) {
      const name = match[1] ?? match[2] ?? "";
      const local = ["", ".tsx", ".ts"].map((end) => `${name}${end}`).find((file) => parts.has(file));
      if (local !== undefined) queue.push(`packages/ui/${local}`);
    }
  }
  return [...seen].filter((path) => path.endsWith(".css")).map((path) => ({ path, css: readFileSync(path, "utf8") }));
}
