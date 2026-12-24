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

function drawnIn(path: string): Drawn[] {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const sheets = new Map<string, string>();
  for (const each of source.statements) {
    if (!ts.isImportDeclaration(each) || !ts.isStringLiteral(each.moduleSpecifier)) continue;
    const from = join(dirname(path), each.moduleSpecifier.text).replaceAll("\\", "/");
    const name = each.importClause?.name?.text;
    if (name !== undefined && from.endsWith(".module.css") && existsSync(from)) sheets.set(name, from);
  }
  const found: Drawn[] = [];
  const visit = (node: ts.Node, within: string | null): void => {
    let inside = within;
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const said = (name: string) =>
        node.attributes.properties
          .filter(ts.isJsxAttribute)
          .find((each) => each.name.getText() === name)
          ?.initializer?.getText() ?? null;
      const ground = said("data-ground");
      // The last class named is the one that tells it from its like: classes(styles.screen, styles.inkScreen).
      const [, sheet = "", name = ""] =
        [...(said("className") ?? said("class") ?? "").matchAll(/(\w+)\.(\w+)/g)].at(-1) ?? [];
      const from = sheets.get(sheet);
      if (from !== undefined) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        found.push({
          ...{ at: `${path}:${String(line)}`, key: `${from} .${name}` },
          ...{ body: bodyOf(from, name), ground, within },
        });
      }
    }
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
  visit(source, null);
  return found;
}

const drawn = files.flatMap(drawnIn);
const NAVY = '"ink"';
const ROLES = new Map([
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

it("a card within a navy part says it is white", () => {
  const cards = drawn.filter(({ within, body }) => within === NAVY && body.includes("background: var(--ui-raised)"));
  expect(cards.length).toBeGreaterThan(0);
  expect(cards.filter(({ ground }) => ground === null).map(({ at, key }) => `${at} ${key}`)).toEqual([]);
});
