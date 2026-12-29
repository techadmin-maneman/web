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

/** What waits for the page to be read again, and gives it nothing of what the API answered. */
const READS_AGAIN = /await (?:props\.)?(?:reread|refresh|on[A-Z]\w*)\(\)/;

/** Each row that saves so, by itself or by a function beside it, and does not say so. */
function silentRows(source: string): string[] {
  const nodes = nodesIn(ts.createSourceFile("example.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  const waiting = nodes
    .filter(ts.isVariableDeclaration)
    .filter((each) => READS_AGAIN.test(each.initializer?.getText() ?? ""))
    .map((each) => each.name.getText())
    .filter((name) => /^\w+$/.test(name));
  const waits = (save: string) =>
    READS_AGAIN.test(save) || waiting.some((name) => new RegExp(`\\b${name}\\(|\\{${name}\\}`).test(save));
  return nodes
    .filter((node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
    .filter((element) => /^(?:EditableRow|ValueRow|MobileRow|StartedRow|TrainingRow)$/.test(element.tagName.getText()))
    .map((element) => element.attributes.properties.filter(ts.isJsxAttribute))
    .filter((given) => given.some((each) => each.name.getText() === "save" && waits(each.getText())))
    .filter((given) => !given.some((each) => each.name.getText() === "rereads"))
    .map((given) => given.find((each) => each.name.getText() === "label")?.getText() ?? "");
}

// What holds from a day goes by the API's answer, and three rows of a technician's record say so in their own files.
const SAYS_ELSEWHERE = [...["prices/AddOnVisits.tsx", "prices/PriceRow.tsx", "technicians/TechnicianForms.tsx"]].map(
  (file) => `apps/ops/src/${file}`,
);

it("has each row whose value comes only by the read after its save say so", () => {
  const silent = FILES.filter((file) => silentRows(readFileSync(file, "utf8")).length > 0);
  expect(silent).toEqual(SAYS_ELSEWHERE);
  expect(silentRows(readFileSync("apps/ops/src/technicians/TechnicianForms.tsx", "utf8"))).toEqual(["", "", ""]);
  const row = (given: string) => `const a = <ValueRow label={x} ${given} />;`;
  const reads = "async () => { await props.refresh(); return null; }";
  expect(silentRows(row(`save={${reads}}`))).toHaveLength(1);
  expect(silentRows(`const send = ${reads}; ${row("save={(typed) => send(typed)}")}`)).toHaveLength(1);
  expect(silentRows(row(`rereads save={${reads}}`))).toEqual([]);
  expect(silentRows(row("save={async () => { await props.onRead(answer.body); return null; }}"))).toEqual([]);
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
