// Solid red is the last press of what cannot be undone, and nothing before it: what opens the question is a second
// button in red words, so red never stands on a screen where nothing is yet at stake. Declining can be asked for again,
// so its last press looks as its first did, a second button in words (docs/decisions/0460-the-main-act-in-words.md).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const FILES = execFileSync("git", ["ls-files", "--", "packages/ui/*.tsx", "apps/*.tsx", "site/src/*.tsx"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "" && !file.includes("/shown/"));

interface Drawn {
  readonly file: string;
  /** Its words, as the source names them: "copy.reason.confirm". */
  readonly words: string;
  readonly given: ReadonlyMap<string, string>;
}

/** The library's buttons, and links drawn as one, that take a look. */
const BUTTONS_THAT_LOOK = new Set(["ActionWithMissing", "Button", "ButtonLink", "DrawerButton", "OpsButtonLink"]);

/** Every button in a file, its words, and what it is given. */
function buttonsIn(file: string, source: string): Drawn[] {
  const found: Drawn[] = [];
  const visit = (node: ts.Node) => {
    const tag = ts.isJsxElement(node) ? node.openingElement : node;
    const isDrawn = ts.isJsxOpeningElement(tag) || ts.isJsxSelfClosingElement(tag);
    if (isDrawn && !ts.isJsxOpeningElement(node) && BUTTONS_THAT_LOOK.has(tag.tagName.getText())) {
      const given = tag.attributes.properties
        .filter(ts.isJsxAttribute)
        .map((each) => [each.name.getText(), each.initializer?.getText() ?? "true"] as const);
      const words = ts.isJsxElement(node) ? node.children.map((child) => child.getText().trim()).join("") : "";
      found.push({ file, words: words.replace(/^\{|\}$/g, ""), given: new Map(given) });
    }
    node.forEachChild(visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found;
}

const BUTTONS = FILES.flatMap((file) => buttonsIn(file, readFileSync(file, "utf8")));

const isRed = ({ given }: Drawn) => given.get("variant")?.includes('"destructive"') === true;

/** Red before the last press: a button that is never busy sends nothing, so another press comes after it. */
const redTooSoon = (buttons: readonly Drawn[]) => buttons.filter((each) => isRed(each) && !each.given.has("busy"));

/** The last press of each decline, by file and words. */
const DECLINES = [
  ["apps/ops/src/kit-templates/DeclineRequest.tsx", "copy.confirm"],
  ["apps/ops/src/deletion-requests/DeletionDecision.tsx", "copy.reason.confirm"],
  ["apps/ops/src/number-changes/NumberChangesScreen.tsx", "copy.reason.confirm"],
  ["apps/ops/src/supply-plan/LineDrawer.tsx", "copy.confirmReject"],
] as const;

describe("the last press", () => {
  it("is the only one in solid red", () => {
    expect(BUTTONS.filter(isRed).length).toBeGreaterThan(0);
    expect(redTooSoon(BUTTONS).map(({ file, words }) => `${file}: ${words}`)).toEqual([]);
  });

  it.each([
    ["on a button", `<Button variant="destructive" onClick={() => ask()}>{copy.open}</Button>`],
    ["on one of two looks", `<Button variant={due ? "destructive" : "secondary"} onClick={ask}>{copy.open}</Button>`],
    ["on what opens a drawer", `<DrawerButton variant="destructive" label={copy.open} drawer={drawer} />`],
    ["on a link", `<ButtonLink variant="destructive" to="/erase">{copy.open}</ButtonLink>`],
  ])("would be found in red a press too soon, %s", (_where, opens) => {
    expect(redTooSoon(buttonsIn("example.tsx", opens))).toHaveLength(1);
  });

  it("is let be in red", () => {
    const sends = `<Button variant="destructive" busy={busy} onClick={erase}>{copy.erase}</Button>`;
    expect(redTooSoon(buttonsIn("example.tsx", sends))).toEqual([]);
  });

  // A referral's reward refused is refused for good: both clients are told, and nothing takes it back.
  it("of refusing a held referral is in solid red", () => {
    const file = "apps/ops/src/referrals/ReferralsScreen.tsx";
    const looks = BUTTONS.filter((each) => each.file === file && each.words === "copy.reason.confirm");
    expect(looks.map(({ given }) => given.get("variant"))).toEqual(['"destructive"']);
  });

  it.each(DECLINES)("of a decline in %s is a second button in words", (file, words) => {
    const looks = BUTTONS.filter((each) => each.file === file && each.words === words).map(({ given }) => [
      given.get("variant"),
      given.get("tone"),
      given.get("words"),
    ]);
    expect(looks).toEqual([['"secondary"', undefined, "true"]]);
  });
});
