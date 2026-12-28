// A value changes in the one step (packages/ui/EditableRow.tsx): no screen of the console opens a dialog in the centre, and
// choosing from a list only fills the box, for Save to send.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";

const FILES = execFileSync("git", ["ls-files", "--", "apps/ops/src/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && !file.startsWith("apps/ops/src/flows/"));

const CENTRED = 'from "@maneman/ui/Dialog"';
/** A call that sends, as the console's screens name theirs. */
const SENDS = /Api\.\w+\(|\b(?:save|send|keep|put|run|once)\w*\(/;

/** Every node beneath one, and it. */
function nodesIn(node: ts.Node): ts.Node[] {
  const beneath: ts.Node[] = [];
  node.forEachChild((child) => {
    beneath.push(...nodesIn(child));
  });
  return [node, ...beneath];
}

/** What each list does as a choice is made in it, where that sends. */
const sentOnThePick = (source: string): string[] =>
  nodesIn(ts.createSourceFile("example.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX))
    .filter((node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
    .filter((element) => element.tagName.getText() === "Select")
    .flatMap((element) => element.attributes.properties)
    .filter(ts.isJsxAttribute)
    .filter((attribute) => attribute.name.getText() === "onChange")
    .map((attribute) => attribute.getText())
    .filter((words) => SENDS.test(words));

it("opens no dialog in the centre", () => {
  expect(FILES.filter((file) => readFileSync(file, "utf8").includes(CENTRED))).toEqual([]);
});

it("sends nothing as a choice is made in a list", () => {
  expect(FILES.flatMap((file) => sentOnThePick(readFileSync(file, "utf8")).map((words) => `${file} ${words}`))).toEqual(
    [],
  );
});

it("finds a list that sends on the pick", () => {
  const list = (does: string) => `const a = <Select value={a} onChange={(event) => { ${does} }}><option /></Select>;`;
  expect(sentOnThePick(list("void clientsApi.setLostReason(event.target.value);"))).toHaveLength(1);
  expect(sentOnThePick(list("void save(event.target.value);"))).toHaveLength(1);
  expect(sentOnThePick(list("setChosen(event.target.value);"))).toEqual([]);
});
