// A button whose press is being sent is busy, never disabled: it keeps its fill, its words and the keyboard, and a
// second press does nothing (packages/ui/Button.tsx). Disabled, it would turn grey under the finger and drop the
// keyboard to the top of the page. Of several that wait on one another, only the one pressed is busy
// (packages/ui/usePressed.ts).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** The library's buttons that can be busy, but Cancel and Back, which only wait. */
const BUTTONS = new Set([
  "Button",
  "DocumentButton",
  "DrawerButton",
  "HoldButton",
  "IconButton",
  "RowButton",
  "Shutter",
  "TextButton",
]);

/** What a send under way is called, with whatever a file names its own (useOneAtATime). */
const UNDER_WAY = ["busy", "checking", "isPending", "loading", "pending", "removing", "saving", "sending", "working"];

/**
 * Buttons that wait for a send and send nothing themselves: each opens something, turns a page, or steps back. By file,
 * and what a press of it runs.
 */
const ONLY_WAITS: Readonly<Record<string, readonly string[]>> = {
  "apps/app/src/booking/CodeBox.tsx": ["() => { setOpen(true); }"],
  "apps/app/src/booking/steps/WhenStep.tsx": ["props.later.onShow"],
  "apps/app/src/profile/DeletionCard.tsx": ["props.onNo"],
  "apps/app/src/profile/SessionsCard.tsx": ["() => { props.onAsk(true); }", "() => { props.onAsk(false); }"],
  "apps/app/src/refer/TrackerScreen.tsx": ["() => { setAsking(false); setFailed(false); }"],
  "apps/ops/src/call-kinds/EditKind.tsx": ["() => { setAsked(true); }"],
  "apps/ops/src/call-kinds/KindActions.tsx": ['() => { acts.ask({ what: "approve" }); }'],
  "apps/ops/src/clients/BookSteps.tsx": [
    "() => { onFrom(firstDay === undefined ? undefined : addDays(firstDay, -STRIP_DAYS)); }",
    "() => { onFrom(firstDay === undefined ? undefined : addDays(firstDay, STRIP_DAYS)); }",
  ],
  "apps/ops/src/library/ItemDrawer.tsx": ["onReplace", "onRetire"],
  "apps/ops/src/number-changes/ChangeRows.tsx": ["() => { onOpen(change.id, true); }"],
  "apps/ops/src/number-changes/NumberChangesScreen.tsx": ['() => { setDeciding({ step: "asking" }); }'],
  "apps/ops/src/referrals/ReferralsScreen.tsx": ['() => { setDecision({ step: "asking" }); }'],
  "apps/ops/src/supply-plan/LineDrawer.tsx": ["props.onReject"],
  "apps/ops/src/tasks/ClientChoice.tsx": ["props.onChange"],
  "apps/tech/src/camera/CaptureScreen.tsx": ["props.onRetake"],
  "apps/tech/src/job/DoorScreen.tsx": ["() => { setConfirming(true); }"],
  "apps/tech/src/kit/Arriving.tsx": ["props.onScan"],
  "apps/tech/src/kit/Tools.tsx": ["props.onCancel"],
};

/** The flow builder's, which wait to be drawn again. It only falls. */
const FLOWS = "apps/ops/src/flows/";
const FLOWS_LEFT = 5;

/** In a list, but drawn on one row of it alone. */
const ON_ONE_ROW = ["apps/ops/src/flows/SaidHistory.tsx RowButton () => { setAsked(true); }"];

const FILES = execFileSync("git", ["ls-files", "--", "packages/ui/*.tsx", "apps/*.tsx", "site/src/*.tsx"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "" && !file.includes("/shown/"));

const textOf = (node: ts.Node) => node.getText().replace(/\s+/g, " ");

/** Every node beneath one, and it. */
function nodesIn(node: ts.Node): ts.Node[] {
  const beneath: ts.Node[] = [];
  node.forEachChild((child) => {
    beneath.push(...nodesIn(child));
  });
  return [node, ...beneath];
}

/** The names a file gives a send under way: `const [removing, once] = useOneAtATime()`. */
function namesIn(nodes: readonly ts.Node[]): Set<string> {
  const own = nodes.filter(ts.isVariableDeclaration).flatMap(({ name, initializer }) => {
    if (initializer === undefined || !textOf(initializer).startsWith("useOneAtATime(")) return [];
    const first = ts.isArrayBindingPattern(name) ? name.elements[0] : undefined;
    return first !== undefined && ts.isBindingElement(first) ? [first.name.getText()] : [];
  });
  return new Set([...UNDER_WAY, ...own]);
}

/** Every node around one, the nearest first. */
function around(node: ts.Node): ts.Node[] {
  return ts.isSourceFile(node) ? [] : [node.parent, ...around(node.parent)];
}

/** What a name stands for where it is used, `const off = busy || late`, from the nearest place that says. */
function standsFor(name: ts.Expression): ts.Expression | undefined {
  if (!ts.isIdentifier(name)) return undefined;
  const said = around(name).flatMap((node) =>
    ts.isBlock(node) || ts.isSourceFile(node) ? node.statements.filter(ts.isVariableStatement) : [],
  );
  return said
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name.text)?.initializer;
}

/** The parts of a condition any of which is enough: `a || (b && c)` is `a` and `b && c`, a name of the file's followed. */
function anyOf(condition: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(condition)) return anyOf(condition.expression);
  if (ts.isBinaryExpression(condition) && condition.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    return [...anyOf(condition.left), ...anyOf(condition.right)];
  }
  const meant = standsFor(condition);
  return meant === undefined ? [condition] : [condition, ...anyOf(meant)];
}

/** Whether a condition holds while the button's own send is under way, as far as its words tell. */
function holdsWhileSending(condition: ts.Expression, busy: string | undefined, names: ReadonlySet<string>): boolean {
  return anyOf(condition).some((part) => {
    const says = nodesIn(part).some(
      (node) =>
        (ts.isIdentifier(node) && names.has(node.text)) || (ts.isStringLiteral(node) && UNDER_WAY.includes(node.text)),
    );
    const same = busy !== undefined && textOf(part) === busy;
    // `busy && !removing` beside a busy of `removing`, or `busy !== id` beside `busy === id`.
    const others = [`!${busy ?? ""}`, busy?.replace(" === ", " !== ") ?? ""].some(
      (other) => busy !== undefined && other !== busy && textOf(part).includes(other),
    );
    // `!ready && !busy`: off for a reason of its own, and never while it sends.
    const never = nodesIn(part).some(
      (node) =>
        ts.isPrefixUnaryExpression(node) &&
        node.operator === ts.SyntaxKind.ExclamationToken &&
        names.has(textOf(node.operand).split(".").at(-1) ?? ""),
    );
    return same || (says && !others && !never);
  });
}

type Drawn = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

/** What a drawn part is given by a name, where it is an expression. */
function given(node: Drawn, name: string): ts.Expression | undefined {
  const attribute = node.attributes.properties
    .filter(ts.isJsxAttribute)
    .find((each) => each.name.getText() === name)?.initializer;
  return attribute !== undefined && ts.isJsxExpression(attribute) ? attribute.expression : undefined;
}

const parsed = (file: string, source: string) =>
  nodesIn(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));

const isDrawn = (node: ts.Node): node is Drawn => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);

interface Found {
  readonly file: string;
  readonly runs: string;
}

/** Every button of a file turned off by its own send. */
function offWhileSending(file: string, source: string): Found[] {
  const nodes = parsed(file, source);
  const names = namesIn(nodes);
  return nodes.flatMap((node) => {
    if (!isDrawn(node) || !BUTTONS.has(node.tagName.getText())) return [];
    const [disabled, busy] = [given(node, "disabled"), given(node, "busy") ?? given(node, "saving")];
    const press = given(node, "onClick");
    if (disabled === undefined) return [];
    if (!holdsWhileSending(disabled, busy === undefined ? undefined : textOf(busy), names)) return [];
    return [{ file, runs: press === undefined ? "a form" : textOf(press) }];
  });
}

/** The part of a screen a node is drawn by: the nearest function with a capital, or the file. */
const partOf = (node: ts.Node): ts.Node | undefined =>
  around(node).find(
    (each) => ts.isSourceFile(each) || (ts.isFunctionDeclaration(each) && /^[A-Z]/.test(each.name?.text ?? "")),
  );

/** Whether two are never drawn together: on either side of `a ? b : c`, or returned apart. */
function drawnApart(one: ts.Node, other: ts.Node): boolean {
  const [ones, others] = [
    [one, ...around(one)],
    [other, ...around(other)],
  ];
  const meet = ones.find((node) => others.includes(node));
  if (meet === undefined) return true;
  if (ts.isConditionalExpression(meet)) return true;
  const returned = (path: readonly ts.Node[]) => path.slice(0, path.indexOf(meet)).some(ts.isReturnStatement);
  return ts.isBlock(meet) && (returned(ones) || returned(others));
}

/** Whether a button is one of a list's and its busy state is the whole list's, naming nothing of its own row. */
function everyRows(node: ts.Node, busy: ts.Expression): boolean {
  const row = around(node).find(
    (each): each is ts.ArrowFunction =>
      ts.isArrowFunction(each) &&
      ts.isCallExpression(each.parent) &&
      ts.isPropertyAccessExpression(each.parent.expression) &&
      ["map", "flatMap"].includes(each.parent.expression.name.text),
  );
  if (row === undefined) return false;
  const own = nodesIn(row).flatMap((each) =>
    (ts.isParameter(each) || ts.isVariableDeclaration(each) || ts.isBindingElement(each)) && ts.isIdentifier(each.name)
      ? [each.name.text]
      : [],
  );
  return !nodesIn(busy).some((each) => ts.isIdentifier(each) && own.includes(each.text));
}

/** Every button that turns busy for a press of another: of two drawn together, or of every row of a list. */
function busyTogether(file: string, source: string): string[] {
  const buttons = parsed(file, source).flatMap((node) => {
    if (!isDrawn(node) || !(BUTTONS.has(node.tagName.getText()) || node.tagName.getText() === "ActionWithMissing"))
      return [];
    const busy = given(node, "busy") ?? given(node, "saving");
    return busy === undefined ? [] : [{ node, busy }];
  });
  return buttons
    .filter(({ node, busy }) => {
      const beside = buttons.some(
        (each) =>
          each.node !== node &&
          textOf(each.busy) === textOf(busy) &&
          partOf(each.node) === partOf(node) &&
          !drawnApart(each.node, node),
      );
      return beside || everyRows(node, busy);
    })
    .map(({ node }) => `${file} ${textOf(node.tagName)} ${textOf(given(node, "onClick") ?? node.tagName)}`);
}

const FOUND = FILES.flatMap((file) => offWhileSending(file, readFileSync(file, "utf8")));

describe("a button whose press is being sent", () => {
  it("is busy, never disabled", () => {
    const wrong = FOUND.filter(
      ({ file, runs }) => !file.startsWith(FLOWS) && ONLY_WAITS[file]?.includes(runs) !== true,
    );
    expect(wrong).toEqual([]);
  });

  it("is told from one that only waits by a list with nothing stale in it", () => {
    const listed = Object.entries(ONLY_WAITS).flatMap(([file, runs]) => runs.map((run) => ({ file, runs: run })));
    const found = new Set(FOUND.map(({ file, runs }) => `${file} ${runs}`));
    expect(listed.filter(({ file, runs }) => !found.has(`${file} ${runs}`))).toEqual([]);
  });

  it("is left disabled by the flow builder no oftener than it was", () => {
    expect(FOUND.filter(({ file }) => file.startsWith(FLOWS))).toHaveLength(FLOWS_LEFT);
  });

  it.each([
    ["with nothing said of it", `<IconButton disabled={busy} onClick={send} />`],
    ["with both", `<Button disabled={sending} busy={sending} onClick={send} />`],
    ["beside a reason of its own", `<Button disabled={reason === "" || props.saving} onClick={send} />`],
    ["by a name of the file's own", `const [ruling, once] = useOneAtATime(); <Button disabled={ruling} />`],
    ["by a name standing for it", `const off = late || checking; <Button disabled={off} onClick={send} />`],
    ["by the step it is at", `<Button disabled={step === "sending"} onClick={send} />`],
  ])("is found disabled %s", (_how, source) => {
    expect(offWhileSending("example.tsx", source)).toHaveLength(1);
  });

  it.each([
    ["busy, and off for a reason of its own", `<Button disabled={reason === ""} busy={busy} onClick={send} />`],
    ["off while another sends", `<Button disabled={busy && !removing} busy={removing} onClick={send} />`],
    ["Cancel, which sends nothing", `<CancelButton disabled={busy} onClick={close} />`],
  ])("is let be when it is %s", (_how, source) => {
    expect(offWhileSending("example.tsx", source)).toEqual([]);
  });
});

describe("a button beside one whose press is being sent", () => {
  it("is not busy with it", () => {
    expect(FILES.flatMap((file) => busyTogether(file, readFileSync(file, "utf8")))).toEqual(ON_ONE_ROW);
  });

  it.each([
    ["of two in one row", `<><Button busy={busy} onClick={yes} /><Button busy={busy} onClick={no} /></>`, 2],
    ["of a list", `rows.map((row) => <RowButton busy={busy} onClick={() => remove(row.id)} />)`, 1],
    ["beside a form's own", `<><Button busy={busy} onClick={again} /><ActionWithMissing busy={busy} /></>`, 2],
  ])("is found busy with it, %s", (_how, source, found) => {
    expect(busyTogether("example.tsx", source)).toHaveLength(found);
  });

  it.each([
    ["is one or the other", `undone ? <Button busy={busy} onClick={undo} /> : <Button busy={busy} onClick={reset} />`],
    ["names its row", `rows.map((row) => <RowButton busy={busy === row.id} onClick={() => remove(row.id)} />)`],
    [
      "has a send of its own",
      `<><Button busy={saving} onClick={save} /><Button busy={removing} onClick={remove} /></>`,
    ],
  ])("is let be where it %s", (_how, source) => {
    expect(busyTogether("example.tsx", source)).toEqual([]);
  });
});

// A pressed button keeps the keyboard until it has gone, which may be after the next frame.
it("no screen asks a frame after a press whether the keyboard is lost: an effect, or the console's goOnFrom, does", () => {
  const asksTooSoon =
    /requestAnimationFrame\(\(\) => \{(?:(?!\n\s*\}\);)[\s\S])*?(focusIfLost\(|activeElement !== document\.body)/;
  const screens = execFileSync("git", ["ls-files", "--", "apps/*.ts", "apps/*.tsx", "site/src/*.tsx"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((path) => path !== "");
  expect(screens.filter((path) => asksTooSoon.test(readFileSync(path, "utf8")))).toEqual([]);
});
