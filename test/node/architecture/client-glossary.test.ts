// The client reads one word for each thing (docs/glossary.md, "The client's words"): what the site, the app's content
// and the WhatsApp messages say. A consent notice keeps the words its version was published in, and the legal pages,
// in counsel's words, may say "photograph", "simulation", "consultation" and the terms' "Mane Man Credits". Only prose
// is read: a string with a space in it, or a word with a capital.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { approvedTemplate, NEXT_VERSION } from "../../../src/config/approved-templates.ts";
import { HINDI_TEXTS } from "../../../src/config/hindi-templates.ts";
import { isKnownTemplate, TEMPLATES } from "../../../src/config/message-templates.ts";
import { NOTICES } from "../../../src/config/notices.ts";
import { BOOK_BEFORE, READY_TO_BOOK_BEFORE } from "../../../src/config/whatsapp-menu.ts";

const ROOTS = ["apps/app/src/content", "site/src/content", "packages/web-kit"];
const MESSAGES = "src/config/message-templates.ts";
const LEGAL = new Set(
  ["privacy-policy", "terms-and-conditions", "aftercare", "offer-terms"].map(
    (page) => `site/src/content/site/${page}.ts`,
  ),
);

/** The product's name until docs/decisions/0387-hair-patch.md, in English and in Hindi. */
const HAIR_SYSTEM = /\bhair\s+systems?\b|हेयर\s*सिस्टम/i;

/** The product by half its name, where the glossary says both words. */
const HALF_NAME = /(?<!\bhair[\s-])\b(?:patch(?:es)?|pieces?|systems?)\b|(?<!हेयर )पैच|पीस/i;

/** Where those words name something else: an API route, a computer's system, the Settings section, a page's own font. */
const ANOTHER_THING =
  /\b(?:GET|POST|PUT|PATCH|DELETE) \/\S*|\boperating system\b|\bsystem testing\b|\bsystem-ui\b|-apple-system\b|^System$|· System$/g;

const namesHalf = (text: string): boolean => HALF_NAME.test(text.replace(ANOTHER_THING, ""));

const CONSULTATION = /(?<!-)\b(?:consultations?|consulted)\b(?!-)|कंसल्टेशन/i;

/** A notice's words, kept as they were published wherever they are shown. */
const PUBLISHED: ReadonlySet<string> = new Set(NOTICES.flatMap((notice) => notice.text));

/**
 * The words kept as they were approved: a WhatsApp text's and its buttons', where a next version takes over from it;
 * and the words a chat still opens with from an old link. And Care's task, as its name was approved.
 */
const KEPT: ReadonlySet<string> = new Set([
  ...Object.keys(NEXT_VERSION)
    .filter(isKnownTemplate)
    .flatMap((name) => [
      ...[TEMPLATES[name], HINDI_TEXTS[name] ?? ""].flatMap((text) => [text, ...text.split(/\{\{\d+\}\}/)]),
      ...[approvedTemplate(name), approvedTemplate(name, "hi")].flatMap((form) =>
        form === null
          ? []
          : [form.body, ...form.buttons.flatMap((button) => ("label" in button ? [button.label] : []))],
      ),
    ]),
  ...BOOK_BEFORE,
  READY_TO_BOOK_BEFORE,
  "Problem with their patch",
]);
/** The files those words are kept in: anywhere else they are caught. */
const KEPT_IN = new Set([
  MESSAGES,
  "src/config/hindi-templates.ts",
  "src/config/approved-templates.ts",
  "src/config/whatsapp-menu.ts",
  "apps/ops/src/content/tasks.ts",
]);
/** The head over how many there are of a kind of tool, each of them a piece (docs/decisions/0378-tools-and-kits.md). */
const isToolsCount = (path: string, text: string): boolean =>
  path === "apps/ops/src/content/tools.ts" && text === "Pieces";
const isKept = (path: string, text: string): boolean =>
  PUBLISHED.has(text) || (KEPT_IN.has(path) && KEPT.has(text)) || isToolsCount(path, text);

/** What else a person reads: the console, the technician app, and the API's own words. */
const STAFF_ROOTS = ["apps/ops/src", "apps/tech/src", "src/config", "src/domain", "src/policy", "src/queues"];

/** Whose prose only developers read: the API's descriptions, a comment within a query, the register of personal data. */
const DEVELOPERS_READ = new Set([
  "src/domain/field/job-event-bodies.ts",
  "src/domain/ops/task-queues.ts",
  "src/policy/personal-data.ts",
]);

/** Each word the client never reads, with the one they do. */
const NOT_SAID: readonly { readonly word: RegExp; readonly say: string; readonly legalMay?: true }[] = [
  { word: /\bcredits?\b/i, say: "free service visit", legalMay: true },
  { word: /\bno-show|\bnot home\b/i, say: "missed visit" },
  { word: /\bhouse (example|sample)|\bour example\b|\bA Mane Man example\b/i, say: "the Mane Man example card" },
  { word: /\brevoke/i, say: "switch off" },
  { word: /\bmonthly (service|visit)/i, say: "service visit, every month" },
  { word: /\bphotograph/i, say: "photo", legalMay: true },
  { word: /\bsimulation/i, say: "look", legalMay: true },
  { word: HAIR_SYSTEM, say: "hair patch" },
];

function filesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name).replaceAll("\\", "/");
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : filesUnder(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

/** A query, whose tables and columns keep the code's names. */
const QUERY = /\b(?:SELECT|INSERT|UPDATE|WHERE|JOIN|EXISTS|GROUP BY|AND [a-z]+\.)| AS [a-z]+$|'[a-z_]+'/;

/** The prose in a file: each string or template part with a space in it, or a word with a capital, and its line. */
function proseOf(path: string): { readonly text: string; readonly line: number }[] {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const found: { text: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      const { text } = node;
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      if (
        (text.includes(" ") || /^[A-Z][a-z]+$/.test(text)) &&
        !ts.isImportDeclaration(node.parent) &&
        !ts.isLiteralTypeNode(node.parent)
      )
        found.push({ text, line });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const prose = [...ROOTS.flatMap(filesUnder), MESSAGES].flatMap((path) =>
  proseOf(path)
    .filter((each) => !isKept(path, each.text))
    .map((each) => ({ ...each, path })),
);

describe("the client's words", () => {
  it("are read", () => {
    expect(prose.length).toBeGreaterThan(1000);
  });

  it.each(NOT_SAID.map((rule) => [rule.say, rule] as const))("say %s", (_, rule) => {
    const said = prose.filter((each) => rule.word.test(each.text) && !(rule.legalMay === true && LEGAL.has(each.path)));
    expect(said.map((each) => `${each.path}:${String(each.line)} ${each.text.slice(0, 80)}`)).toEqual([]);
  });
});

describe("the staff's words", () => {
  it("say hair patch, in the console, the technician app and what the API says", () => {
    const said = STAFF_ROOTS.flatMap(filesUnder)
      .filter((path) => !path.endsWith("/api-schema.ts") && !DEVELOPERS_READ.has(path))
      .flatMap((path) => proseOf(path).map((each) => ({ ...each, path })))
      .filter((each) => HAIR_SYSTEM.test(each.text));
    expect(said.map((each) => `${each.path}:${String(each.line)} ${each.text.slice(0, 80)}`)).toEqual([]);
    expect(readFileSync("apps/tech/src/lang/app-hi.json", "utf8")).not.toMatch(HAIR_SYSTEM);
  });
});

/** Everywhere we write words a person reads, but the legal pages, which change at their next version. */
const EVERY_ROOT = [...STAFF_ROOTS, "apps/app/src", "site/src", "packages"];
const NOT_COPY = new Set([
  ...LEGAL,
  ...DEVELOPERS_READ,
  // The prototype's words, held beside the ones the site shows.
  "site/src/content/design-placeholders.ts",
  // The words a note may be made of to reach a call: matched, and never said.
  "src/policy/everyday-words.ts",
]);

describe("everyone's words", () => {
  const all = EVERY_ROOT.flatMap(filesUnder)
    .filter((path) => !path.endsWith("/api-schema.ts") && !NOT_COPY.has(path))
    .flatMap((path) => proseOf(path).map((each) => ({ ...each, path })))
    .filter((each) => !isKept(each.path, each.text) && !QUERY.test(each.text));
  const hindi = readFileSync("apps/tech/src/lang/app-hi.json", "utf8");
  const where = (said: typeof all) => said.map((each) => `${each.path}:${String(each.line)} ${each.text.slice(0, 80)}`);

  it("name the product by both its words: hair patch, never patch, piece or system alone", () => {
    expect(where(all.filter((each) => namesHalf(each.text)))).toEqual([]);
    // An amount in the unit an item is counted in, "2 pieces", names no product.
    const amounts = new Set(['"match": "^([\\\\d.]+) pieces?$",', '"hi": "$1 पीस"']);
    expect(hindi.split("\n").filter((line) => namesHalf(line) && !amounts.has(line.trim()))).toEqual([]);
  });

  it("call the free first visit a demo", () => {
    expect(where(all.filter((each) => CONSULTATION.test(each.text)))).toEqual([]);
    expect(hindi).not.toMatch(CONSULTATION);
  });

  it("are kept as approved only where a message's own words are, never on a button of ours", () => {
    expect(isKept(MESSAGES, TEMPLATES.launch_alert_v1)).toBe(true);
    expect(isKept("src/config/approved-templates.ts", "Book a consultation")).toBe(true);
    expect(isKept("apps/ops/src/content/campaign-links.ts", "Book a consultation")).toBe(false);
  });

  it("are caught where they say half the name, and not where they say another thing", () => {
    for (const text of ["Current patch", "The piece’s label", "Your system", "hair patch and patches", "मौजूदा पैच"])
      expect(namesHalf(text), text).toBe(true);
    for (const text of ["Hair patch now", "hair\u00a0patches", "PATCH /api/zones/{name}", "System", "हेयर पैच"])
      expect(namesHalf(text), text).toBe(false);
  });
});
