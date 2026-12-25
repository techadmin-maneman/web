// No look in the one library hangs on which stylesheet loads last. Where two sheets' classes meet on one element, as a
// part's own class on a kit button, and both set one property at one weight in the one layer, the later file wins; and
// a new page can change the order the build puts the files in. So the class that must win says so by its weight. A
// screen's own class is in no layer and always wins, so only packages/ui's own parts are read.

import { readdirSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { rulesOf } from "../contrast.ts";

const UI = "packages/ui";

/** One declaration a class can bring to the element it is on. */
interface Said {
  readonly selector: string;
  readonly property: string;
  readonly value: string;
  /** How much the selector weighs: its classes, then its tags. */
  readonly weight: string;
}

const splitOutside = (text: string, at: RegExp): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let part = "";
  for (const letter of text) {
    if (letter === "(" || letter === "[") depth += 1;
    if (letter === ")" || letter === "]") depth -= 1;
    if (depth === 0 && at.test(letter)) {
      parts.push(part);
      part = "";
    } else part += letter;
  }
  return [...parts, part].map((each) => each.trim()).filter((each) => each !== "");
};

/** Without `:where(…)`, which weighs nothing. */
const weighed = (selector: string): string => selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "");

function weightOf(selector: string): string {
  const opened = weighed(selector).replace(/:(?:not|is|has)\(/g, " (");
  const tags = opened.replace(/\[[^\]]*\]|::?[\w-]+(?:\([^)]*\))?|\.[\w-]+/g, " ").match(/[a-z][\w-]*/g) ?? [];
  const classes = opened.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[\w-]+/g) ?? [];
  return `${String(classes.length)}.${String(tags.length)}`;
}

/** What each class of a sheet says of the element it is on, by class. */
export function saidBy(rules: readonly (readonly [string, string])[]): Map<string, Said[]> {
  const said = new Map<string, Said[]>();
  for (const [list, body] of rules)
    for (const selector of splitOutside(list, /,/)) {
      const last = splitOutside(selector, /[\s>+~]/).at(-1) ?? "";
      if (last.includes("::")) continue;
      const on = last.replace(/:(?:not|has)\((?:[^()]|\([^()]*\))*\)/g, "");
      for (const [, name = ""] of on.matchAll(/\.([\w-]+)/g))
        for (const declaration of splitOutside(body, /;/)) {
          const [property = "", value = ""] = declaration.split(/:(.*)/s).map((part) => part.trim());
          if (property.startsWith("--")) continue;
          said.set(name, [...(said.get(name) ?? []), { selector, property, value, weight: weightOf(selector) }]);
        }
    }
  return said;
}

const FONT = /^(font-|line-height$)/;
const EDGES = /^(top|right|bottom|left|inset-)/;

/** Whether setting one property sets the other as well, as `margin` sets `margin-top`. */
function sets(whole: string, part: string): boolean {
  if (whole === part) return true;
  if (whole === "font") return FONT.test(part);
  if (whole === "inset") return EDGES.test(part);
  if (whole === "gap") return part === "row-gap" || part === "column-gap";
  if (part.endsWith("-radius") || part === "outline-offset") return false;
  return ["margin", "padding", "border", "background", "flex", "overflow", "outline"].includes(whole)
    ? part.startsWith(`${whole}-`)
    : false;
}

/** The two things said that only the files' order settles, as "selector { property } / selector". */
export function settledByOrder(first: readonly Said[], second: readonly Said[]): string[] {
  return first.flatMap((one) =>
    second
      .filter(
        (other) =>
          one.weight === other.weight &&
          one.value !== other.value &&
          (sets(one.property, other.property) || sets(other.property, one.property)),
      )
      .map((other) => `${one.selector} { ${one.property} } / ${other.selector} { ${other.property} }`),
  );
}

/** A class that can be on an element, and the one value of a prop it is on for, as `look` is "tile". */
interface Worn {
  readonly sheet: string;
  readonly name: string;
  readonly when: readonly [prop: string, value: string] | null;
}

interface Source {
  readonly tree: ts.SourceFile;
  /** The stylesheet each name is, and the file each part or look comes from. */
  readonly sheets: ReadonlyMap<string, string>;
  readonly from: ReadonlyMap<string, string>;
  /** The file's own functions and constants, a part's or a look's among them. */
  readonly named: ReadonlyMap<string, ts.Node>;
}

const program = ts.createProgram(
  readdirSync(UI)
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".d.ts"))
    .map((name) => `${UI}/${name}`),
  { noResolve: true, noLib: true, jsx: ts.JsxEmit.Preserve, types: [] },
);
const checker = program.getTypeChecker();

function readSource(tree: ts.SourceFile): Source {
  const sheets = new Map<string, string>();
  const from = new Map<string, string>();
  const named = new Map<string, ts.Node>();
  for (const statement of tree.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const path = statement.moduleSpecifier.text.replace("./", `${UI}/`);
      const clause = statement.importClause;
      if (path.endsWith(".module.css") && clause?.name !== undefined) sheets.set(clause.name.text, path);
      if (clause?.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings))
        for (const element of clause.namedBindings.elements) from.set(element.name.text, path);
    }
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) named.set(statement.name.text, statement);
    if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList.declarations)
        if (ts.isIdentifier(name) && initializer !== undefined) named.set(name.text, initializer);
  }
  return { tree, sheets, from, named };
}

const sources = new Map(
  program
    .getSourceFiles()
    .filter((tree) => tree.fileName.startsWith(`${UI}/`))
    .map((tree) => [tree.fileName, readSource(tree)]),
);
const sheetsRead = new Map<string, Map<string, Said[]>>();
function readSheet(path: string): Map<string, Said[]> {
  const read = sheetsRead.get(path) ?? saidBy(rulesOf(path));
  sheetsRead.set(path, read);
  return read;
}

/** What a name is set to where it is read: a constant's value, or the function it names. */
function setTo(name: ts.Identifier): ts.Node | undefined {
  const declared = checker.getSymbolAtLocation(name)?.valueDeclaration;
  if (declared === undefined || declared === name.parent) return undefined;
  if (ts.isFunctionDeclaration(declared)) return declared;
  return ts.isVariableDeclaration(declared) && ts.isIdentifier(declared.name) ? declared.initializer : undefined;
}

/** The names a computed class can be, where its type says them; else every class of the sheet. */
function namesOf(key: ts.Expression, sheet: string): string[] {
  const type = checker.getTypeAtLocation(key);
  const kinds = (type.isUnion() ? type.types : [type]).filter((kind) => (kind.flags & ts.TypeFlags.Undefined) === 0);
  const names = kinds.flatMap((kind) => (kind.isStringLiteral() ? [kind.value] : []));
  return names.length > 0 && names.length === kinds.length ? names : [...readSheet(sheet).keys()];
}

const COMPARES = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken]);

/** The prop and the value a class waits for, in `look === "button" && …`. */
function askedOf(node: ts.Node): Worn["when"] {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return null;
  const { left } = node;
  return ts.isBinaryExpression(left) &&
    left.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    ts.isStringLiteral(left.right)
    ? [left.left.getText(), left.right.text]
    : null;
}

/** The parts of an expression that can be worn: a choice's answers, never what it asks or looks up by. */
function wornIn(node: ts.Node): ts.Node[] {
  if (ts.isElementAccessExpression(node)) return [node.expression];
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
  if (ts.isBinaryExpression(node)) {
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return [node.right];
    if (COMPARES.has(node.operatorToken.kind)) return [];
  }
  const parts: ts.Node[] = [];
  ts.forEachChild(node, (part) => {
    parts.push(part);
  });
  return parts;
}

/** Every class an expression can put on an element: its own, and those of the looks it calls. */
function classesIn(node: ts.Node, file: string, seen = new Set<ts.Node>()): Worn[] {
  const source = sources.get(file);
  if (source === undefined || seen.has(node)) return [];
  seen.add(node);
  const found: Worn[] = [];
  const visit = (at: ts.Node, when: Worn["when"]): void => {
    if (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at)) {
      const sheet = ts.isIdentifier(at.expression) ? source.sheets.get(at.expression.text) : undefined;
      if (sheet !== undefined) {
        if (ts.isPropertyAccessExpression(at)) found.push({ sheet, name: at.name.text, when });
        else
          for (const name of namesOf(at.argumentExpression, sheet))
            found.push({ sheet, name, when: when ?? [at.argumentExpression.getText(), name] });
        return;
      }
    }
    if (ts.isIdentifier(at)) {
      const elsewhere = source.from.get(at.text);
      const there = elsewhere === undefined ? undefined : sources.get(elsewhere)?.named.get(at.text);
      const here = setTo(at);
      const looked =
        elsewhere !== undefined && there !== undefined
          ? classesIn(there, elsewhere, seen)
          : here === undefined
            ? []
            : classesIn(here, file, seen);
      found.push(...looked.map((worn) => (when === null ? worn : { ...worn, when })));
    }
    for (const part of wornIn(at)) visit(part, askedOf(at) ?? when);
  };
  visit(node, null);
  return found;
}

/** Whether an expression holds the class handed in as this prop, by a name set to it as well. */
function holds(node: ts.Node, prop: string, seen = new Set<ts.Node>()): boolean {
  if (seen.has(node)) return false;
  seen.add(node);
  if (ts.isIdentifier(node)) {
    if (node.text === prop) return true;
    const set = setTo(node);
    return set !== undefined && !ts.isFunctionLike(set) && holds(set, prop, seen);
  }
  return ts.forEachChild(node, (child) => holds(child, prop, seen)) ?? false;
}

/** Whether a part takes the prop out by its name, so the rest it spreads no longer holds it. */
const takesOut = (part: ts.Node, prop: string): boolean =>
  ts.isFunctionLike(part) &&
  part.parameters.some(
    ({ name }) => ts.isObjectBindingPattern(name) && name.elements.some((element) => element.name.getText() === prop),
  );

const elementOf = (attribute: ts.JsxAttribute | ts.JsxSpreadAttribute) => attribute.parent.parent.tagName.getText();

/** Every class a part puts beside the one handed to it as this prop, the parts it hands that on to among them. */
function besideHanded(part: string, prop: string, file: string, seen = new Set<string>()): Worn[] {
  const found: Worn[] = [];
  const source = sources.get(file);
  if (source === undefined || seen.has(`${file} ${part} ${prop}`)) return found;
  seen.add(`${file} ${part} ${prop}`);
  const drawn = source.named.get(part);
  if (drawn === undefined) {
    const elsewhere = source.from.get(part);
    return elsewhere === undefined ? found : besideHanded(part, prop, elsewhere, seen);
  }
  const handOn = (element: string, as: string): void => {
    if (/^[A-Z]/.test(element)) found.push(...besideHanded(element, as, file, seen));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxSpreadAttribute(node) && !takesOut(drawn, prop)) handOn(elementOf(node), prop);
    if (ts.isJsxAttribute(node) && node.initializer !== undefined && holds(node.initializer, prop)) {
      found.push(...classesIn(node.initializer, file));
      handOn(elementOf(node), node.name.getText());
    }
    ts.forEachChild(node, visit);
  };
  visit(drawn);
  return found;
}

/** Each element of the library's own parts with every class that can be on it, where two sheets' meet. */
function meetings(): { at: string; worn: Worn[] }[] {
  const met: { at: string; worn: Worn[] }[] = [];
  for (const [file, { tree }] of sources) {
    const visit = (node: ts.Node): void => {
      if (ts.isJsxAttribute(node) && node.initializer !== undefined && /className$/i.test(node.name.getText())) {
        const own = classesIn(node.initializer, file);
        const element = elementOf(node);
        const beside = /^[A-Z]/.test(element) && own.length > 0 ? besideHanded(element, node.name.getText(), file) : [];
        const worn = [...own, ...beside];
        const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        if (new Set(worn.map(({ sheet }) => sheet)).size > 1) met.push({ at: `${file}:${String(line)}`, worn });
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return met;
}

const said = ({ sheet, name }: Worn): Said[] => readSheet(sheet).get(name) ?? [];

/** Whether two classes are never on at once: each waits for a value of its own of the one prop. */
const apart = (one: Worn, other: Worn): boolean =>
  one.when !== null && other.when !== null && one.when[0] === other.when[0] && one.when[1] !== other.when[1];

/** Two that no element is at once: a search's box draws no icon of its own, and a photograph's label is never busy. */
const NEVER_BOTH = [
  ["search-input.module.css", ".withIcon .box"],
  ["photo-pick.module.css", '.button[aria-busy="true"]'],
] as const;
const neverBoth = (one: Worn, clash: string): boolean =>
  NEVER_BOTH.some(([sheet, selector]) => one.sheet === `${UI}/${sheet}` && clash.includes(` / ${selector} {`));

describe("two stylesheets of the library on one element", () => {
  it("never leave a look to the order their files load in", () => {
    const met = meetings();
    expect(met.length).toBeGreaterThan(30);
    const settled = met.flatMap(({ at, worn }) =>
      worn.flatMap((one, index) =>
        worn
          .slice(index + 1)
          .filter((other) => other.sheet !== one.sheet && !apart(one, other))
          .flatMap((other) =>
            settledByOrder(said(one), said(other))
              .filter((clash) => !neverBoth(one, clash))
              .map((clash) => `${at}: ${clash}`),
          ),
      ),
    );
    expect([...new Set(settled)]).toEqual([]);
  });

  it.each([
    [".a { margin: 0 }", ".b { margin-top: 8px }", 1],
    [".a { font: inherit }", ".b { font-size: 14px }", 1],
    [".a:where(.c) { color: red }", ".b { color: blue }", 1],
    [".a.a { margin: 0 }", ".b { margin-top: 8px }", 0],
    [".x .a { color: red }", ".b { color: blue }", 0],
    [".a { color: red }", ".b { color: red }", 0],
    [".a { border: 0 }", ".b { border-radius: 4px }", 0],
    [".a > .c { color: red }", ".b { color: blue }", 0],
  ])("reads %s with %s as %i left to the order", (one, other, count) => {
    const rules = (css: string) => saidBy([[css.split("{")[0]?.trim() ?? "", /\{(.*)\}/.exec(css)?.[1] ?? ""]]);
    expect(settledByOrder(rules(one).get("a") ?? [], rules(other).get("b") ?? [])).toHaveLength(count);
  });
});
