// The client app's manifest and the service worker's file list (apps/app/pwa.ts, packages/web-kit/pwa.ts),
// and the names the app and its service worker must agree on.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLIENT_APP } from "../../../../apps/app/pwa.ts";
import { HOME_SCREEN_MARK } from "../../../../packages/brand/images.ts";
import { MARK } from "../../../../packages/brand/marks.ts";
import {
  CHECKOUT_MARK,
  ICONS,
  manifest as manifestOf,
  precacheList,
  token,
  version,
} from "../../../../packages/web-kit/pwa.ts";

const manifest = (ground: string) => manifestOf(CLIENT_APP, ground);

describe("the client app’s manifest", () => {
  const ink = token("--ink");

  it("takes its colours from the brand’s ink", () => {
    expect(ink).toBe("#16233a");
    expect(manifest(ink)).toMatchObject({ background_color: ink, theme_color: ink });
  });

  it("opens the whole app, standalone, from its root, and says what it is", () => {
    expect(manifest(ink)).toMatchObject({
      name: "Mane Man",
      description: "Your visits, photographs and payments with Mane Man.",
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
    });
  });

  it("lists the 192 and 512 icons and a maskable one, and leaves the Apple touch icon to index.html", () => {
    expect(manifest(ink).icons).toEqual([
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
    const html = readFileSync("apps/app/index.html", "utf8");
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    // The tab's icon, an SVG that follows a light or a dark browser, with PNGs for a browser that reads no SVG icon.
    expect(html).toContain('<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />');
    expect(html).toContain('<link rel="icon" type="image/svg+xml" href="../../design/brand/icon.svg" />');
  });

  it("keeps a maskable icon’s mark inside the circle a launcher may crop it to", () => {
    const maskable = ICONS.find((icon) => icon.purpose === "maskable");
    const [, , width = 0, height = 0] = MARK.viewBox.split(" ").map(Number);
    // The mark's corners must sit within a circle 80% of the icon wide.
    const share = maskable?.mark ?? Infinity;
    expect(Math.hypot(share, (share * height) / width)).toBeLessThan(0.8);
    expect(share).toBeLessThan(HOME_SCREEN_MARK);
  });
});

describe("the service worker’s files", () => {
  it("keeps the app as / and every other file of the build, but not index.html or itself", () => {
    expect(precacheList(["index.html", "sw.js", "assets/index-a1.js", "icon-192.png", "assets/index-b2.css"])).toEqual([
      "/",
      "/assets/index-a1.js",
      "/assets/index-b2.css",
      "/icon-192.png",
    ]);
  });

  // Razorpay's window draws it, and only online.
  it("keeps no copy of the mark Checkout shows", () => {
    expect(CLIENT_APP.takesPayments).toBe(true);
    expect(precacheList([CHECKOUT_MARK.file, "icon-192.png"])).toEqual(["/", "/icon-192.png"]);
  });

  it("keeps no source map, which the deploy deletes before the app ships", () => {
    expect(precacheList(["index.html", "sw.js", "sw.js.map", "assets/index-a1.js", "assets/index-a1.js.map"])).toEqual([
      "/",
      "/assets/index-a1.js",
    ]);
  });

  // PostHog loads once the app has settled, from the network: kept, it would weigh on every install and every update.
  it("keeps none of PostHog's chunks", () => {
    const built = ["assets/usage-library-ab12.js", "assets/usage-recorder-ef56.js", "assets/index-cd34.js"];
    expect(precacheList(built)).toEqual(["/", "/assets/index-cd34.js"]);
  });

  it("keeps no font the app never draws with: the extended Latin subsets and the rupee", () => {
    const built = [
      "index.html",
      "assets/eb-garamond-latin-400-normal-a1.woff2",
      "assets/eb-garamond-latin-ext-400-normal-b2.woff2",
      "assets/eb-garamond-rupee-400-c3.woff",
      "assets/instrument-sans-latin-ext-500-normal-d4.woff2",
    ];
    expect(precacheList(built)).toEqual(["/", "/assets/eb-garamond-latin-400-normal-a1.woff2"]);
  });

  it("has a version that changes with any file, and not with their order", () => {
    const files = [
      { name: "assets/index-a1.js", content: "one" },
      { name: "manifest.webmanifest", content: "two" },
    ];
    expect(version(files)).toMatch(/^[0-9a-f]{12}$/);
    expect(version([...files].reverse())).toBe(version(files));
    const changed = [
      { name: "assets/index-a1.js", content: "ONE" },
      { name: "manifest.webmanifest", content: "two" },
    ];
    expect(version(changed)).not.toBe(version(files));
  });

  it("names the kept Home and its offline mark as the app does", () => {
    // The offline mark is set by the shell both workers share, and read by the client both apps share.
    const worker = readFileSync("apps/app/sw/sw.ts", "utf8") + readFileSync("packages/web-kit/sw-shell.ts", "utf8");
    const app = readFileSync("apps/app/src/api.ts", "utf8") + readFileSync("packages/web-kit/api.ts", "utf8");
    for (const name of ['"mm-app-home"', '"Mm-Served-From"', '"Mm-Asked-At"']) {
      expect(worker).toContain(name);
      expect(app).toContain(name);
    }
  });
});
