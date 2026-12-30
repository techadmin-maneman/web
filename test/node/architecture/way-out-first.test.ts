// A Cancel or a Back stands where the library puts it first: in a bar's `cancel` (packages/ui/ActionBar.tsx) or in a
// drawer's `foot`. Any other place is named below, with what it is. Read from the source alone: no screen is opened.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const WAYS_OUT = ["CancelButton", "BackButton"];
const PLACES = ["cancel", "foot"];

/** The files with one way out that stands elsewhere, and what it stands in. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  "apps/ops/src/care/CareTeam.tsx": "a member's row, inside their record: ticket 28",
  "apps/ops/src/clients/MergeClients.tsx": "the drawer's foot, which EditClient.tsx hands it",
  "apps/ops/src/clients/StaffNotes.tsx": "a note written in the page: ticket 22",
  "apps/ops/src/cohorts/CohortSend.tsx": "a check not read yet, in the page: ticket 27",
  "apps/ops/src/deletion-requests/DeletionDecision.tsx": "a decision's row: ticket 24",
  "apps/ops/src/dispatch/SendBack.tsx": "a visit's line of the story: ticket 28",
  "apps/ops/src/items/Retirement.tsx": "an item's row, inside its record: ticket 26",
  "apps/ops/src/lib/AskFirst.tsx": "the foot of a recall's second step, which Recall.tsx hands its drawer",
  "apps/ops/src/number-changes/NumberChangesScreen.tsx": "a decision's row: ticket 24",
  "apps/ops/src/referrals/ReferralsScreen.tsx": "a decision's row: ticket 24",
  "apps/ops/src/technicians/TechnicianSwitch.tsx": "a technician's row: ticket 29",
  "packages/ui/ChosenActions.tsx": "a question in a pop-up",
};

type Named = ts.VariableDeclaration | ts.FunctionDeclaration;
const isNamed = (node: ts.Node): node is Named => ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node);

function nodesIn(root: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    found.push(node);
    node.forEachChild(visit);
  };
  visit(root);
  return found;
}

/** Where a name is known: the block, or the file, that declares it. */
function scopeOf(node: ts.Node): ts.Node {
  let at = node.parent;
  while (!ts.isBlock(at) && !ts.isSourceFile(at)) at = at.parent;
  return at;
}

const isGiven = (node: ts.Node) =>
  (ts.isJsxAttribute(node) || ts.isShorthandPropertyAssignment(node)) && PLACES.includes(node.name.getText());

/** Whether an identifier is a use of what is declared by its name, and no property's or attribute's name. */
const isUse = (at: ts.Node, { parent } = at) =>
  !isNamed(parent) &&
  !(ts.isPropertyAccessExpression(parent) && parent.name === at) &&
  !(ts.isJsxAttribute(parent) && parent.name === at) &&
  !ts.isJsxClosingElement(parent);

const isWithin = (node: ts.Node, outer: ts.Node) => node.pos >= outer.pos && node.end <= outer.end;

/** The lines of a file where a way out is drawn in neither place, by its own name or by that of what holds it. */
function astray(source: string): number[] {
  const file = ts.createSourceFile("a.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const nodes = nodesIn(file);
  const isPlaced = (from: ts.Node): boolean => {
    for (let at = from; !ts.isSourceFile(at); at = at.parent) {
      if (isGiven(at)) return true;
      if (ts.isJsxAttribute(at)) return false;
      const name = isNamed(at) ? at.name?.getText() : undefined;
      if (name === undefined) continue;
      const uses = nodesIn(scopeOf(at)).filter(
        (each) => ts.isIdentifier(each) && each.text === name && isUse(each) && !isWithin(each, at),
      );
      return uses.length > 0 && uses.every(isPlaced);
    }
    return false;
  };
  return nodes
    .filter((node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
    .filter((node) => WAYS_OUT.includes(node.tagName.getText()) && !isPlaced(node))
    .map((node) => file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
}

const FOUND = execFileSync("git", ["ls-files", "--", "apps/*.tsx", "packages/ui/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && !file.startsWith("packages/ui/shown/"))
  .map((file) => ({ file, lines: astray(readFileSync(file, "utf8")) }))
  .filter(({ lines }) => lines.length > 0);

describe("a way out", () => {
  it("stands first in a bar or in a drawer's foot, or its place is named here", () => {
    const unnamed = FOUND.filter(({ file, lines }) => !(file in ELSEWHERE) || lines.length > 1);
    expect(unnamed.map(({ file, lines }) => `${file}:${lines.join(",")}`)).toEqual([]);
  });

  it("is named here for no file that has none astray", () => {
    const files = FOUND.map(({ file }) => file);
    expect(Object.keys(ELSEWHERE).filter((file) => !files.includes(file))).toEqual([]);
  });

  it.each([
    ["cancel={<CancelButton />}", []],
    ["second={<CancelButton />}", [2]],
    ["cancel={out}", []],
    ["second={out}", [1]],
  ])("is looked for in a bar with %s", (given, lines) => {
    const bar = `<ActionBar ${given}><Button /></ActionBar>`;
    const source = given.includes("out") ? `const out = <CancelButton />;\nconst a = ${bar};` : `\nconst a = ${bar};`;
    expect(astray(source)).toEqual(lines);
  });

  it("is not a bar's main button", () => {
    expect(astray("const a = <ActionBar><BackButton /></ActionBar>;")).toEqual([1]);
  });
});
