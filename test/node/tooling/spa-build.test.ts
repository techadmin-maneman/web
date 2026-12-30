// What an app's budgets count (scripts/lib/spa-build.ts): the JavaScript a first visit fetches before its first screen
// draws, and everything a service worker keeps.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scopedName } from "../../../scripts/build/app-vite-config.ts";
import { firstLoadScripts, precachedScripts, stylesheets, usageScripts } from "../../../scripts/lib/spa-build.ts";

const PAGE = `<!doctype html><html><head>
<script type="module" crossorigin src="/assets/index-a1.js"></script>
<link rel="modulepreload" crossorigin href="/assets/shared-b2.js">
<link rel="stylesheet" crossorigin href="/assets/index-c3.css">
</head><body><div id="root"></div></body></html>`;

let dist = "";

let root = "";

/**
 * A built app: its page, the scripts it loads, a section loaded when it opens, and a service worker if asked.
 */
function built(page: string, withWorker: boolean): string {
  root = mkdtempSync(join(tmpdir(), "spa-build-"));
  dist = join(root, "staging");
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(join(dist, "index.html"), page);
  for (const file of [
    "index-a1.js",
    "shared-b2.js",
    "SettingsScreen-d4.js",
    "usage-library-f6.js",
    "usage-recorder-g7.js",
  ]) {
    writeFileSync(join(dist, "assets", file), "export {};");
  }
  writeFileSync(join(dist, "assets", "index-c3.css"), "a{}");
  // The worker's own list of what it keeps, without a part of no use offline.
  writeFileSync(join(dist, "assets", "KitPart-e5.js"), "export {};");
  const kept = ["/", "/assets/index-a1.js", "/assets/shared-b2.js", "/assets/SettingsScreen-d4.js"];
  if (withWorker) writeFileSync(join(dist, "sw.js"), `serve(${JSON.stringify(kept)});`);
  return dist;
}

const names = (files: readonly string[]) => files.map((file) => file.slice(dist.length + 1)).sort();

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("the JavaScript a first visit fetches", () => {
  it("is what the page loads and preloads, not a section loaded when it opens, where there is no service worker", () => {
    expect(names(firstLoadScripts(built(PAGE, false)))).toEqual(["assets/index-a1.js", "assets/shared-b2.js"]);
  });

  // A phone app counted every script its worker keeps, so splitting it to draw its first screen sooner only grew it.
  it("is what the page loads, a service worker or none, and not what the worker fetches after", () => {
    expect(names(firstLoadScripts(built(PAGE, true)))).toEqual(["assets/index-a1.js", "assets/shared-b2.js"]);
  });
});

describe("what a service worker keeps", () => {
  it("is every script the worker names, and the worker; nothing where there is no worker", () => {
    expect(names(precachedScripts(built(PAGE, true)))).toEqual([
      "assets/SettingsScreen-d4.js",
      "assets/index-a1.js",
      "assets/shared-b2.js",
      "sw.js",
    ]);
    expect(precachedScripts(built(PAGE, false))).toEqual([]);
  });

  // PostHog's chunks load from the network once the app has settled (packages/web-kit/usage-chunk.ts).
  it("leaves out PostHog's chunks, each held to a budget of its own", () => {
    expect(names(precachedScripts(built(PAGE, true))).filter((name) => name.includes("usage"))).toEqual([]);
    expect(usageScripts(dist).map(({ file, chunk }) => [file.slice(dist.length + 1), chunk.name])).toEqual([
      ["assets/usage-library-f6.js", "usage-library"],
      ["assets/usage-recorder-g7.js", "usage-recorder"],
    ]);
  });
});

describe("what a build's styles come to", () => {
  it("counts every stylesheet it serves, and no script", () => {
    expect(names(stylesheets(built(PAGE, true)))).toEqual(["assets/index-c3.css"]);
  });

  it("names a class by its own name and its stylesheet's, and by nothing that tells no two apart", () => {
    const sheet = ".row { gap: 0 }\n.name { gap: 0 }";
    expect(scopedName("row", "a.module.css", sheet)).toMatch(/^[a-z][a-z0-9]{3}-row$/);
    expect(scopedName("name", "a.module.css", sheet).slice(0, 5)).toBe(
      scopedName("row", "a.module.css", sheet).slice(0, 5),
    );
    expect(scopedName("row", "b.module.css", ".row { gap: 1px }")).not.toBe(scopedName("row", "a.module.css", sheet));
  });

  it("stops the build where two stylesheets come to one mark", () => {
    const seen = new Set<string>();
    expect(() => {
      // Past every mark there is, two sheets must share one.
      for (let sheet = 0; sheet <= 26 * 36 ** 3; sheet += 1) seen.add(scopedName("row", "a.module.css", String(sheet)));
    }).toThrow(/two stylesheets are marked/);
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("the section a first visit opens on", () => {
  // The console's first load counted index.html's scripts alone, while every first visit opens Today at once.
  it("counts the section a first visit opens on, with what it and the page import, and not what loads later", () => {
    const dist = built(PAGE, false);
    writeFileSync(join(dist, "assets", "shared-b2.js"), 'import{a as b}from"./base-c3.js";export{};');
    writeFileSync(join(dist, "assets", "base-c3.js"), "export const a=1;");
    writeFileSync(join(dist, "assets", "TodayScreen-f6.js"), 'import"./RowStep-g7.js";export{};');
    writeFileSync(join(dist, "assets", "RowStep-g7.js"), 'const d=()=>import("./Drawer-h8.js");export{d};');
    writeFileSync(join(dist, "assets", "Drawer-h8.js"), "export{};");
    expect(names(firstLoadScripts(dist, "TodayScreen"))).toEqual([
      "assets/RowStep-g7.js",
      "assets/TodayScreen-f6.js",
      "assets/base-c3.js",
      "assets/index-a1.js",
      "assets/shared-b2.js",
    ]);
  });

  it("refuses a section to open on that it cannot find one chunk of", () => {
    expect(() => firstLoadScripts(built(PAGE, false), "TodayScreen")).toThrow(/0 chunks named TodayScreen/);
  });

  it("refuses a page it finds no script in, rather than count nothing", () => {
    expect(() => firstLoadScripts(built("<html><body></body></html>", false))).toThrow(/loads no script/);
  });
});
