// The arrow after the words of a link that opens a new tab (packages/ui/TextLink.tsx) stands clear of them whatever a
// screen's own class does to the link: the link never pulls the arrow back over its words, and no screen's class
// narrows the room before it. Schedule's stood on the "am" of a time (e2e/tech/schedule.e2e.ts measures it).

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path/posix";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOTS = ["apps/app/src", "apps/ops/src", "apps/tech/src", "packages/ui", "site/src"];

const filesUnder = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesUnder(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });

/** Every rule of a stylesheet, its selector and what it sets. */
const rulesOf = (path: string) =>
  [
    ...readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .matchAll(/([^{};]+)\{([^{}]*)\}/g),
  ].map(([, selector = "", sets = ""]) => ({ selector: selector.trim(), sets }));

/** What would bring the arrow nearer the words: a gap of the screen's own, or anything pulled back or drawn together. */
const NARROWS =
  /(?:^|[\s;])(?:(?:column-)?gap\s*:|(?:margin|letter-spacing|word-spacing)[\w-]*\s*:[^;]*[\s(:*]-(?:[\d.]|var|calc))/;

/** Each class a link to a new tab is given, as "file: stylesheet .class". */
function classesGiven(file: string): { readonly sheet: string; readonly name: string }[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const sheets = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const name = statement.importClause?.name?.text;
    if (name !== undefined && from.endsWith(".module.css"))
      sheets.set(name, from.startsWith(".") ? join(dirname(file), from) : from.replace("@maneman/ui/", "packages/ui/"));
  }
  const given: { sheet: string; name: string }[] = [];
  const read = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const sheet = sheets.get(node.expression.text);
      if (sheet !== undefined) given.push({ sheet, name: node.name.text });
    }
    ts.forEachChild(node, read);
  };
  const visit = (node: ts.Node): void => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === "TextLink") {
      const props = node.attributes.properties.filter(ts.isJsxAttribute);
      const named = (name: string) => props.find((prop) => prop.name.getText() === name);
      const className = named("className");
      if (named("newTab") !== undefined && className !== undefined) read(className);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return given;
}

/** The list rows said to open a new tab, and whether each is drawn as one that leaves. */
function rowsOut(file: string): { readonly where: string; readonly leaves: boolean }[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rows: { where: string; leaves: boolean }[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === "ListRow") {
      const props = node.attributes.properties.filter(ts.isJsxAttribute);
      const named = (name: string) => props.find((prop) => prop.name.getText() === name);
      if (/\bnewTab\b/.test(named("label")?.getText() ?? ""))
        rows.push({ where: file, leaves: named("leaves") !== undefined || named("href") !== undefined });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return rows;
}

describe("the arrow out of a page", () => {
  it("ends every list row that says it opens a new tab", () => {
    const rows = ROOTS.flatMap(filesUnder).flatMap(rowsOut);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.filter(({ leaves }) => !leaves)).toEqual([]);
  });

  it("is never pulled back over the words it follows", () => {
    const pulled = rulesOf("packages/ui/text-link.module.css").filter(
      ({ selector, sets }) =>
        /\.(?:out|mark)\b/.test(selector) &&
        /margin(?:-inline-start|-left|-inline)?\s*:[^;]*[\s(:*]-(?:[\d.]|var|calc)/.test(sets),
    );
    expect(pulled).toEqual([]);
  });

  it("keeps its room under every class a screen gives the link", () => {
    const given = ROOTS.flatMap(filesUnder).flatMap(classesGiven);
    expect(given.map(({ name }) => name)).toEqual(expect.arrayContaining(["promptLink", "terms", "drive"]));
    const narrowed = given.flatMap(({ sheet, name }) =>
      rulesOf(sheet)
        .filter(
          ({ selector, sets }) => new RegExp(`\\.${name}(?![\\w-])[^\\s>+~]*$`).test(selector) && NARROWS.test(sets),
        )
        .map(({ selector }) => `${sheet} ${selector}`),
    );
    expect(narrowed).toEqual([]);
  });
});
