// A figure on a screen is written by a named writer (packages/web-kit's money, figures, dates, plain-date and
// visit-length, and each app's lib/written.ts), never built where it stands: a time by hand loses its minutes, a sum by
// hand its minus and a count by hand its singular. test/node/front-ends/format-sheet.test.ts holds what each writes.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FOLDERS = ["apps/app/src", "apps/ops/src", "apps/tech/src", "packages/ui", "site/src"];

/** Not read: the writers, the API's types, a file downloaded, and a flow's own words, which are messages. */
const PASSED_OVER = /\/lib\/written\.ts$|api-schema\.ts$|-csv\.ts$|^apps\/ops\/src\/flows\//;

/** What a value looks like at the end of a template's braces. */
const VALUE = String.raw`\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}`;
const MONEY = "paise|rupee|amount|price|cost|spen[dt]|paid|owed|value";

const BY_HAND = {
  "a time without its minutes": /\b(?:indiaClock|dayClock|timeOfDay|timeRange)\(/,
  "a typed time without its minutes": /(?<![\d:.]|:\d\d )\b\d{1,2}[ \u00a0][ap]m\b/,
  "a day beside its time with no comma": new RegExp(
    String.raw`\bplainDa(?:y|te)\((?:[^()]|\([^()]*\))*\)\}[ \u00a0]${VALUE}`,
  ),
  "am or pm after a value": new RegExp(String.raw`${VALUE}[ \u00a0][ap]m\b`),
  "a figure rounded by hand": /\.toFixed\(/,
  "paise made rupees by hand": new RegExp(String.raw`(?:${MONEY})\w*\)? \/ 100\b`, "i"),
  "a unit after a value": new RegExp(String.raw`${VALUE}(?:[ \u00a0](?:min|h|hours|m|km)\b|(?:[ \u00a0]days|%)${"`"})`),
  "a date kept for years without its year":
    /\b(?:plainDa(?:y|te)|shortDate|listDate|dayMonth|dayOf)\((?:indiaDate\()?[\w.?]*(?:fitted_(?:at|on)|joined_at|first_fit_on|client_since)\b/,
  "Rs. before a value": new RegExp(String.raw`Rs\.[ \u00a0]${VALUE}`),
} as const;

type Kind = keyof typeof BY_HAND;

/** The lines that may, by the file and what is on the line, and why. */
const MAY: readonly { readonly file: string; readonly line: string; readonly why: string }[] = [
  { file: "apps/app/src/content/common.ts", line: "timeRange(", why: "a calendar entry's own words" },
  { file: "apps/app/src/lib/money.ts", line: "beforeGst =", why: "a price's part before GST, so its two parts add up" },
  { file: "apps/ops/src/care/QuickReplies.tsx", line: "indiaClock(", why: "a reply sent on WhatsApp" },
  { file: "site/src/islands/invite/Done.tsx", line: "indiaClock(", why: "a calendar entry's own words" },
  { file: "site/src/islands/invite/Done.tsx", line: "timeRange(", why: "a calendar entry's own words" },
  { file: "apps/ops/src/content/marketing.ts", line: "perRupee:", why: "what a rupee brought back, to one decimal" },
  { file: "apps/ops/src/content/marketing.ts", line: "thousands:", why: "a chart's short figure, 4.2k" },
  { file: "apps/ops/src/marketing/WhyPanels.tsx", line: "ad.frequency", why: "how often one person saw an ad, 1.8" },
  { file: "apps/ops/src/content/call-said.ts", line: "notApart:", why: "a range's upper end, always more than one" },
  { file: "apps/ops/src/content/campaign-links.ts", line: "staffNote:", why: "hours as somebody typed them" },
  { file: "apps/tech/src/content.ts", line: "rated:", why: "a rating, 4.6 of 5" },
  { file: "apps/tech/src/content.ts", line: "daysBetween:", why: "a range's upper end, always more than one" },
  { file: "apps/tech/src/content.ts", line: "greyRange:", why: "the range a box takes" },
  { file: "apps/ops/src/content/flows.ts", line: "zoom:", why: "how far a drawing is zoomed" },
  { file: "packages/ui/BarChart.tsx", line: "--local-share", why: "a style, not words" },
  { file: "packages/ui/Compare.tsx", line: "setProperty(", why: "a style, not words" },
  { file: "packages/ui/Hatch.tsx", line: "<rect x=", why: "a place in a drawing, not words" },
  { file: "packages/ui/DayTimeline.tsx", line: "const x =", why: "a place in a drawing, not words" },
  { file: "packages/ui/DayTimeline.tsx", line: "setProperty(", why: "a style, not words" },
  { file: "packages/ui/Progress.tsx", line: "--local-at", why: "a style, not words" },
  { file: "site/src/pages/try.astro", line: "setProperty(", why: "a style, not words" },
];

const COMMENT = /^\s*(?:\/\/|\*|\/\*|\{\/\*)/;

const kindsOn = (line: string): Kind[] =>
  COMMENT.test(line) ? [] : (Object.keys(BY_HAND) as Kind[]).filter((kind) => BY_HAND[kind].test(line));

const read = execFileSync("git", ["ls-files", ...FOLDERS], { encoding: "utf8" })
  .split("\n")
  .filter((file) => /\.(?:tsx?|astro)$/.test(file) && !PASSED_OVER.test(file));

const found = read.flatMap((file) =>
  readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line, index) => kindsOn(line).map((kind) => ({ file, line, at: `${file}:${String(index + 1)}`, kind }))),
);

const allowed = (each: { readonly file: string; readonly line: string }) =>
  MAY.find((one) => one.file === each.file && each.line.includes(one.line));

describe("a figure on a screen", () => {
  it("is written by a named writer, wherever it stands", () => {
    expect(read.length).toBeGreaterThan(500);
    expect(found.filter((each) => allowed(each) === undefined).map(({ at, kind }) => `${at}: ${kind}`)).toEqual([]);
  });

  it("is built by hand only where the list still says so", () => {
    const used = new Set(found.map(allowed));
    expect(MAY.filter((one) => !used.has(one))).toEqual([]);
  });

  it.each<[Kind, string]>([
    ["a time without its minutes", "{indiaClock(visit.starts_at)}"],
    ["am or pm after a value", "`${String(hour - 12)} pm`"],
    ["a figure rounded by hand", "`${share.toFixed(1)} of 5`"],
    ["paise made rupees by hand", "String(row.amount / 100)"],
    ["paise made rupees by hand", "Math.round(paise / 100)"],
    ["a unit after a value", "`${String(minutes)} min`"],
    ["a unit after a value", "`${String(Math.round((part / whole) * 100))}%`"],
    ["a unit after a value", "`Last ${String(days)}\u00a0days`"],
    ["a unit after a value", "`Open ${String(hours)} hours`"],
    ["a unit after a value", "`Check in within ${String(radiusM)} m of the door.`"],
    ["a typed time without its minutes", 'daytime: "Choose a time from 9 am to 9:00 pm.",'],
    ["a day beside its time with no comma", "`${plainDay(indiaDate(start))} ${time}`"],
    ["Rs. before a value", "`Rs. ${figure}`"],
    ["a date kept for years without its year", "{plainDay(indiaDate(person.joined_at))}"],
    ["a date kept for years without its year", "plainDate(history.first_fit_on)"],
  ])("is caught as %s: %s", (kind, line) => {
    expect(kindsOn(line)).toContain(kind);
  });

  it.each([
    "{clockOf(visit.starts_at)}",
    "{fullDate(worn.fitted_on)}",
    "`${rupees(amount)} paid`",
    "`${counted(days, one, many)} left`",
    '"Choose a time from 9:00 am to 12:00 pm."',
    "`${plainDay(date)}, ${time}`",
    "  // 100%`",
  ])("is let be where a writer wrote it: %s", (line) => {
    expect(kindsOn(line)).toEqual([]);
  });
});
