// A state has one colour wherever the console shows it (docs/design-standard.md, rule 19), read from one map
// (apps/ops/src/lib/state-tones.ts). No screen writes a state's colour by hand: not on a badge, a tile or a phone's row,
// not in the words and tone it hands to one, nor in a map or a function of its own. A message is not a state, so what
// draws one keeps its own tones. Flows are drawn anew by their own change. Which colour each state has:
// test/dom/ops-state-tones.test.ts.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const MAP = "apps/ops/src/lib/state-tones.ts";
/** Whose colours are not a state's from the map, and why. */
const APART = new Set([
  // Loaded before any screen, which the map is not: a count of what is overdue, red as the menu's own.
  "apps/ops/src/frame/More.tsx",
  // The timeline's marks: whose side did a thing, or that it is done with.
  "apps/ops/src/clients/timeline-words.ts",
]);
const FILES = execFileSync("git", ["ls-files", "--", "apps/ops/src/*.ts", "apps/ops/src/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && file !== MAP && !APART.has(file))
  .filter((file) => !file.startsWith("apps/ops/src/flows/") && !file.endsWith("/api-schema.ts"));

const COLOURS = new Set(["done", "attention", "warning", "error"]);
const TONES = /\b(BadgeTone|StatTone|EndTone)\b/;
/** What says a message, by the part that draws it or the call that says it. */
const MESSAGES = new Set(["InlineMessage", "Notice", "Banner", "Told", "Says", "Said"]);
const SAYS = /(^|\.)(say|setNotice|setCame)$/;

/** Every node beneath one, and it. */
function nodesIn(node: ts.Node): ts.Node[] {
  const beneath: ts.Node[] = [];
  node.forEachChild((child) => {
    beneath.push(...nodesIn(child));
  });
  return [node, ...beneath];
}

/** What a file gives a name to, by that name: a value, each one it is set to, or a function. */
type Named = ReadonlyMap<string, readonly ts.Node[]>;

/** The names a declaration or an assignment gives a value to: its own, or each in the row it takes apart. */
function givenTo(name: ts.Node, value: ts.Node): [string, ts.Node][] {
  if (ts.isIdentifier(name)) return [[name.text, value]];
  if (!ts.isArrayBindingPattern(name)) return [];
  return name.elements.flatMap((each, at) =>
    ts.isBindingElement(each) ? rowsOf(value).flatMap((row) => givenTo(each.name, row.elements[at] ?? value)) : [],
  );
}

/** The rows a value may be, on either side of a choice. */
function rowsOf(value: ts.Node): ts.ArrayLiteralExpression[] {
  if (ts.isArrayLiteralExpression(value)) return [value];
  if (ts.isConditionalExpression(value)) return [...rowsOf(value.whenTrue), ...rowsOf(value.whenFalse)];
  return isWrapped(value) ? rowsOf(value.expression ?? value) : [];
}

function namedIn(nodes: readonly ts.Node[]): Named {
  const given = nodes.flatMap((node): [string, ts.Node][] => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) return [[node.name.text, node]];
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined) return givenTo(node.name, node.initializer);
    const isSet = ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    return isSet ? givenTo(node.left, node.right) : [];
  });
  return new Map([...Map.groupBy(given, ([name]) => name)].map(([name, all]) => [name, all.map(([, value]) => value)]));
}

const isWrapped = (node: ts.Node) =>
  ts.isJsxExpression(node) ||
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node);
const isReadOf = (node: ts.Node) =>
  ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isCallExpression(node);

/**
 * Whether a value is a colour written out: itself, on either side of a choice (what a choice asks is not), or in what the
 * file names and the value reads, a map or a function too.
 */
function isWritten(value: ts.Node | undefined, named: Named): boolean {
  if (value === undefined) return false;
  if (ts.isStringLiteralLike(value)) return COLOURS.has(value.text);
  if (ts.isConditionalExpression(value)) return isWritten(value.whenTrue, named) || isWritten(value.whenFalse, named);
  if (ts.isBinaryExpression(value))
    return (
      value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
      (isWritten(value.left, named) || isWritten(value.right, named))
    );
  if (ts.isArrayLiteralExpression(value)) return value.elements.some((each) => isWritten(each, named));
  if (ts.isNewExpression(value)) return (value.arguments ?? []).some((each) => isWritten(each, named));
  if (ts.isPropertyAccessExpression(value)) {
    const fields = fieldsOf(value, named);
    if (fields !== null) return fields.some((each) => isWritten(each, named));
  }
  if (isWrapped(value) || isReadOf(value)) return isWritten(value.expression, named);
  if (ts.isObjectLiteralExpression(value) || ts.isFunctionLike(value)) return heldIn(value, named).length > 0;
  if (!ts.isIdentifier(value)) return false;
  // Each name is followed once, as one may be made of itself.
  const others = new Map([...named].filter(([name]) => name !== value.text));
  return (named.get(value.text) ?? []).some((each) => isWritten(each, others));
}

/** What a read by name finds in the maps this file writes: that field alone. Null where it is not one of those. */
function fieldsOf(read: ts.PropertyAccessExpression, named: Named): readonly ts.Node[] | null {
  if (!ts.isIdentifier(read.expression)) return null;
  const maps = (named.get(read.expression.text) ?? []).map((each) =>
    isWrapped(each) ? (each.expression ?? each) : each,
  );
  const found = maps.flatMap((map) =>
    ts.isObjectLiteralExpression(map)
      ? map.properties.filter((each) => ts.isPropertyAssignment(each) && each.name.getText() === read.name.text)
      : [],
  );
  return found.length === 0 ? null : found.map((each) => (ts.isPropertyAssignment(each) ? each.initializer : each));
}

const isToneName = (name: ts.Node): boolean => /^(tone|endTone)$/.test(name.getText());

/** Whether an object is handed to a message: to the call that says one, or as words of its own, `text` and not a state's. */
function isMessage(object: ts.Node): boolean {
  if (ts.isObjectLiteralExpression(object) && object.properties.some((each) => each.name?.getText() === "text"))
    return true;
  return ts.isCallExpression(object.parent) && SAYS.test(object.parent.expression.getText());
}

/** The type a declaration is given, or `satisfies`, in words. */
function typeOf(node: ts.Node): string {
  if (ts.isVariableDeclaration(node) || ts.isFunctionLike(node)) return node.type?.getText() ?? "";
  return ts.isSatisfiesExpression(node) ? node.type.getText() : "";
}

/** The colours a function gives back or a map holds. */
function heldIn(node: ts.Node, named: Named): ts.Node[] {
  return nodesIn(node).filter(
    (each) =>
      (ts.isPropertyAssignment(each) && isWritten(each.initializer, named)) ||
      (ts.isReturnStatement(each) && isWritten(each.expression, named)) ||
      (ts.isArrowFunction(each) && !ts.isBlock(each.body) && isWritten(each.body, named)),
  );
}

/** Where a source writes a state's colour by hand. */
function byHand(source: string): string[] {
  const file = ts.createSourceFile("example.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const nodes = nodesIn(file);
  const named = namedIn(nodes);
  const found = nodes.flatMap((node): ts.Node[] => {
    if (ts.isJsxAttribute(node) && isToneName(node.name) && isWritten(node.initializer, named))
      return MESSAGES.has(node.parent.parent.tagName.getText()) ? [] : [node];
    if (ts.isPropertyAssignment(node) && isToneName(node.name) && isWritten(node.initializer, named))
      return isMessage(node.parent) ? [] : [node];
    if (ts.isShorthandPropertyAssignment(node) && isToneName(node.name) && isWritten(node.name, named))
      return isMessage(node.parent) ? [] : [node];
    return TONES.test(typeOf(node)) ? heldIn(node, named) : [];
  });
  return [...new Set(found)].map(
    (node) => `${String(file.getLineAndCharacterOfPosition(node.getStart()).line + 1)}: ${node.getText()}`,
  );
}

describe("a state's colour", () => {
  it("is read from the one map on every screen", () => {
    expect(FILES.length).toBeGreaterThan(300);
    expect(FILES.flatMap((file) => byHand(readFileSync(file, "utf8")).map((line) => `${file}:${line}`))).toEqual([]);
  });

  it.each([
    ["on a badge", `const a = <Badge tone="error">{late}</Badge>;`],
    ["on a tile, where it is chosen", `const a = <StatTile value={n} tone={n > 0 ? "attention" : "plain"} />;`],
    ["at a phone's row's end", `const a = <ListRow title={name} endTone="error" />;`],
    ["with a head's words", `const badges = [{ words: copy.active, tone: "done" as const }];`],
    ["in a map", `const LOOK: Readonly<Record<State, BadgeTone>> = { open: "attention" };`],
    ["in a map that satisfies one", `const LOOK = { open: "attention" } as const satisfies Record<State, StatTone>;`],
    ["in a function", `function toneOf(state: State): EndTone { if (state.late) return "error"; return "plain"; }`],
    ["in a map with no type", `const T = { live: "done" } as const; const a = <Badge tone={T[state]}>{words}</Badge>;`],
    [
      "in a name of its own",
      `const w = late ? "error" : "warning"; const a = <StatTile tone={n === 0 ? "plain" : w} />;`,
    ],
    ["under the tone's own name", `const tone = late ? "error" : "attention"; const badges = [{ words, tone }];`],
    [
      "in a function with no type",
      `const of = (late: boolean) => (late ? "error" : "neutral"); const a = <Badge tone={of(x)} />;`,
    ],
    [
      "in a map a typed function reads",
      `const M = { told: "error" } as const; function of(c: C): BadgeTone { return M[c]; }`,
    ],
    [
      "in a row taken apart",
      `const [words, tone] = late ? [copy.late, "error"] : [copy.due, T.due.open]; const a = <Badge tone={tone} />;`,
    ],
    ["in a name set later", `let w = T.due.open; if (late) w = "error"; const a = <Badge tone={w}>{words}</Badge>;`],
    ["in a new map", `const M = new Map([["told", "error"]]); const a = <Badge tone={M.get(state)}>{words}</Badge>;`],
    ["between backticks", "const a = <Badge tone={`error`}>{late}</Badge>;"],
    [
      "in the field it reads",
      `const LOOK = { words: copy.late, look: "error" }; const a = <Badge tone={LOOK.look} />;`,
    ],
    ["in a function on one line", `const toneOf = (late: boolean): BadgeTone => (late ? "error" : "neutral");`],
  ])("is found written by hand %s", (_where, source) => {
    expect(byHand(source)).toHaveLength(1);
  });

  it.each([
    ["a state read from the map", `const a = <Badge tone={STATE_TONES.order[order.state]}>{words}</Badge>;`],
    [
      "a map of those",
      `const { on } = STATE_TONES.offer; const T = { live: on }; const a = <Badge tone={T[state]} />;`,
    ],
    ["a question about one", `const a = <Badge tone={rule === "error" ? T.due.overdue : T.due.open}>{words}</Badge>;`],
    ["the words beside one, in a row", `const [words, tone] = ["done", T.due.open]; const a = <Badge tone={tone} />;`],
    [
      "a field beside one",
      `const KIND = { icon: "warning", look: T.due.open }; const a = <Badge tone={KIND.look}>{words}</Badge>;`,
    ],
    ["a message", `const a = <InlineMessage tone="error">{why}</InlineMessage>;`],
    ["what is said at the foot", `say({ words, tone: "done" });`],
  ])("lets %s through", (_what, source) => {
    expect(byHand(source)).toEqual([]);
  });
});
