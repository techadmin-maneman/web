// What asks first is one list (packages/ui/asks.ts), and the two apps' screens keep to it: each act on it has a question,
// each question names its act, and a call that does the act is made only by the file that asks, or one that it opens. Read from the source
// alone: no screen is opened. The console's questions do not name theirs yet.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { ASKS, type Act } from "../../../packages/ui/asks.ts";

const ASKING = ["ConfirmSheet", "DeleteAction", "CheckPanel"];

/** The calls of an app's client that do an act. */
const CALLS: Readonly<Partial<Record<Act, readonly string[]>>> = {
  "account.delete": ["requestDeletion"],
  "add-on.remove": ["removeAddOn"],
  "advance.send": ["sendAdvance"],
  "demo.to-service": ["changeToService"],
  "fit.not-this-one": ["fitNotThisOne"],
  "fit-today.book": ["bookFitToday"],
  "hold.let-go": ["releaseHold"],
  "number-change.withdraw": ["withdrawNumberChange"],
  "sessions.sign-out-others": ["signOutOthers"],
  "stock.hand-back": ["handBack"],
  "stock.missing": ["receiveTopUp"],
  "visit.cancel": ["cancel"],
};

interface Screen {
  readonly file: string;
  readonly surface: string;
  /** The act each question names; null for one that names none in plain sight. */
  readonly acts: readonly (string | null)[];
  readonly calls: ReadonlySet<string>;
  /** The files of the app it imports. */
  readonly opens: ReadonlySet<string>;
}

function read(file: string, source: string): Screen {
  const acts: (string | null)[] = [];
  const calls = new Set<string>();
  const opens = new Set<string>();
  const visit = (node: ts.Node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ASKING.includes(node.tagName.getText())) {
      const named = node.attributes.properties.find((each) => each.name?.getText() === "act");
      const value = named !== undefined && ts.isJsxAttribute(named) ? named.initializer : undefined;
      acts.push(value !== undefined && ts.isStringLiteral(value) ? value.text : null);
    }
    if (ts.isPropertyAccessExpression(node) && node.expression.getText() === "api") calls.add(node.name.text);
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.startsWith(".")
    )
      opens.add(posix.join(posix.dirname(file), node.moduleSpecifier.text));
    node.forEachChild(visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return { file, surface: file.split("/")[1] ?? "", acts, calls, opens };
}

const SCREENS = execFileSync("git", ["ls-files", "--", "apps/app/src/*.ts*", "apps/tech/src/*.ts*"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "" && !file.endsWith("api-schema.ts"))
  .map((file) => read(file, readFileSync(file, "utf8")));

const surfaceOf = (act: string | null): string | null =>
  act !== null && act in ASKS ? ASKS[act as Act].surface : null;

/** Each question that names no act of its own surface. */
const unnamed = (screens: readonly Screen[]) =>
  screens.flatMap(({ file, surface, acts }) => acts.filter((act) => surfaceOf(act) !== surface).map(() => file));

/** Each file that makes an act's call and neither asks nor is opened by files that all do. */
function unasked(screens: readonly Screen[]): string[] {
  const asks = (file: string, act: string): boolean => {
    if (screens.some((each) => each.file === file && each.acts.includes(act))) return true;
    const openers = screens.filter(({ opens }) => opens.has(file));
    return openers.length > 0 && openers.every(({ acts }) => acts.includes(act));
  };
  return Object.entries(CALLS).flatMap(([act, calls]) =>
    screens
      .filter((each) => calls.some((call) => each.calls.has(call)) && !asks(each.file, act))
      .map(({ file }) => file),
  );
}

describe("what asks first", () => {
  it("has a question for each act on the list, in its own surface", () => {
    const asked = new Set(SCREENS.flatMap(({ acts }) => acts));
    const apps = Object.entries(ASKS).filter(([, { surface }]) => surface !== ("ops" as string));
    expect(apps.map(([act]) => act).filter((act) => !asked.has(act))).toEqual([]);
  });

  it("is on the list wherever a question is asked", () => {
    expect(unnamed(SCREENS)).toEqual([]);
  });

  it("is done only by the file that asks, or one it alone opens", () => {
    const made = new Set(SCREENS.flatMap(({ calls }) => [...calls]));
    expect(
      Object.values(CALLS)
        .flat()
        .filter((call) => !made.has(call)),
    ).toEqual([]);
    expect(unasked(SCREENS)).toEqual([]);
  });

  it("is told from a question with no act, one of another surface, and a call made with no question", () => {
    const at = (source: string, surface = "tech") => [read(`apps/${surface}/src/a.tsx`, source)];
    expect(unnamed(at("<ConfirmSheet yes={a} />"))).toHaveLength(1);
    expect(unnamed(at("<ConfirmSheet act={which} />"))).toHaveLength(1);
    expect(unnamed(at('<ConfirmSheet act="sign-out" />', "app"))).toHaveLength(1);
    expect(unnamed(at('<ConfirmSheet act="sign-out" />'))).toEqual([]);
    expect(unasked(at("const send = () => api.sendAdvance(id);"))).toHaveLength(1);
    expect(unasked(at('api.sendAdvance(id); <ConfirmSheet act="advance.send" />'))).toEqual([]);
    const helper = read("apps/tech/src/b.ts", "export const send = () => api.sendAdvance(id);");
    const asking = at('import { send } from "./b.ts"; <ConfirmSheet act="advance.send" />');
    const silent = read("apps/tech/src/c.tsx", 'import { send } from "./b.ts";');
    expect(unasked([helper, ...asking])).toEqual([]);
    expect(unasked([helper, ...asking, silent])).toEqual(["apps/tech/src/b.ts"]);
  });
});
