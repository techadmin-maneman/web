// What asks first is one list (packages/ui/asks.ts), and the two apps' screens keep to it: each act on it has a question,
// each question names its act, and a call that does the act is made only by the file that asks, or one that it opens. Read from the source
// alone: no screen is opened. The console's writes are listed beside it, each with its act or why it asks nothing
// (./console-writes.ts).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { ASKS, type Act } from "../../../packages/ui/asks.ts";
import { LATER, NEITHER, TICKED, WRITES } from "./console-writes.ts";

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

/** Each file that makes an act's call and neither asks nor is opened by files that all do, themselves or by the same rule. */
function unasked(screens: readonly Screen[]): string[] {
  const asks = (file: string, act: string, from: readonly string[] = []): boolean => {
    if (screens.some((each) => each.file === file && each.acts.includes(act))) return true;
    const openers = screens.filter(({ opens }) => opens.has(file));
    const isRound = from.includes(file);
    return !isRound && openers.length > 0 && openers.every((each) => asks(each.file, act, [...from, file]));
  };
  return Object.entries(CALLS).flatMap(([act, calls]) =>
    screens
      .filter((each) => calls.some((call) => each.calls.has(call)) && !asks(each.file, act))
      .map(({ file }) => file),
  );
}

const CONSOLE = "apps/ops/src/";

/** A file of the console: the acts it asks of, a part's own named by whoever draws it; what it sends, draws and writes. */
interface Page {
  readonly file: string;
  readonly acts: readonly (string | null)[];
  readonly calls: ReadonlySet<string>;
  readonly draws: ReadonlySet<string>;
  /** The writes it defines, where it is a client's: "clientsApi.refundPayment". */
  readonly writes: readonly string[];
}

const isTypeOnly = ({ importClause }: ts.ImportDeclaration) =>
  importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
  (importClause?.name === undefined &&
    importClause?.namedBindings !== undefined &&
    ts.isNamedImports(importClause.namedBindings) &&
    importClause.namedBindings.elements.every((each) => each.isTypeOnly));

const WRITES_BY = /^(post|put|patch|delete)$/;

function readPage(file: string, source: string): Page {
  const acts: (string | null)[] = [];
  const calls = new Set<string>();
  const draws = new Set<string>();
  const writes: string[] = [];
  const visit = (node: ts.Node, at: readonly string[]) => {
    let within = at;
    if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) within = [...at, node.name.getText()];
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const act = node.attributes.properties.find((each) => each.name?.getText() === "act");
      const given = act !== undefined && ts.isJsxAttribute(act) ? act.initializer : undefined;
      if (given !== undefined && ts.isStringLiteral(given)) acts.push(given.text);
      // A part that asks for whoever draws it takes the act from them, who then names it.
      else if (ASKING.includes(node.tagName.getText()) && given?.getText() !== "{props.act}") acts.push(null);
    }
    if (ts.isPropertyAccessExpression(node) && /^(api|\w+Api)$/.test(node.expression.getText()))
      calls.add(`${node.expression.getText()}.${node.name.text}`);
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.expression.getText() === "client" &&
      WRITES_BY.test(node.expression.name.text) &&
      !node.getText().includes("looks: true")
    )
      writes.push(at.slice(0, 2).join("."));
    if (
      (ts.isImportDeclaration(node) && !isTypeOnly(node)) ||
      (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined)
    ) {
      const from = node.moduleSpecifier;
      if (from !== undefined && ts.isStringLiteral(from) && from.text.startsWith("."))
        draws.add(posix.join(posix.dirname(file), from.text));
    }
    node.forEachChild((each) => {
      visit(each, within);
    });
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), []);
  return { file, acts, calls, draws, writes };
}

/** The flows' own drawers ask by their own list, and one asks before typed words are lost, which does no act. */
const isHeld = (file: string) => !file.startsWith("flows/") && file !== "lib/Unsaved.tsx";

const PAGES = execFileSync("git", ["ls-files", "--", `${CONSOLE}*.ts`, `${CONSOLE}*.tsx`], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && !file.endsWith("api-schema.ts"))
  .map((file) => file.slice(CONSOLE.length))
  .filter(isHeld)
  .map((file) => readPage(file, readFileSync(`${CONSOLE}${file}`, "utf8")));

/** The acts a file must ask of for a write it sends. */
function actsOf(call: string, file: string): readonly string[] {
  const write = WRITES.get(call);
  if (write === undefined) return [];
  if ("files" in write) return [write.files[file] ?? "a file not on the list"];
  return "always" in write ? [write.always] : Object.values(write.answers);
}

/** Each write sent by a file that asks nothing, where neither a part it draws nor every file that opens it asks. */
function silent(pages: readonly Page[]): string[] {
  const named = new Map(pages.map((page) => [page.file, page]));
  const drawn = (page: Page, act: string, deep: number): boolean =>
    page.acts.includes(act) ||
    (deep > 0 &&
      [...page.draws].some((each) => {
        const part = named.get(each);
        return part !== undefined && drawn(part, act, deep - 1);
      }));
  const asks = (page: Page, act: string) => {
    if (drawn(page, act, 2)) return true;
    const openers = pages.filter(({ draws }) => draws.has(page.file));
    return openers.length > 0 && openers.every((each) => drawn(each, act, 1));
  };
  return pages
    .filter(({ file, writes }) => writes.length === 0 && !TICKED.includes(file))
    .flatMap((page) => {
      const acts = new Set([...page.calls].flatMap((call) => actsOf(call, page.file)));
      return [...acts].filter((act) => !(act in NEITHER) && !asks(page, act)).map((act) => `${page.file}: ${act}`);
    })
    .sort();
}

describe("what the console asks first", () => {
  const written = PAGES.flatMap(({ writes }) => writes);
  const listed = [...WRITES.values()].flatMap((write) =>
    "always" in write ? [write.always] : Object.values("files" in write ? write.files : write.answers),
  );
  const acts = Object.keys(ASKS).filter((act) => surfaceOf(act) === "ops");

  it("is said of every answer a decision's type allows", () => {
    const schema = readFileSync(`${CONSOLE}api-schema.ts`, "utf8");
    const wordsOf = (type: string) => [...type.matchAll(/"(\w+)"/g)].map(([, word]) => word ?? "").sort();
    const typed = PAGES.filter(({ writes }) => writes.length > 0).flatMap(({ file }) =>
      [
        ...readFileSync(`${CONSOLE}${file}`, "utf8").matchAll(
          /^ {2}(\w+): \(.*?\b(decision|ruling|outcome): ([^,)]+)[,)]/gm,
        ),
      ].flatMap(([, call = "", name = "", type = ""]) => {
        const named = new RegExp(`^\\s+${name}: (".+");`, "m").exec(schema)?.[1] ?? "";
        const listed = [...WRITES].find(([write]) => write.endsWith(`.${call}`))?.[1];
        if (listed === undefined || !("answers" in listed)) return [];
        return [
          { call, type: wordsOf(type.startsWith('"') ? type : named), listed: Object.keys(listed.answers).sort() },
        ];
      }),
    );
    expect(typed.map(({ call }) => call).sort()).toEqual([
      "decideAsk",
      "decideDeletion",
      "decideNoShow",
      "decideNumberChange",
      "decideReferral",
      "ruleOnDispute",
      "settle",
    ]);
    for (const { call, type, listed: answers } of typed) expect(answers, call).toEqual(type);
  });

  it("is said of every write it can make, and of none that is gone", () => {
    expect([...new Set(written)].filter((write) => !WRITES.has(write))).toEqual([]);
    expect([...WRITES.keys()].filter((write) => !written.includes(write))).toEqual([]);
    expect(acts.filter((act) => !listed.includes(act as Act))).toEqual([]);
  });

  it("has a question for each act, and an act for each question", () => {
    const asked = PAGES.flatMap((page) => page.acts);
    const isLater = (act: string) => LATER.some((each) => each.endsWith(`: ${act}`));
    expect(acts.filter((act) => !asked.includes(act) && !isLater(act))).toEqual([]);
    expect(PAGES.filter((page) => page.acts.some((act) => surfaceOf(act) !== "ops")).map(({ file }) => file)).toEqual(
      [],
    );
  });

  it("is asked wherever its call is sent", () => {
    expect(silent(PAGES)).toEqual([...LATER].sort());
  });

  it("is told from a call sent with no question, by itself or by one of the files that open it", () => {
    const send = readPage("clients/send.ts", "export const send = () => clientsApi.closeVisit(id);");
    const asking = readPage("clients/A.tsx", 'import { send } from "./send.ts"; <ConfirmSheet act="visit.close" />');
    const mute = readPage("clients/B.tsx", 'import { send } from "./send.ts";');
    const typed = readPage("clients/C.tsx", 'import { type Send } from "./send.ts";');
    const said = ["clients/send.ts: visit.close"];
    expect(silent([send])).toEqual(said);
    expect(silent([send, asking, typed])).toEqual([]);
    expect(silent([send, asking, mute])).toEqual(said);
    expect(readPage("a.tsx", "<CheckPanel lines={a} />").acts).toEqual([null]);
    expect(readPage("a.tsx", "<CheckPanel act={which} />").acts).toEqual([null]);
    expect(readPage("a.tsx", "<CheckPanel act={props.act} />").acts).toEqual([]);
    expect(readPage("a-api.ts", 'const aApi = { go: () => client.post("/a") }').writes).toEqual(["aApi.go"]);
  });
});

describe("what asks first", () => {
  it("has a question for each act on the list, in its own surface", () => {
    const asked = new Set(SCREENS.flatMap(({ acts }) => acts));
    const apps = Object.entries(ASKS).filter(([, { surface }]) => surface !== "ops");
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
    // By way of another that only passes it on: right where whoever opens that one asks, and nowhere else.
    const through = read("apps/tech/src/d.ts", 'import { send } from "./b.ts";');
    const above = read("apps/tech/src/e.tsx", 'import { on } from "./d.ts"; <ConfirmSheet act="advance.send" />');
    expect(unasked([helper, through, above])).toEqual([]);
    expect(unasked([helper, through])).toEqual(["apps/tech/src/b.ts"]);
    expect(unasked([helper, through, read("apps/tech/src/e.tsx", 'import "./d.ts";')])).toEqual(["apps/tech/src/b.ts"]);
  });
});
