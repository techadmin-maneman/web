// The page maneman.in serves until the site goes live there (PRODUCTION_LIVE, site/src/lib/flags.ts), built into
// site/dist/production in place of the site: the brand, a line, and WhatsApp to be told when it opens. It carries the
// site's own security headers and is never indexed. The try-on's reference photographs go with it, since staging's
// try-on asks YouCam to fetch them from production's host (src/config/presets.ts).

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { colourOf } from "@maneman/brand/colours";
import { LOCKUP, MARK, WORDMARK, type Drawing } from "@maneman/brand/marks";
import { WHATSAPP_NUMBER, whatsappChat } from "@maneman/web-kit/whatsapp";
import { comingSoon } from "../../site/src/content/coming-soon.ts";
import { contentSecurityPolicy, headersFile, robotsFile, securityTxt } from "../../site/src/lib/static-files.ts";

const FONTS = "node_modules/@fontsource";
const tokens = readFileSync("packages/brand/tokens.css", "utf8");
const colour = (name: string) => colourOf(name, tokens);

/** The mark's height on the page, in pixels; the name and the gap follow it as the lockup has them. */
const MARK_HEIGHT = 48;

/** A drawing's size at a height, in its own proportions, to the whole pixel. */
function sizeAt({ viewBox }: Drawing, height: number): string {
  const [, , width = 0, tall = 1] = viewBox.split(" ").map(Number);
  return `width="${String(Math.round((height * width) / tall))}" height="${String(Math.round(height))}"`;
}

/**
 * The page's one stylesheet, a file of its own so the policy needs no hash for it: IBM Plex Sans on navy, as the site
 * draws its navy bands (ADR 0262), with the one action an outline on navy (mist, where the site draws white at 55%,
 * which colourOf cannot read) and a brass ring for the keyboard.
 */
const STYLES = `@font-face{font-family:"IBM Plex Sans";font-weight:400;src:url(/fonts/plex-400.woff2) format("woff2");font-display:swap}
@font-face{font-family:"IBM Plex Sans";font-weight:600;src:url(/fonts/plex-600.woff2) format("woff2");font-display:swap}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:${colour("--ink")};color:${colour("--white-000")}}
body{font:16px/1.6 "IBM Plex Sans",system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;padding:32px 16px}
main{max-width:560px;text-align:center}
.brand{display:flex;align-items:center;justify-content:center;gap:${String(Math.round(MARK_HEIGHT * LOCKUP.gap))}px;margin-bottom:48px}
.brand svg{fill:${colour("--gilt")}}
.brand .word{fill:${colour("--white-000")}}
h1{font:600 clamp(26px,6vw,44px)/1.15 "IBM Plex Sans",system-ui,sans-serif;letter-spacing:-0.01em;margin:0}
p{margin:16px 0 0;color:${colour("--mist-300")}}
a.action{display:inline-flex;align-items:center;min-height:52px;margin-top:32px;padding:0 24px;border:1px solid ${colour("--mist-300")};color:${colour("--white-000")};font-weight:600;text-decoration:none}
a.action:hover{border-color:${colour("--white-000")}}
a:focus-visible{outline:2px solid ${colour("--brass")};outline-offset:3px}
`;

/** A page in the holding look: the brand, then what it says. */
function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="mm-worker" content="mm-site" />
    <meta name="mm-environment" content="production" />
    <meta name="theme-color" content="${colour("--ink")}" />
    <title>${title}</title>
    <link rel="stylesheet" href="/coming-soon.css" />
  </head>
  <body>
    <main>
      <div class="brand">
        <svg viewBox="${MARK.viewBox}" ${sizeAt(MARK, MARK_HEIGHT)} aria-hidden="true"><path fill-rule="evenodd" d="${MARK.d}"></path></svg>
        <svg class="word" viewBox="${WORDMARK.viewBox}" ${sizeAt(WORDMARK, MARK_HEIGHT * LOCKUP.word)} role="img" aria-label="Mane Man"><path fill-rule="evenodd" d="${WORDMARK.d}"></path></svg>
      </div>
      ${body}
    </main>
  </body>
</html>
`;
}

/** Writes the page and everything beside it into `out`, production's build folder unless a test gives its own. */
export function buildComingSoon(out = "site/dist/production"): void {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(`${out}/fonts`, { recursive: true });
  const waitlist = whatsappChat(WHATSAPP_NUMBER, comingSoon.waitlistMessage);
  writeFileSync(
    `${out}/index.html`,
    page(
      comingSoon.title,
      `<h1>${comingSoon.heading}</h1>
      <p>${comingSoon.body}</p>
      <a class="action" href="${waitlist}">${comingSoon.waitlist}</a>`,
    ),
  );
  writeFileSync(
    `${out}/404.html`,
    page(comingSoon.title, `<h1>${comingSoon.notFound}</h1>\n      <a class="action" href="/">${comingSoon.home}</a>`),
  );
  writeFileSync(`${out}/coming-soon.css`, STYLES);
  cpSync(`${FONTS}/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2`, `${out}/fonts/plex-400.woff2`);
  cpSync(`${FONTS}/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2`, `${out}/fonts/plex-600.woff2`);
  cpSync("site/public/refs", `${out}/refs`, { recursive: true });
  const csp = contentSecurityPolicy({ scripts: [], styles: [] }, { ga4: null, googleAds: null, metaPixel: null });
  writeFileSync(`${out}/_headers`, headersFile(false, csp));
  writeFileSync(`${out}/robots.txt`, robotsFile(false));
  mkdirSync(`${out}/.well-known`, { recursive: true });
  writeFileSync(`${out}/.well-known/security.txt`, securityTxt(new Date()));
}
