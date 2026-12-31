// A part that says it stands on navy (data-ground="ink") has every word inside it drawn white, so it has to paint the
// navy itself, and a card within it has to say it is white again: else words are white on white, or a card turns navy.
// Words drawn on it in a colour of their own are read on the navy too.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { hexOf, ratio, rolesIn } from "../contrast.ts";

const ROOTS = ["apps/app/src", "apps/ops/src", "apps/tech/src", "packages/ui", "site/src"];

/** An element with a class of a stylesheet: which one, what its rule says, and the ground it and those around it name. */
interface Drawn {
  readonly at: string;
  readonly key: string;
  readonly body: string;
  readonly ground: string | null;
  readonly within: string | null;
}

const files = ROOTS.flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => `${root}/${file.replaceAll("\\", "/")}`),
);

/** The rules of a class standing alone: its own look, not one it takes inside another. */
function bodyOf(sheet: string, name: string): string {
  const css = readFileSync(sheet, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(([, selector = ""]) => selector.split(",").some((each) => each.trim() === `.${name}`))
    .map(([, , body = ""]) => body)
    .join("\n");
}

/** A file read once: its tree, its stylesheets, what it imports from our own code, and what it declares by name. */
interface Read {
  readonly path: string;
  readonly source: ts.SourceFile;
  readonly sheets: Map<string, string>;
  readonly imports: Map<string, string>;
  readonly declared: Map<string, ts.Node>;
}

const reads = new Map<string, Read>();
const NAVY = '"ink"';

function readOf(path: string): Read {
  const known = reads.get(path);
  if (known !== undefined) return known;
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const read: Read = { path, source, sheets: new Map(), imports: new Map(), declared: new Map() };
  for (const each of source.statements) {
    if (ts.isFunctionDeclaration(each) && each.name !== undefined) read.declared.set(each.name.text, each);
    if (ts.isVariableStatement(each))
      for (const one of each.declarationList.declarations) read.declared.set(one.name.getText(), one);
    if (!ts.isImportDeclaration(each) || !ts.isStringLiteral(each.moduleSpecifier)) continue;
    const said = each.moduleSpecifier.text;
    const from = said.startsWith("@maneman/ui/")
      ? `packages/ui/${said.slice("@maneman/ui/".length)}.tsx`
      : join(dirname(path), said).replaceAll("\\", "/");
    if (!existsSync(from)) continue;
    const whole = each.importClause?.name?.text;
    if (whole !== undefined && from.endsWith(".module.css")) read.sheets.set(whole, from);
    const named = each.importClause?.namedBindings;
    if (from.endsWith(".tsx") && named !== undefined && ts.isNamedImports(named))
      for (const one of named.elements) read.imports.set(one.name.text, from);
  }
  reads.set(path, read);
  return read;
}

/** What a node draws, and, within a navy part, what the components and functions it names draw there. */
function drawnBy(read: Read, from: ts.Node, ground: string | null, followed: Set<string>): Drawn[] {
  const found: Drawn[] = [];
  const follow = (name: string): void => {
    const path = read.imports.get(name) ?? read.path;
    const there = readOf(path);
    const body = there.declared.get(name);
    if (body === undefined || followed.has(`${path} ${name}`)) return;
    followed.add(`${path} ${name}`);
    found.push(...drawnBy(there, body, NAVY, followed));
  };
  const visit = (node: ts.Node, within: string | null): void => {
    let inside = within;
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const said = (name: string) =>
        node.attributes.properties
          .filter(ts.isJsxAttribute)
          .find((each) => each.name.getText() === name)
          ?.initializer?.getText() ?? null;
      // The last class named is the one that tells it from its like: classes(styles.screen, styles.inkScreen).
      const [, sheet = "", name = ""] =
        [...(said("className") ?? said("class") ?? "").matchAll(/(\w+)\.(\w+)/g)].at(-1) ?? [];
      const css = read.sheets.get(sheet);
      if (css !== undefined) {
        const line = read.source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        found.push({
          ...{ at: `${read.path}:${String(line)}`, key: `${css} .${name}` },
          ...{ body: bodyOf(css, name), ground: said("data-ground"), within },
        });
      }
      if (within === NAVY && ts.isIdentifier(node.tagName)) follow(node.tagName.text);
    }
    if (ts.isCallExpression(node) && within === NAVY && ts.isIdentifier(node.expression)) follow(node.expression.text);
    if (ts.isJsxElement(node)) {
      const own = node.openingElement.attributes.properties
        .filter(ts.isJsxAttribute)
        .find((each) => each.name.getText() === "data-ground");
      inside = own?.initializer?.getText() ?? within;
      visit(node.openingElement, within);
      for (const child of node.children) visit(child, inside);
      return;
    }
    ts.forEachChild(node, (child) => {
      visit(child, inside);
    });
  };
  visit(from, ground);
  return found;
}

const drawn = files.flatMap((path) => drawnBy(readOf(path), readOf(path).source, null, new Set()));
const ROLES = new Map([
  ...rolesIn("packages/ui/base.css", ":root"),
  ...rolesIn("site/src/styles/tokens-site.css", ":root"),
  ...rolesIn("apps/app/src/styles/tokens.css", ":root"),
  ...rolesIn("apps/tech/src/styles/tokens.css", ":root"),
  ...rolesIn("packages/brand/tokens.css", '[data-ground="ink"]'),
]);

/** What a rule's last declaration of a property names, as it is drawn on navy; null where it names no colour. */
function onNavy(body: string, property: string): string | null {
  const [, value = ""] = [...body.matchAll(new RegExp(`(?:^|[\\s;])${property}:\\s*([^;]+)`, "g"))].at(-1) ?? [];
  let name = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1];
  if (name === undefined) return null;
  for (let next = ROLES.get(name); next !== undefined; next = ROLES.get(name)) name = next;
  return hexOf(name);
}

const navy = drawn.filter(({ ground }) => ground === NAVY);

it("a part that says it is navy paints it", () => {
  const unpainted = navy.filter(({ body }) => {
    const ground = onNavy(body, "background");
    return ground === null || ratio(ground, "#ffffff") < 7;
  });
  expect(navy.length).toBeGreaterThan(5);
  expect(unpainted.map(({ at, key }) => `${at} ${key}`)).toEqual([]);
});

it("words with a colour of their own are read on the navy they stand on", () => {
  const own = drawn.filter(({ within, ground }) => within === NAVY && ground === null);
  const read = own.flatMap(({ at, key, body }) => {
    const words = onNavy(body, "color");
    return words === null ? [] : [{ at, key, ratio: ratio(words, onNavy(body, "background") ?? hexOf("--ink")) }];
  });
  expect(read.length).toBeGreaterThan(5);
  expect(read.filter((each) => each.ratio < 4.5)).toEqual([]);
});

it("a look that is navy somewhere says so everywhere it is worn", () => {
  const looks = new Set(navy.map(({ key }) => key));
  expect(
    drawn.filter(({ key, ground }) => looks.has(key) && ground === null).map(({ at, key }) => `${at} ${key}`),
  ).toEqual([]);
});

/**
 * The technician's screen frame, worn grey: what is loading, a job that did not load, and a close with its cards, stand
 * on the page itself.
 */
const ON_THE_PAGE = [
  "apps/tech/src/frame/JobFailed.tsx",
  "apps/tech/src/frame/States.tsx",
  "apps/tech/src/steps/CloseOut.tsx",
];

it("a look that is a white card somewhere says so everywhere it is worn", () => {
  const looks = new Set(drawn.filter(({ ground }) => ground === '"card"').map(({ key }) => key));
  const silent = drawn.filter(
    ({ at, key, ground }) => looks.has(key) && ground === null && !ON_THE_PAGE.some((file) => at.startsWith(file)),
  );
  expect([...new Set(silent.map(({ at, key }) => `${at} ${key}`))]).toEqual([]);
});

it("a card within a navy part says it is white", () => {
  const cards = drawn.filter(({ within, body }) => within === NAVY && body.includes("background: var(--ui-raised)"));
  expect(cards.length).toBeGreaterThan(0);
  expect(cards.filter(({ ground }) => ground === null).map(({ at, key }) => `${at} ${key}`)).toEqual([]);
});
