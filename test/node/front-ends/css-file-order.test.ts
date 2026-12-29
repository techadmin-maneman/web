// No look in the one library hangs on which stylesheet loads last. Where two sheets' classes meet on one element, as a
// part's own class on a kit button, and both set one property at one weight in the one layer, the later file wins; and
// a new page can change the order the build puts the files in. So the class that must win says so by its weight. A
// screen's own class is in no layer and always wins, so only the library's stylesheets are held to it, wherever a
// screen or a part draws with them. What reaches a child through its parent (`.row > *`) is not read.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path/posix";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { rulesOf } from "../contrast.ts";

const UI = "packages/ui";

/** One declaration a class can bring to the element it is on. */
interface Said {
  readonly selector: string;
  readonly property: string;
  readonly value: string;
  /** How much it weighs: its selector's classes, then its tags, all of it above any other where it is `!important`. */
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
          const weight = `${value.endsWith("!important") ? "!" : ""}${weightOf(selector)}`;
          said.set(name, [...(said.get(name) ?? []), { selector, property, value, weight }]);
        }
    }
  return said;
}

const SIDES = ["top", "right", "bottom", "left"];
const ON: Readonly<Record<string, readonly string[]>> = {
  "inline-start": ["left"],
  "inline-end": ["right"],
  "block-start": ["top"],
  "block-end": ["bottom"],
  inline: ["left", "right"],
  block: ["top", "bottom"],
};
const of = (whole: string, ...parts: string[]) => parts.map((part) => `${whole}-${part}`);
/** What a shorthand sets, but for a box's sides (`leaves`). */
const SHORT: Readonly<Record<string, readonly string[]>> = {
  background: of("background", "color", "image", "position", "size", "repeat", "clip", "origin", "attachment"),
  "border-radius": ["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => `border-${corner}-radius`),
  flex: of("flex", "grow", "shrink", "basis"),
  "flex-flow": of("flex", "direction", "wrap"),
  font: [
    ...of("font", "family", "size", "weight", "style", "stretch", "variant-caps", "variant-numeric"),
    "line-height",
  ],
  "font-variant": of("font-variant", "caps", "numeric"),
  gap: ["row-gap", "column-gap"],
  "grid-column": of("grid-column", "start", "end"),
  "grid-row": of("grid-row", "start", "end"),
  "grid-area": [...of("grid-row", "start", "end"), ...of("grid-column", "start", "end")],
  "grid-template": of("grid-template", "rows", "columns", "areas"),
  outline: of("outline", "width", "style", "color"),
  overflow: of("overflow", "x", "y"),
  "place-content": ["align-content", "justify-content"],
  "place-items": ["align-items", "justify-items"],
  "place-self": ["align-self", "justify-self"],
  "text-decoration": of("text-decoration", "line", "style", "color", "thickness"),
};
const BOX =
  /^(margin|padding|inset|border)(?:-((?:inline|block)(?:-start|-end)?|top|right|bottom|left))?(?:-(width|style|color))?$/;

/** The single things a property sets: `margin-inline` the left and the right margin, `border-color` four colours. */
function leaves(property: string): readonly string[] {
  if (SIDES.includes(property)) return [`inset-${property}`];
  const [, box, side, line] = BOX.exec(property) ?? [];
  if (box === undefined) return SHORT[property] ?? [property];
  const sides = side === undefined ? SIDES : (ON[side] ?? [side]);
  const lines = box !== "border" ? [""] : line === undefined ? ["-width", "-style", "-color"] : [`-${line}`];
  return sides.flatMap((each) => lines.map((what) => `${box}-${each}${what}`));
}

/** Whether two properties set one thing between them, as `margin` and `margin-top` do. */
const meet = (one: string, other: string): boolean => leaves(one).some((leaf) => leaves(other).includes(leaf));

/** The two things said that only the files' order settles, as "selector { property } / selector". */
export function settledByOrder(first: readonly Said[], second: readonly Said[]): string[] {
  return first.flatMap((one) =>
    second
      .filter((other) => one.weight === other.weight && one.value !== other.value && meet(one.property, other.property))
      .map((other) => `${one.selector} { ${one.property} } / ${other.selector} { ${other.property} }`),
  );
}

/** A class that can be on an element, and what each prop it waits for has to be, as `look` is "tile". */
interface Worn {
  readonly sheet: string;
  readonly name: string;
  readonly when: readonly (readonly [prop: string, value: string])[];
}

interface Source {
  readonly tree: ts.SourceFile;
  /** The stylesheet each name is, and the file each part or look comes from. */
  readonly sheets: ReadonlyMap<string, string>;
  readonly from: ReadonlyMap<string, string>;
  /** The file's own functions and constants, a part's or a look's among them. */
  readonly named: ReadonlyMap<string, ts.Node>;
}

const ROOTS = [UI, "apps/app/src", "apps/ops/src", "apps/tech/src", "site/src"];
const program = ts.createProgram(
  ROOTS.flatMap((root) =>
    readdirSync(root, { recursive: true, encoding: "utf8" })
      .map((name) => `${root}/${name.replaceAll("\\", "/")}`)
      .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts") && !path.includes("/node_modules/")),
  ),
  { noResolve: true, noLib: true, jsx: ts.JsxEmit.Preserve, types: [] },
);
const checker = program.getTypeChecker();

/** The file an import names, where it is the library's or beside the one that imports it. */
function fileOf(specifier: string, importer: string): string {
  if (specifier.startsWith(".")) return normalize(join(dirname(importer), specifier));
  const path = specifier.replace(/^@maneman\/ui\//, `${UI}/`);
  return [path, `${path}.tsx`, `${path}.ts`].find((each) => program.getSourceFile(each) !== undefined) ?? path;
}

function readSource(tree: ts.SourceFile): Source {
  const sheets = new Map<string, string>();
  const from = new Map<string, string>();
  const named = new Map<string, ts.Node>();
  for (const statement of tree.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const path = fileOf(statement.moduleSpecifier.text, tree.fileName);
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
    .filter((tree) => ROOTS.some((root) => tree.fileName.startsWith(`${root}/`)))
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

/** What a part of an expression waits for: `look === "button" && …`, or one of a choice's two answers. */
function askedOf(node: ts.Node, part: ts.Node): Worn["when"] {
  if (ts.isConditionalExpression(node)) return [[node.condition.getText(), String(part === node.whenTrue)]];
  if (!ts.isBinaryExpression(node)) return [];
  if (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    return [[node.left.getText(), part === node.left ? "given" : "none"]];
  if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return [];
  const { left } = node;
  return ts.isBinaryExpression(left) &&
    left.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    ts.isStringLiteral(left.right)
    ? [[left.left.getText(), left.right.text]]
    : [];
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
            found.push({ sheet, name, when: [...when, [at.argumentExpression.getText(), name]] });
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
      found.push(...looked.map((worn) => ({ ...worn, when: [...when, ...worn.when] })));
    }
    for (const part of wornIn(at)) visit(part, [...when, ...askedOf(at, part)]);
  };
  visit(node, []);
  return found;
}

/** An element drawn in an expression, as a fact's value is handed to its row: its classes are its own to wear. */
const isDrawn = (node: ts.Node): boolean =>
  ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);

/** Whether an expression holds the class handed in as this prop, by a name set to it as well. */
function holds(node: ts.Node, prop: string, seen = new Set<ts.Node>()): boolean {
  if (seen.has(node) || isDrawn(node)) return false;
  seen.add(node);
  if (ts.isIdentifier(node)) {
    if (node.text === prop) return true;
    const set = setTo(node);
    return set !== undefined && !ts.isFunctionLike(set) && holds(set, prop, seen);
  }
  return ts.forEachChild(node, (child) => holds(child, prop, seen)) ?? false;
}

/** Whether what a part spreads can hold the prop: its own props, or the rest of them, the prop not taken out by name. */
const spreads = (part: ts.Node, spread: ts.JsxSpreadAttribute, prop: string): boolean =>
  ts.isFunctionLike(part) &&
  part.parameters.some(({ name }) =>
    ts.isObjectBindingPattern(name)
      ? name.elements.some(
          ({ name: rest, dotDotDotToken }) => dotDotDotToken && rest.getText() === spread.expression.getText(),
        ) && !name.elements.some((element) => element.name.getText() === prop)
      : name.getText() === spread.expression.getText(),
  );

/** Whether a class is only for where none was handed in, as in `className ?? textLinkLook()`. */
const forNone = (worn: Worn, prop: string): boolean =>
  worn.when.some(([asked, given]) => given === "none" && asked.split(".").at(-1) === prop);

/** An answer worked out once for each key: the same few classes and parts are met on hundreds of elements. */
function once<A>(work: (...key: string[]) => A): (...key: string[]) => A {
  const known = new Map<string, A>();
  return (...key) => {
    const name = key.join("\n");
    const answer = known.has(name) ? (known.get(name) as A) : work(...key);
    known.set(name, answer);
    return answer;
  };
}

/** Whether a sheet is in the library's layer: one in none, as what is only read aloud, always wins. */
const inLayer = once((sheet = "") => readFileSync(sheet, "utf8").includes("@layer ui {"));

const elementOf = (attribute: ts.JsxAttribute | ts.JsxSpreadAttribute) => attribute.parent.parent.tagName.getText();

/** What an element is given: a prop by name, or each of an object spread on it, as a button's `{...look}` is. */
function givenBy(node: ts.Node): { readonly name: string; readonly value: ts.Expression }[] {
  if (ts.isJsxAttribute(node)) {
    const value = node.initializer as ts.Expression | undefined;
    return value === undefined ? [] : [{ name: node.name.getText(), value }];
  }
  if (!ts.isJsxSpreadAttribute(node) || !ts.isIdentifier(node.expression)) return [];
  const spread = setTo(node.expression);
  if (spread === undefined || !ts.isObjectLiteralExpression(spread)) return [];
  return spread.properties
    .filter(ts.isPropertyAssignment)
    .map(({ name, initializer }) => ({ name: name.getText(), value: initializer }));
}

/**
 * Every class a part puts beside the one handed to it as this prop, the parts it hands that on to among them: a set for
 * each element it can land on, as a row at rest and the same row opened are two.
 */
function besideHanded(part: string, prop: string, file: string, seen: ReadonlySet<string> = new Set()): Worn[][] {
  const found: Worn[][] = [];
  const source = sources.get(file);
  if (source === undefined || seen.has(`${file} ${part} ${prop}`)) return found;
  const met = new Set([...seen, `${file} ${part} ${prop}`]);
  const drawn = source.named.get(part);
  if (drawn === undefined) {
    const elsewhere = source.from.get(part);
    return elsewhere === undefined ? found : besideHanded(part, prop, elsewhere, met);
  }
  const handOn = (element: string, as: string, own: readonly Worn[]): void => {
    const further = /^[A-Z]/.test(element) ? besideHanded(element, as, file, met) : [];
    found.push(...(further.length === 0 ? [[]] : further).map((beside) => [...own, ...beside]));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxSpreadAttribute(node) && spreads(drawn, node, prop)) handOn(elementOf(node), prop, []);
    for (const { name, value } of givenBy(node))
      if (holds(value, prop)) {
        const own = classesIn(value, file).filter((worn) => !forNone(worn, prop));
        handOn(elementOf(node as ts.JsxAttribute | ts.JsxSpreadAttribute), name, own);
      }
    ts.forEachChild(node, visit);
  };
  visit(drawn);
  return found;
}

const besideOf = once((part = "", prop = "", file = "") => besideHanded(part, prop, file));

/** Each element of the library's own parts with every class that can be on it, where two sheets' meet. */
function meetings(): { at: string; worn: Worn[] }[] {
  const met: { at: string; worn: Worn[] }[] = [];
  for (const [file, { tree }] of sources) {
    const visit = (node: ts.Node): void => {
      if (ts.isJsxAttribute(node) && node.initializer !== undefined && /className$/i.test(node.name.getText())) {
        const own = classesIn(node.initializer, file);
        const element = elementOf(node);
        const handed = /^[A-Z]/.test(element) && own.length > 0 ? besideOf(element, node.name.getText(), file) : [];
        const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        for (const beside of handed.length === 0 ? [[]] : handed) {
          const worn = [...own, ...beside].filter(({ sheet }) => sheet.startsWith(`${UI}/`) && inLayer(sheet));
          if (new Set(worn.map(({ sheet }) => sheet)).size > 1) met.push({ at: `${file}:${String(line)}`, worn });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return met;
}

/** What the order settles between two classes, each by its sheet and its name. */
const clashesOf = once((sheet = "", name = "", otherSheet = "", other = "") =>
  settledByOrder(readSheet(sheet).get(name) ?? [], readSheet(otherSheet).get(other) ?? []),
);

/** Whether two classes are never on at once: each waits for a value of its own of one prop. */
const apart = (one: Worn, other: Worn): boolean =>
  one.when.some(([prop, value]) => other.when.some(([asked, wanted]) => asked === prop && wanted !== value));

/** What a box is given only by a caller that asks for it: an icon at its start, a lock or a cross at its end. */
const ENDS = [".iconFirst > .box", ".iconLast > .box", ".clearLast > .box"];
/**
 * Two that no element is at once: the search with a menu and a picker's box ask for no icon, lock, cross or ink, a
 * count's typed figure for none of those, no width and no unit, and a photograph's label is never busy.
 */
const NEVER_BOTH: readonly (readonly [string, string])[] = [
  ["photo-pick.module.css", '.button[aria-busy="true"]'],
  ...["search-input.module.css", "search-menu.module.css", "picker-box.module.css", "stepper.module.css"].flatMap(
    (sheet) => ENDS.map((end) => [sheet, end] as const),
  ),
  ["picker-box.module.css", ".choiceCard.onInk:hover"],
  ["picker-box.module.css", '.onInk:hover:not(:disabled, [aria-invalid="true"])'],
  ["stepper.module.css", ".onInk"],
  ["stepper.module.css", ".widthChoice"],
  ["stepper.module.css", ".holder.holdsUnit"],
  ["stepper.module.css", ".holder.locked"],
];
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
            clashesOf(one.sheet, one.name, other.sheet, other.name)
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
    [".a { padding: 0 !important }", ".b { padding: 8px }", 0],
    [".a { margin-inline: 0 }", ".b { margin-left: 8px }", 1],
    [".a { margin-inline: 0 }", ".b { margin-top: 8px }", 0],
    [".a { border-top: 0 }", ".b { border-color: red }", 1],
    [".a { border-color: red }", ".b { border-top-color: blue }", 1],
    [".a { border-radius: 0 }", ".b { border-top-left-radius: 4px }", 1],
    [".a { flex-flow: row }", ".b { flex-direction: column }", 1],
    [".a { flex: 1 }", ".b { flex-direction: column }", 0],
    [".a { place-items: center }", ".b { align-items: start }", 1],
    [".a { text-decoration: none }", ".b { text-decoration-color: red }", 1],
    [".a { inset: 0 }", ".b { left: 4px }", 1],
  ])("reads %s with %s as %i left to the order", (one, other, count) => {
    const rules = (css: string) => saidBy([[css.split("{")[0]?.trim() ?? "", /\{(.*)\}/.exec(css)?.[1] ?? ""]]);
    expect(settledByOrder(rules(one).get("a") ?? [], rules(other).get("b") ?? [])).toHaveLength(count);
  });
});
