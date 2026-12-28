// A button within a form that adds changes what the form holds with nothing typed: the form is told, or it is left without
// a question (packages/ui/leave-first.tsx). What tells it, DrawerChanged, is read within the form: read by what draws the
// form it is the drawer's, and the form hears nothing.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";

const FILES = execFileSync("git", ["ls-files", "--", "apps/ops/src/*.tsx", "packages/ui/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && file !== "packages/ui/AddForm.tsx");

/** Every node beneath one, and it. */
function nodesIn(node: ts.Node): ts.Node[] {
  const beneath: ts.Node[] = [];
  node.forEachChild((child) => {
    beneath.push(...nodesIn(child));
  });
  return [node, ...beneath];
}

/** The components of a source that read DrawerChanged and draw the form themselves. */
const deaf = (source: string): string[] =>
  nodesIn(ts.createSourceFile("example.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX))
    .filter(ts.isFunctionDeclaration)
    .filter((each) => {
      const words = each.getText();
      return words.includes("useContext(DrawerChanged)") && /<AddForm\b/.test(words);
    })
    .map((each) => each.name?.text ?? "");

it("is told by a button within it, never by what draws it", () => {
  expect(FILES.flatMap((file) => deaf(readFileSync(file, "utf8")).map((name) => `${file} ${name}`))).toEqual([]);
});

it("finds one read too high", () => {
  const read = "const changed = useContext(DrawerChanged);";
  expect(deaf(`function Reply() { ${read} return <AddForm><Button onClick={changed} /></AddForm>; }`)).toEqual([
    "Reply",
  ]);
  expect(
    deaf(
      `function Holes() { ${read} return <Button onClick={changed} />; } function Reply() { return <AddForm><Holes /></AddForm>; }`,
    ),
  ).toEqual([]);
});
