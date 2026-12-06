// The readable copy of a client's data export: one page they download and can open anywhere, each part under its
// heading, each field under its label, every time in India's. Its words are src/config/my-data.ts.

import { fullDate, indiaClock, longDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { MY_DATA } from "../../config/my-data.ts";
import type { Field, Part } from "../../config/my-data-fields.ts";
import { NOTICES } from "../../config/notices.ts";

/**
 * The brand's colours (packages/brand/tokens.css), written out since a page the client downloads carries no stylesheet
 * of ours; test/node/api/my-data-page.test.ts holds them to the tokens.
 */
export const PAGE_COLOURS = {
  "--paper": "#e9e4d8",
  "--text": "#1a1714",
  "--text-muted": "#5f5851",
  "--paper-line": "#cec6b4",
};

const STYLE = `
  body { margin: 0 auto; max-width: 42rem; padding: 2rem 1rem 4rem; background: ${PAGE_COLOURS["--paper"]};
    color: ${PAGE_COLOURS["--text"]}; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  h1 { font-size: 1.5rem; margin: 0 0 0.25rem; }
  h2 { font-size: 1.125rem; margin: 2.5rem 0 0.75rem; padding-bottom: 0.25rem;
    border-bottom: 1px solid ${PAGE_COLOURS["--paper-line"]}; }
  dl { display: grid; grid-template-columns: minmax(8rem, 40%) 1fr; gap: 0.25rem 1rem; margin: 0 0 1rem; }
  dl + dl { padding-top: 1rem; border-top: 1px dashed ${PAGE_COLOURS["--paper-line"]}; }
  dl div { display: contents; }
  dt, .quiet { color: ${PAGE_COLOURS["--text-muted"]}; }
  dd { margin: 0; overflow-wrap: anywhere; white-space: pre-line; }
`;

/** The whole page, from what readPersonData gave. */
export function myDataPage(held: Readonly<Record<string, unknown>>, exportedAt: Date): string {
  const parts: Readonly<Record<string, Part>> = MY_DATA.parts;
  const sectionsGiven = new Set<string>();
  const sections = Object.entries(parts).map(([key, part]) => partSection(part, held[key], sectionsGiven));
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaped(MY_DATA.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${escaped(MY_DATA.title)}</h1>
<p class="quiet">${escaped(MY_DATA.downloaded(indiaTime(exportedAt.toISOString())))}</p>
<p class="quiet">${escaped(MY_DATA.photos)}</p>
${sections.join("\n")}
</body>
</html>
`;
}

function partSection(part: Part, value: unknown, sectionsGiven: Set<string>): string {
  const rows = rowsOf(value);
  const body =
    rows.length === 0
      ? `<p class="quiet">${escaped(MY_DATA.none)}</p>`
      : rows.map((row) => rowList(part, row, sectionsGiven)).join("");
  return `<section><h2>${escaped(part.title)}</h2>${body}</section>`;
}

/** A part's rows: a list as it is, one row as a list of one, and nothing as none. */
function rowsOf(value: unknown): Readonly<Record<string, unknown>>[] {
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  if (value === null || value === undefined) return [];
  return [value as Record<string, unknown>];
}

/** One row, each field it holds under its label; an empty field is left out. */
function rowList(part: Part, row: Readonly<Record<string, unknown>>, sectionsGiven: Set<string>): string {
  const items = Object.entries(part.fields).flatMap(([key, field]) => {
    const shown = readable(field, row[key], sectionsGiven);
    if (shown === null) return [];
    return [`<div><dt>${escaped(field.label)}</dt><dd>${escaped(shown)}</dd></div>`];
  });
  return `<dl>${items.join("")}</dl>`;
}

/** A value as the page writes it; null for an empty one. `sectionsGiven`: the notice sections the page gave already. */
function readable(field: Field, value: unknown, sectionsGiven: Set<string>): string | null {
  if (value === null || value === undefined || value === "") return null;
  switch (field.as) {
    case "time":
      return indiaTime(asText(value));
    case "day":
      return dayOf(asText(value));
    case "money":
      return typeof value === "number" ? rupees(value) : asText(value);
    case "yesNo":
      return value === 1 || value === true ? "Yes" : "No";
    case "words":
      return eachOf(value, wordsOf);
    case "named":
      return eachOf(value, (each) => field.names?.[each] ?? wordsOf(each));
    case "purpose":
      return purposeTitle(asText(value));
    case "purposes":
      return purposesOf(asText(value));
    case "notice":
      return noticeText(asText(value), sectionsGiven);
    case "text":
      return eachOf(value, (each) => each);
    case "code":
      return null;
  }
}

/** A stored value as text. D1 gives strings and numbers; a hair profile's lists come as arrays. */
function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** A list's items, each written by `write`, joined; a single value written alone. */
function eachOf(value: unknown, write: (text: string) => string): string {
  if (!Array.isArray(value)) return write(asText(value));
  return value.map((each) => write(asText(each))).join(", ");
}

/** "2026-09-21T06:30:00.000Z" → "21 Sep 2026, 12 pm". */
function indiaTime(isoInstant: string): string {
  return `${longDate(isoInstant)}, ${indiaClock(isoInstant)}`;
}

/** A date as it is, or an instant as India's date: some older columns hold a day as an instant. */
function dayOf(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? fullDate(value) : longDate(value);
}

/** A stored code as words: one the config names as it says, any other spaced out ("first_fit" → "First fit"). */
function wordsOf(code: string): string {
  const named: Readonly<Record<string, string>> = MY_DATA.codes;
  const words = named[code];
  if (words !== undefined) return words;
  const spaced = code.replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function purposeTitle(purpose: string): string {
  const titles: Readonly<Record<string, string>> = MY_DATA.purposes;
  return titles[purpose] ?? wordsOf(purpose);
}

/** A JSON list of purposes, as their titles; anything else as it is. */
function purposesOf(stored: string): string {
  let purposes: unknown;
  try {
    purposes = JSON.parse(stored);
  } catch {
    return stored;
  }
  if (!Array.isArray(purposes)) return stored;
  return purposes.map((purpose) => purposeTitle(String(purpose))).join(", ");
}

/**
 * The words a notice's version showed, each of its parts on a line of its own; a version no notice has, such as an
 * erasure's withdrawal, as words. A one-line notice whose section's words the page gave already, as a try-on's
 * photograph and gate notices share, in its consents and its try-ons alike, gives its line.
 */
function noticeText(version: string, sectionsGiven: Set<string>): string {
  const notice = NOTICES.find((each) => each.version === version);
  if (notice === undefined) return wordsOf(version);
  const [line = "", ...section] = notice.text;
  if (!("line" in notice) || section.length === 0) return notice.text.join("\n");
  const words = section.join("\n");
  if (sectionsGiven.has(words)) return line;
  sectionsGiven.add(words);
  return notice.text.join("\n");
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escaped(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}
