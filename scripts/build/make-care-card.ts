// The printed care card: A6, both sides on paper, the logo and the first sections on the front, the rest with the
// guarantee, the QR code and the policy version on the back. Each page carries 3 mm of bleed on every side.
//
//   node scripts/build/make-care-card.ts [folder for a picture of each side]
//
// Writes design/print/care-card.pdf, for the printer, and the mark of the words it was made from beside it. Its words
// are in care-card-words.ts.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { renderSVG } from "uqr";
import { whatsapp } from "../../site/src/content/site/contact.ts";
import { CARE_CARD_MARK, careCard, careCardMark, type CareCardSection } from "./care-card-words.ts";

const OUTPUT = "design/print/care-card.pdf";
const TRIM = { width: 105, height: 148 };
const BLEED = 3;
const mm = (length: number) => `${String(length)}mm`;
const PAGE = { width: mm(TRIM.width + 2 * BLEED), height: mm(TRIM.height + 2 * BLEED) };

/** A font whole inside the page: one linked from disk is refused, and the card prints in the machine's own serif. */
const face = (family: string, weight: number, file: string) =>
  `@font-face { font-family: "${family}"; font-weight: ${String(weight)}; src: url("data:font/woff2;base64,${readFileSync(`node_modules/@fontsource/${file}`).toString("base64")}"); }`;

/** The colours the card was approved in: a lighter paper than the screens', which prints as cream. */
const INK = "#1a1714";
const NAVY = "#16233a";
const PAPER = "#f4f1e9";
const GILT = "#b98b45";

const css = `
${face("EB Garamond", 400, "eb-garamond/files/eb-garamond-latin-400-normal.woff2")}
${face("Instrument Sans", 400, "instrument-sans/files/instrument-sans-latin-400-normal.woff2")}
${face("Instrument Sans", 600, "instrument-sans/files/instrument-sans-latin-600-normal.woff2")}
@page { size: ${PAGE.width} ${PAGE.height}; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: "Instrument Sans"; color: ${INK}; }
.side { width: ${PAGE.width}; height: ${PAGE.height}; padding: ${mm(9 + BLEED)} ${mm(8 + BLEED)}; display: flex; flex-direction: column; overflow: hidden; break-after: page; background: ${PAPER}; }
.side:last-child { break-after: auto; }
.logo svg { height: 12mm; width: auto; display: block; }
h1 { font-family: "EB Garamond"; font-weight: 400; font-size: 17pt; line-height: 1.15; margin-top: 5mm; color: ${NAVY}; }
.rule { width: 14mm; height: 0.4mm; background: ${GILT}; margin: 5mm 0 4mm; }
section + section { margin-top: 3.2mm; }
h2 { font-size: 8.6pt; font-weight: 600; color: ${NAVY}; display: flex; gap: 2mm; align-items: baseline; }
.n { font-family: "EB Garamond"; font-size: 10pt; font-weight: 400; color: #8a6a35; min-width: 3mm; }
ul { list-style: none; margin: 0.8mm 0 0 5mm; }
li { font-size: 7.8pt; line-height: 1.35; position: relative; }
li::before { content: "–"; position: absolute; left: -3mm; color: #8a6a35; }
.guarantee { margin-top: auto; border-top: 0.25mm solid #cec6b4; padding-top: 2.5mm; font-size: 7.8pt; font-weight: 600; color: ${NAVY}; }
.scan { display: flex; gap: 3mm; align-items: center; margin-top: 3mm; }
.qr { width: 19mm; height: 19mm; background: #fff; padding: 0.6mm; flex: none; }
.qr svg { width: 100%; height: 100%; display: block; }
.scan p { font-size: 7.2pt; line-height: 1.4; }
.version { color: #5b6170; font-size: 6.4pt; }
`;

const sections = (list: readonly CareCardSection[], from: number) =>
  list
    .map(
      ({ heading, lines }, index) =>
        `<section><h2><span class="n">${String(from + index)}</span>${heading}</h2><ul>${lines.map((line) => `<li>${line}</li>`).join("")}</ul></section>`,
    )
    .join("");

const [lastSection, ...others] = careCard.back.toReversed();
if (lastSection === undefined) throw new Error("the care card's back has no sections");
const back = [
  ...others.toReversed(),
  { ...lastSection, lines: [...lastSection.lines, `${careCard.whatsapp} ${whatsapp.display}`] },
];

const html = `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><title>${careCard.title}</title><style>${css}</style></head><body>
<div class="side"><div class="logo">${readFileSync("design/brand/lockup-navy.svg", "utf8")}</div><h1>${careCard.title}</h1><div class="rule"></div>${sections(careCard.front, 1)}</div>
<div class="side">${sections(back, careCard.front.length + 1)}<p class="guarantee">${careCard.guarantee}</p>
<div class="scan"><div class="qr">${renderSVG(careCard.link, { ecc: "M", border: 2 })}</div><p>${careCard.scan}<br><b>${careCard.shownLink}</b><br><span class="version">${careCard.policyName} ${careCard.policy.number}, ${careCard.policy.date}</span></p></div></div>
</body></html>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 420, height: 583 }, deviceScaleFactor: 3 });
await tab.setContent(html);
await tab.evaluate(() => document.fonts.ready);
const sides = await tab.locator(".side").all();
for (const [index, side] of sides.entries()) {
  const spare = await side.evaluate((box) => box.clientHeight - box.scrollHeight);
  if (spare < 0) throw new Error(`side ${String(index + 1)} runs ${String(-spare)} px over the card`);
}
mkdirSync("design/print", { recursive: true });
await tab.pdf({ path: OUTPUT, ...PAGE, printBackground: true, preferCSSPageSize: true });
writeFileSync(CARE_CARD_MARK, `${careCardMark()}\n`);
const pictures = process.argv[2];
if (pictures !== undefined)
  for (const [index, side] of sides.entries())
    await side.screenshot({ path: `${pictures}/care-card-${index === 0 ? "front" : "back"}.png` });
await browser.close();
console.log(`care card: ${OUTPUT}, ${PAGE.width} x ${PAGE.height} with ${mm(BLEED)} of bleed`);
