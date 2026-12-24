// A part that says it stands on navy (data-ground="ink") has every word inside it drawn white, so it has to paint the
// navy itself, and a card within it has to say it is white again: else words are white on white, or a card turns navy.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const ROOTS = ["apps/app/src", "apps/ops/src", "apps/tech/src", "packages/ui"];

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
      const [, sheet = "", name = ""] = [...(said("className") ?? "").matchAll(/(\w+)\.(\w+)/g)].at(-1) ?? [];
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
const navy = drawn.filter(({ ground }) => ground === NAVY);

it("a part that says it is navy paints it", () => {
  expect(navy.length).toBeGreaterThan(5);
  expect(navy.filter(({ body }) => !/background(?:-color)?:/.test(body)).map(({ at, key }) => `${at} ${key}`)).toEqual(
    [],
  );
});

it("a look that is navy somewhere says so everywhere it is worn", () => {
  const looks = new Set(navy.map(({ key }) => key));
  expect(
    drawn.filter(({ key, ground }) => looks.has(key) && ground === null).map(({ at, key }) => `${at} ${key}`),
  ).toEqual([]);
});

it("a card within a navy part says it is white", () => {
  const cards = drawn.filter(({ within, body }) => within === NAVY && body.includes('background: var(--ui-raised)'));
  expect(cards.length).toBeGreaterThan(0);
  expect(cards.filter(({ ground }) => ground === null).map(({ at, key }) => `${at} ${key}`)).toEqual([]);
});
