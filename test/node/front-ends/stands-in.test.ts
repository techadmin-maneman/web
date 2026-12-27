// What stands in for a thing stands where it will, as tall as it: a box's shape in a box's place (packages/ui/States.tsx),
// and an empty, loading or failed state no further in than the notes beside it, in what is set in from an edge already.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const listed = (...globs: string[]) =>
  execFileSync("git", ["ls-files", "--", ...globs], { encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "" && !file.includes("/shown/"));

/** Every loading shape drawn in a box's place that is not a box's. */
function wrongInABox(file: string, source: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node, inBox: boolean) => {
    const tag = ts.isJsxElement(node) ? node.openingElement : node;
    const isTag = ts.isJsxOpeningElement(tag) || ts.isJsxSelfClosingElement(tag);
    const name = isTag ? tag.tagName.getText() : "";
    if (inBox && isTag && !ts.isJsxOpeningElement(node) && name.endsWith("Loading")) {
      if (!tag.getText().includes('shape="box"')) found.push(`${file}: ${tag.getText()}`);
    }
    node.forEachChild((child) => {
      visit(child, inBox || name === "Field");
    });
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), false);
  return found;
}

/** Every rule that sets how far in its notes or its form stand, and not its states. */
function halfInset(file: string, css: string): string[] {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)/g);
  return [...rules].flatMap(([, selector = "", body = ""]) =>
    /--(?:note|form)-inset:/.test(body) && !body.includes("--state-inset:") ? [`${file}: ${selector.trim()}`] : [],
  );
}

describe("what stands in for a thing", () => {
  it("is a box's shape in a box's place", () => {
    expect(
      listed("apps/*.tsx", "site/src/*.tsx").flatMap((file) => wrongInABox(file, readFileSync(file, "utf8"))),
    ).toEqual([]);
  });

  it("would be found as rows there", () => {
    const rows = `<Field label="City">{() => <Suspense fallback={<PanelLoading />}><Find /></Suspense>}</Field>`;
    expect(wrongInABox("example.tsx", rows)).toHaveLength(1);
    expect(wrongInABox("example.tsx", rows.replace("<PanelLoading", '<PanelLoading shape="box"'))).toEqual([]);
  });

  it("stands as far in as the notes and the form beside it", () => {
    expect(
      listed("packages/ui/*.css", "apps/*.css").flatMap((file) => halfInset(file, readFileSync(file, "utf8"))),
    ).toEqual([]);
  });

  it("would be found standing in twice", () => {
    expect(halfInset("example.css", ".section { --note-inset: 0; margin: 0 20px; }")).toEqual([
      "example.css: .section",
    ]);
  });
});
