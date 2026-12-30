// What makes an app installable and able to open offline, for the client app and the technician app alike
// (docs/decisions/0043-client-app.md, 0053-the-technician-app-offline.md): the manifest, the home-screen icons and
// the tab's favicons, drawn from the brand kit at build time, and the list of files the service worker keeps, with a
// version that changes whenever one of them does. Each app gives its own identity (apps/app/pwa.ts, apps/tech/pwa.ts);
// its service worker (apps/*/sw/sw.ts) waits for MM_PRECACHE and MM_VERSION, which this writes in.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { colourOf } from "../brand/colours.ts";
import { HOME_SCREEN_MARK, onGround, TAB_MARK } from "../brand/images.ts";
import { usageChunkOf } from "./usage-chunk.ts";

const BRAND = `${import.meta.dirname}/../../design/brand`;
const TOKENS = `${import.meta.dirname}/../brand/tokens.css`;

/** An app as a home screen and a tab show it. */
export interface PwaApp {
  readonly name: string;
  /** Under the icon, where a launcher has room for about twelve characters. */
  readonly shortName: string;
  /** What an install prompt says the app is. */
  readonly description: string;
  /** The tokens.css colour the icons, the splash and the bar are drawn on, as the app's own ground is. */
  readonly ground: "--ink" | "--ink-deep";
  /** For an app held in one hand at work, which a turned phone should not rearrange. */
  readonly orientation?: "portrait";
  /** For an app that takes payments: CHECKOUT_MARK is built with it. */
  readonly takesPayments?: true;
}

/** A colour from tokens.css, so the icons and the manifest use the apps' one set of values. */
export function token(name: string, tokens = readFileSync(TOKENS, "utf8")): string {
  return colourOf(name, tokens);
}

/**
 * The gilt mark on the app's ground, as the brand kit has every icon, as wide in it as the site's. A maskable icon may be
 * cropped to a circle 80% wide, so its mark is smaller (docs/decisions/0409-the-new-logo.md).
 */
export const ICONS = [
  { file: "icon-192.png", size: 192, mark: HOME_SCREEN_MARK, purpose: "any" },
  { file: "icon-512.png", size: 512, mark: HOME_SCREEN_MARK, purpose: "any" },
  { file: "icon-maskable-512.png", size: 512, mark: 0.5, purpose: "maskable" },
  { file: "apple-touch-icon.png", size: 180, mark: HOME_SCREEN_MARK, purpose: null },
  { file: "favicon-32.png", size: 32, mark: TAB_MARK, purpose: null },
  { file: "favicon-16.png", size: 16, mark: TAB_MARK, purpose: null },
] as const;

/**
 * The mark at the head of Razorpay's Checkout, navy on white as the kit has it for a light place. Checkout draws it only
 * online, so a phone keeps no copy.
 */
export const CHECKOUT_MARK = { file: "checkout-mark.png", size: 256, mark: HOME_SCREEN_MARK } as const;

export function manifest(app: PwaApp, ground: string) {
  return {
    name: app.name,
    short_name: app.shortName,
    description: app.description,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    ...(app.orientation === undefined ? {} : { orientation: app.orientation }),
    lang: "en-IN",
    background_color: ground,
    theme_color: ground,
    // The Apple touch icon and the favicons are linked from index.html instead.
    icons: ICONS.flatMap((icon) =>
      icon.purpose === null
        ? []
        : [
            {
              src: `/${icon.file}`,
              sizes: `${String(icon.size)}x${String(icon.size)}`,
              type: "image/png",
              purpose: icon.purpose,
            },
          ],
    ),
  };
}

/**
 * Fonts neither app draws with, which a phone need not keep: the extended Latin subsets, fetched only for a character
 * outside Latin that the apps' own words never use, and the rupee, since the client app writes amounts as "Rs." and
 * none reaches the technician's. A client's name that needs one is drawn from the network, or offline in the phone's
 * own font.
 */
const NEVER_DRAWN = /-(latin-ext|rupee)-/;

/** A source map, built for Sentry at deploy and deleted before the app ships (scripts/release/sentry-maps.ts). */
const isSourceMap = (name: string) => name.endsWith(".map");

/**
 * The files the service worker keeps: every file of the build, with the app itself kept as "/", but PostHog's chunks,
 * fetched from the network once the app has settled, and Checkout's mark.
 */
export function precacheList(fileNames: readonly string[]): string[] {
  const files = fileNames.filter(
    (name) =>
      name !== "index.html" &&
      name !== "sw.js" &&
      name !== CHECKOUT_MARK.file &&
      !NEVER_DRAWN.test(name) &&
      !isSourceMap(name) &&
      usageChunkOf(name) === null,
  );
  return ["/", ...[...new Set(files)].sort().map((name) => `/${name}`)];
}

/**
 * The files of the parts named, which show nothing without signal, so a phone keeps none of them
 * (docs/decisions/0284-the-first-screen-and-the-precache.md). A name with no part of its own stops the build, and so does a
 * kept file that waits for one of theirs, which would not open without signal.
 */
export function filesOfParts(
  parts: readonly string[],
  chunks: readonly { readonly name: string; readonly fileName: string; readonly imports: readonly string[] }[],
): string[] {
  const files = parts.map((part) => {
    const found = chunks.filter((chunk) => chunk.name === part);
    if (found.length !== 1 || found[0] === undefined) throw new Error(`the build has no one part named ${part}`);
    return found[0].fileName;
  });
  for (const chunk of chunks.filter(({ fileName }) => !files.includes(fileName))) {
    const waitsFor = chunk.imports.find((file) => files.includes(file));
    if (waitsFor !== undefined) throw new Error(`${chunk.fileName}, which a phone keeps, waits for ${waitsFor}`);
  }
  return files;
}

/** Changes whenever any kept file does, so the service worker installs afresh and drops the old files. */
export function version(files: readonly { name: string; content: string | Uint8Array }[]): string {
  const hash = createHash("sha256");
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    hash.update(file.name).update(file.content);
  }
  return hash.digest("hex").slice(0, 12);
}

/**
 * The browser bar's colour, written into the page's head from tokens.css at build: index.html names the token
 * (`<meta name="theme-color" content="--ink" />`), so a brand colour changes in one place.
 */
export function themeColor(): Plugin {
  return {
    name: "mm-theme-color",
    transformIndexHtml: (html) => {
      const meta = /<meta name="theme-color" content="(--[\w-]+)" \/>/;
      const named = meta.exec(html)?.[1];
      if (named === undefined) throw new Error('index.html has no <meta name="theme-color"> naming a token');
      return html.replace(meta, `<meta name="theme-color" content="${token(named)}" />`);
    },
  };
}

/** An icon of the kit's `drawing` in the middle of its `ground`. */
async function drawnIcon(
  icon: { readonly file: string; readonly size: number; readonly mark: number },
  drawing: "mark-gilt.svg" | "mark-navy.svg",
  ground: string,
) {
  const svg = readFileSync(`${BRAND}/${drawing}`, "utf8");
  const size = { width: icon.size, height: icon.size };
  return { name: icon.file, content: await onGround(svg, size, Math.round(icon.size * icon.mark), ground) };
}

/**
 * The manifest and the icons, and the service worker's list of files to keep. The console keeps none
 * (docs/decisions/0388-every-message-in-the-chat.md): its worker only shows a push, so `precache: false` writes no list.
 * `online`: the parts, by name, that are of no use without signal and are not kept.
 */
export function pwa(
  app: PwaApp,
  { precache = true, online = [] }: { readonly precache?: boolean; readonly online?: readonly string[] } = {},
): Plugin {
  return {
    name: "mm-pwa",
    apply: "build",
    // After Vite's own, so the one stylesheet it writes is in the bundle the service worker's list is taken from.
    enforce: "post",
    async generateBundle(_options, bundle) {
      const ground = token(app.ground);
      const drawn = await Promise.all([
        ...ICONS.map((icon) => drawnIcon(icon, "mark-gilt.svg", ground)),
        ...(app.takesPayments === true ? [drawnIcon(CHECKOUT_MARK, "mark-navy.svg", token("--white"))] : []),
      ]);
      const added = [
        ...drawn,
        { name: "manifest.webmanifest", content: `${JSON.stringify(manifest(app, ground), null, 2)}\n` },
      ];
      for (const file of added) this.emitFile({ type: "asset", fileName: file.name, source: file.content });
      if (!precache) return;

      const worker = bundle["sw.js"];
      if (worker?.type !== "chunk" || !/\bMM_PRECACHE\b/.test(worker.code) || !/\bMM_VERSION\b/.test(worker.code)) {
        throw new Error("the build has no sw.js waiting for its file list");
      }
      const built = Object.values(bundle)
        .filter((item) => item.fileName !== "sw.js")
        .map((item) => ({ name: item.fileName, content: item.type === "chunk" ? item.code : item.source }));
      const all = [...built, ...added];
      const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
      const left = filesOfParts(online, chunks);
      const kept = all.map((file) => file.name).filter((name) => !left.includes(name));
      // Of every file, one not kept too: a change to it alone is a new build all the same.
      worker.code = worker.code
        .replace(/\bMM_PRECACHE\b/g, JSON.stringify(precacheList(kept)))
        .replace(/\bMM_VERSION\b/g, JSON.stringify(version(all)));
    },
  };
}
