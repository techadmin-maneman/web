// Cancel, or Back, and the act beside it are one height: each takes its size from the call that draws it (packages/ui/Button.tsx), so
// a foot that sizes one and not the other stands uneven.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const FILES = execFileSync("git", ["ls-files", "--", "packages/ui/*.tsx", "apps/*.tsx", "site/src/*.tsx"], {
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

/** The size a button is given, the usual one where it is given none. */
const sizeOf = (tag: Tag, source: ts.SourceFile): string => {
  const given = tag.attributes.properties.find(
    (each) => ts.isJsxAttribute(each) && each.name.getText(source) === "size",
  );
  return given === undefined ? '"control"' : ((given as ts.JsxAttribute).initializer?.getText(source) ?? "");
};

/** The buttons drawn side by side in an element, those drawn only sometimes among them, and not those deeper in it. */
function beside(node: ts.Node): Tag[] {
  if (ts.isJsxSelfClosingElement(node)) return [node];
  if (ts.isJsxElement(node)) return [node.openingElement];
  const found: Tag[] = [];
  ts.forEachChild(node, (each) => {
    found.push(...beside(each));
  });
  return found;
}

/** Each Cancel or Back beside a button of another size, by the two sizes. */
function uneven(path: string, text: string): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wrong: string[] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const tags = node.children.flatMap(beside);
      const named = (...names: string[]) => tags.filter((tag) => names.includes(tag.tagName.getText(source)));
      for (const out of named("CancelButton", "BackButton"))
        for (const act of named("Button"))
          if (sizeOf(out, source) !== sizeOf(act, source))
            wrong.push(`${path}: ${out.tagName.getText(source)} ${sizeOf(out, source)} beside ${sizeOf(act, source)}`);
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return wrong;
}

describe("Cancel and Back", () => {
  it("are as tall as the act beside them, wherever they stand together", () => {
    expect(FILES.flatMap((path) => uneven(path, readFileSync(path, "utf8")))).toEqual([]);
  });

  it.each([
    ["with no size of its own", `<><Button size="small">Publish</Button><CancelButton onClick={close} /></>`],
    [
      "where the act is drawn only sometimes",
      `<div>{isReady && (<Button size="small">Publish</Button>)}<CancelButton /></div>`,
    ],
    ["for Back", `<div><BackButton onClick={back} /><Button size="small">Next</Button></div>`],
    ["small beside a usual one", `<div><CancelButton size="small" /><Button>Save</Button></div>`],
  ])("would be caught %s", (_, drawn) => {
    expect(uneven("a.tsx", drawn)).toHaveLength(1);
  });

  it("may be small beside a small one", () => {
    expect(uneven("a.tsx", `<div><CancelButton size="small" /><Button size="small">Save</Button></div>`)).toEqual([]);
  });
});
