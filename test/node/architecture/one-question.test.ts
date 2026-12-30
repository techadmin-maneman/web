// A question is asked one way, by ConfirmSheet (packages/ui), which answers no press begun before it could be read
// (packages/ui/useRead.ts; its times are in test/dom/ui-question-early.test.ts). Every Sheet keeps the same rule
// as it opens and as its title changes; one of a screen's own whose step asks before money or a visit goes tells its
// Sheet what it `says` too, as more than its title changes.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const FILES = execFileSync("git", ["ls-files", "--", "packages/ui/*.tsx", "apps/*.tsx", "site/src/*.tsx"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "" && !file.includes("/shown/"));
const read = (file: string) => readFileSync(file, "utf8");

const PANELS = new Set(["Sheet", "Drawer", "Dialog"]);

/** Whether a panel is given a way out that is an answer, "No", rather than a close: only a question has one. */
function answersNo(file: string): boolean {
  const seen = (node: ts.Node): boolean => {
    const isTag = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);
    const given = isTag && PANELS.has(node.tagName.getText()) ? node.attributes.properties : [];
    return (
      given.some((each) => ts.isJsxAttribute(each) && each.name.getText() === "onCancel") ||
      ts.forEachChild(node, (child) => seen(child) || undefined) === true
    );
  };
  return seen(ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
}

/** Sheets that ask in a step of their own, and must say so. */
const ASK_IN_A_STEP = ["apps/app/src/booking/BookingSheet.tsx", "apps/app/src/booking/ChangeSheet.tsx"];

describe("a question", () => {
  it("is asked by the library's own part alone", () => {
    const asking = FILES.filter((file) => answersNo(file) || read(file).includes("alertdialog"));
    expect(asking).toEqual(["packages/ui/ConfirmSheet.tsx"]);
  });

  it("is drawn only where a press too soon is refused: a sheet that says it, and the console's drawer", () => {
    expect(read("packages/ui/ConfirmSheet.tsx")).toMatch(/<Sheet\b[^>]*\bsays=\{title\}/);
    const places = read("packages/ui/QuestionDrawer.tsx").match(/^function In\w+Drawer\(/gm) ?? [];
    expect(read("packages/ui/QuestionDrawer.tsx").match(/^ {2}useReadWithin\(safe, asked\.title\);$/gm)).toHaveLength(
      places.length,
    );
    const placed = FILES.filter((file) => /<QuestionPlace(?:\.Provider)? value=/.test(read(file)));
    expect(placed).toEqual(["apps/ops/src/App.tsx"]);
  });

  it("is held to the same in every sheet, with nothing for a screen to remember, and in the console's own", () => {
    const sheet = read("packages/ui/Sheet.tsx");
    expect(sheet).toContain("useRead(dialog, crossOnly, [says, title ?? labelledBy, crossOnly].join())");
    expect(sheet).toContain("{...{ ...listens, ...read }}");
    expect(read("apps/ops/src/lib/AskFirst.tsx")).toMatch(/^ {2}useReadWithin\(acts, props\.act\);$/m);
  });

  it.each(ASK_IN_A_STEP)("in a step of %s is told to its sheet", (file) => {
    expect(read(file)).toMatch(/<Sheet\b[^<]*\bsays=\{/);
  });
});
