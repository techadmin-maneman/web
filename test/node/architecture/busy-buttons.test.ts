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
const UNDER_WAY = ["busy", "pending", "saving", "sending", "working"];

/**
 * Buttons that wait for a send and send nothing themselves: each opens something, turns a page, or steps back. By file,
 * and what a press of it runs.
 */
const ONLY_WAITS: Readonly<Record<string, readonly string[]>> = {
  "apps/app/src/booking/CodeBox.tsx": ["() => { setOpen(true); }"],
  "apps/app/src/booking/steps/WhenStep.tsx": ["props.later.onShow"],
  "apps/app/src/profile/DeletionCard.tsx": ["() => { setConfirming(false); setFailed(false); }"],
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
const FLOWS_LEFT = 2;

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

/** The parts of a condition any of which is enough: `a || (b && c)` is `a` and `b && c`. */
function anyOf(condition: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(condition)) return anyOf(condition.expression);
  if (ts.isBinaryExpression(condition) && condition.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    return [...anyOf(condition.left), ...anyOf(condition.right)];
  }
  return [condition];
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

interface Found {
  readonly file: string;
  readonly runs: string;
}

/** Every button of a file turned off by its own send. */
function offWhileSending(file: string, source: string): Found[] {
  const nodes = nodesIn(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  const names = namesIn(nodes);
  return nodes.flatMap((node) => {
    if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return [];
    if (!BUTTONS.has(node.tagName.getText())) return [];
    const given = (name: string) => {
      const attribute = node.attributes.properties
        .filter(ts.isJsxAttribute)
        .find((each) => each.name.getText() === name)?.initializer;
      return attribute !== undefined && ts.isJsxExpression(attribute) ? attribute.expression : undefined;
    };
    const [disabled, busy, press] = [given("disabled"), given("busy") ?? given("saving"), given("onClick")];
    if (disabled === undefined) return [];
    if (!holdsWhileSending(disabled, busy === undefined ? undefined : textOf(busy), names)) return [];
    return [{ file, runs: press === undefined ? "a form" : textOf(press) }];
  });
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
