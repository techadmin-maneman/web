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

/** Whether a value is a colour written out, itself or on either side of a choice: what a choice asks is not. */
function isWritten(value: ts.Node | undefined): boolean {
  if (value === undefined) return false;
  if (ts.isStringLiteral(value)) return COLOURS.has(value.text);
  if (ts.isConditionalExpression(value)) return isWritten(value.whenTrue) || isWritten(value.whenFalse);
  if (ts.isBinaryExpression(value))
    return value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken && isWritten(value.right);
  if (ts.isJsxExpression(value) || ts.isParenthesizedExpression(value) || ts.isAsExpression(value))
    return isWritten(value.expression);
  return false;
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
const heldIn = (node: ts.Node): ts.Node[] =>
  nodesIn(node).filter(
    (each) =>
      (ts.isPropertyAssignment(each) && isWritten(each.initializer)) ||
      (ts.isReturnStatement(each) && isWritten(each.expression)) ||
      (ts.isArrowFunction(each) && isWritten(each.body)),
  );

/** Where a source writes a state's colour by hand. */
function byHand(source: string): string[] {
  const file = ts.createSourceFile("example.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = nodesIn(file).flatMap((node): ts.Node[] => {
    if (ts.isJsxAttribute(node) && isToneName(node.name) && isWritten(node.initializer))
      return MESSAGES.has(node.parent.parent.tagName.getText()) ? [] : [node];
    if (ts.isPropertyAssignment(node) && isToneName(node.name) && isWritten(node.initializer))
      return isMessage(node.parent) ? [] : [node];
    return TONES.test(typeOf(node)) ? heldIn(node) : [];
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
    ["in a function on one line", `const toneOf = (late: boolean): BadgeTone => (late ? "error" : "neutral");`],
  ])("is found written by hand %s", (_where, source) => {
    expect(byHand(source)).toHaveLength(1);
  });

  it.each([
    ["a state read from the map", `const a = <Badge tone={STATE_TONES.order[order.state]}>{words}</Badge>;`],
    ["a question about one", `const a = <Badge tone={rule === "error" ? T.due.overdue : T.due.open}>{words}</Badge>;`],
    ["a message", `const a = <InlineMessage tone="error">{why}</InlineMessage>;`],
    ["what is said at the foot", `say({ words, tone: "done" });`],
  ])("lets %s through", (_what, source) => {
    expect(byHand(source)).toEqual([]);
  });
});
