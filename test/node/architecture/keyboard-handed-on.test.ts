// A pressed button keeps the keyboard until it has gone (packages/ui/Button.tsx), which may be long after the press, the
// next frame or the answer. A screen that hands the keyboard on where it is lost asks in an effect, which runs once the
// button has gone; asked in a frame, a timer or after an answer, it finds the button still there and hands nothing on.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** Those that ask later and may: each asks again until the button has gone, or whether it has. */
const ASKS_AGAIN = [
  "apps/ops/src/lib/focus-head.ts",
  "apps/ops/src/lib/go-on-from.ts",
  "apps/tech/src/lib/after-sheet.ts",
  "packages/ui/Dialog.tsx",
  "packages/ui/DrawerStep.tsx",
  "packages/ui/States.tsx",
  "packages/ui/keyboard-kept.ts",
];

/**
 * Every file that reads what has the keyboard, a name it is read into included. Any other asks isFocusFree
 * (packages/ui/arrival.ts), or is added here with why it need not.
 */
const READS = [
  // As it is pressed, or whether one control of its own has it.
  "apps/app/src/booking/sheet-actions.ts",
  "apps/app/src/home/ReadFailed.tsx",
  "apps/ops/src/dispatch/PhoneVisits.tsx",
  "apps/ops/src/flows/FlowScreen.tsx",
  "apps/ops/src/frame/SosBanner.tsx",
  "apps/ops/src/lib/focus-head.ts",
  "apps/ops/src/lib/go-on-from.ts",
  "apps/ops/src/lib/older-pages.ts",
  "apps/ops/src/tasks/AskDecision.tsx",
  "packages/ui/DatePicker.tsx",
  "packages/ui/DateRangePanel.tsx",
  "packages/ui/Messages.tsx",
  "packages/ui/hold-open.ts",
  "packages/ui/useAfterPress.ts",
  "packages/ui/useFocusOnMount.ts",
  "packages/ui/useMenuKeys.ts",
  "packages/ui/useQueueLeave.ts",
  "packages/ui/useScrollStop.ts",
  // An arrow pressed, or a panel closed: whether the keyboard was on a day or a month of its own, which goes with it.
  "packages/ui/Calendar.tsx",
  "packages/ui/CalendarMonths.tsx",
  // Beside the shared question: a button of its own let go of first; a press that has the keyboard still.
  "apps/ops/src/clients/BookingBody.tsx",
  "apps/ops/src/lib/useListKeyboard.ts",
  "packages/ui/PanelHead.tsx",
  // Beside the shared question: a Save of its own that is about to be hidden.
  "packages/ui/EditableRow.tsx",
  // No button gone: a refused code is marked in its own box, only while the keyboard is in it.
  "packages/ui/CodeField.tsx",
  // What had it as a panel opened; as it closes, beside the shared question, whether it is in one closed under it.
  "packages/ui/useModal.ts",
  // The words of the icon it is on, as they load: it is never moved.
  "packages/ui/ActionTips.tsx",
  // A page just come to, whose heading is the one the page would give it to.
  "apps/ops/src/frame/Shell.tsx",
  // A box held while its drawer sends: the page moves nothing while it stands, and once it goes the drawer is first.
  "packages/ui/Dialog.tsx",
  // What opened a step may be off a moment longer: asked again each frame, the drawer itself counting as nothing held.
  "packages/ui/DrawerStep.tsx",
  // The next frame, before the page's third; a question's own buttons have gone by then.
  "packages/ui/QuestionDrawer.tsx",
  "packages/ui/States.tsx",
  // A list's last rows read, its button gone with them: left on what holds the list, a drawer as well as the page.
  "packages/ui/TableTools.tsx",
  "packages/ui/arrival.ts",
  // Whether the box itself has it, so it stays a stop until the keyboard leaves; it moves nothing.
  "packages/ui/table-box.ts",
  // Whether it is still in the box a press found wrong, once that box's line has opened: it scrolls, and moves nothing.
  "packages/ui/marked.ts",
].sort();

const ASKS = new Set(["focusIfLost", "focusMeanwhile", "isFocusFree"]);

const LATER = new Set(["requestAnimationFrame", "setTimeout", "queueMicrotask", "then", "finally"]);

const FOLDERS = ["apps", "packages/ui", "site/src"].flatMap((folder) => [`${folder}/*.ts`, `${folder}/*.tsx`]);
const FILES = execFileSync("git", ["ls-files", "--", ...FOLDERS], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && !file.includes("/shown/") && !file.endsWith("api-schema.ts"));

/** Every node beneath one, and it. */
function nodesIn(node: ts.Node): ts.Node[] {
  const beneath: ts.Node[] = [];
  node.forEachChild((child) => {
    beneath.push(...nodesIn(child));
  });
  return [node, ...beneath];
}

/** What a call calls: `then` of `asked().then(...)`, `setTimeout` of `window.setTimeout(...)`. */
const called = (call: ts.CallExpression) =>
  ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : call.expression.getText();

/** Whether a node asks by hand if the keyboard is lost. */
function asksByHand(node: ts.Node): boolean {
  if (!ts.isBinaryExpression(node)) return false;
  const sides = [node.left.getText(), node.right.getText()];
  return sides.includes("document.activeElement") && sides.some((side) => ["document.body", "null"].includes(side));
}

/** Whether a node itself asks if the keyboard is lost. */
const asksItself = (node: ts.Node): boolean => (ts.isCallExpression(node) ? ASKS.has(called(node)) : asksByHand(node));

/** Whether a source asks if the keyboard is lost in a frame, in a timer, or once an answer has come. */
function asksLater(source: string): boolean {
  const nodes = nodesIn(ts.createSourceFile("example.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  const named = new Map(
    nodes.flatMap((node): (readonly [string, ts.Node])[] => {
      if (ts.isFunctionDeclaration(node) && node.name !== undefined) return [[node.name.text, node]];
      if (!ts.isVariableDeclaration(node) || node.initializer === undefined) return [];
      const holds = ts.isArrowFunction(node.initializer) || ts.isCallExpression(node.initializer);
      return holds ? [[node.name.getText(), node.initializer]] : [];
    }),
  );
  /** Whether what a node runs asks, a function of the file's followed by its name. */
  const asks = (node: ts.Node, seen: readonly string[] = []): boolean =>
    nodesIn(node).some((each) => {
      if (asksItself(each)) return true;
      const isRun = ts.isIdentifier(each) && !seen.includes(each.text) ? named.get(each.text) : undefined;
      return isRun !== undefined && ts.isIdentifier(each) && asks(isRun, [...seen, each.text]);
    });
  const afterAnAnswer = nodes.filter(ts.isAwaitExpression).some((awaited) => {
    const within = nodes.filter(
      (node) => ts.isFunctionLike(node) && node.pos <= awaited.pos && node.end >= awaited.end,
    );
    const nearest = within.at(-1);
    return nearest !== undefined && nodesIn(nearest).some((node) => node.pos > awaited.end && asksItself(node));
  });
  const inATimer = nodes
    .filter(ts.isCallExpression)
    .some((call) => LATER.has(called(call)) && call.arguments[0] !== undefined && asks(call.arguments[0]));
  return afterAnAnswer || inATimer;
}

describe("the keyboard, once a pressed button has gone", () => {
  it("is asked for in an effect, or again until the button has gone", () => {
    const later = FILES.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /focusIfLost|focusMeanwhile|isFocusFree|activeElement/.test(source) && asksLater(source);
    });
    expect(later).toEqual(ASKS_AGAIN);
  });

  // The page gives the keyboard to a heading where a screen is slow to; asked by hand, that screen would leave it there.
  it("is asked for by isFocusFree, where the page keeps it", () => {
    const reads = FILES.filter((file) => !file.startsWith("site/")).filter((file) =>
      readFileSync(file, "utf8").includes("activeElement"),
    );
    expect(reads.sort()).toEqual(READS);
  });

  it.each(["app", "ops", "tech"])("is kept on every screen of %s, whatever its press takes away", (app) => {
    expect(readFileSync(`apps/${app}/src/main.tsx`, "utf8")).toMatch(/^keepTheKeyboard\(\);$/m);
  });

  // The same start, for the finger: no screen says anything of it, and nothing fetched later can fail to bring it
  // (docs/decisions/0469-a-second-tap-is-the-firsts.md).
  it.each(["app", "ops", "tech"])("and a second tap refused on every screen of %s", (app) => {
    expect(readFileSync(`apps/${app}/src/main.tsx`, "utf8")).toMatch(/^refuseSecondTaps\(\);$/m);
  });

  it.each([
    ["a frame", `requestAnimationFrame(() => { focusIfLost(title.current); });`],
    ["a frame, with no braces", `requestAnimationFrame(() => focusIfLost(title.current));`],
    ["a frame, by hand", `requestAnimationFrame(() => { if (document.activeElement === document.body) go(); });`],
    [
      "a frame, and left where it is not",
      `requestAnimationFrame(() => { if (document.body !== document.activeElement) return; go(); });`,
    ],
    ["a frame, by the shared question", `requestAnimationFrame(() => { if (isFocusFree()) go(); });`],
    ["a frame, by a name", `const hand = () => { focusIfLost(title.current); }; requestAnimationFrame(hand);`],
    [
      "a frame, by a function it calls",
      `function hand() { focusIfLost(head); } requestAnimationFrame(() => { hand(); });`,
    ],
    ["a timer", `window.setTimeout(() => { focusIfLost(title.current); }, 0);`],
    ["a microtask", `queueMicrotask(() => { focusIfLost(title.current); });`],
    [
      "an answer",
      `const save = async () => { const said = await send(); setSaid(said); focusIfLost(title.current); };`,
    ],
    ["an answer, by then", `void send().then(() => { focusIfLost(title.current); });`],
  ])("is found asked for too soon, in %s", (_when, source) => {
    expect(asksLater(source)).toBe(true);
  });

  it.each([
    ["an effect", `useEffect(() => { focusIfLost(title.current); }, [step]);`],
    [
      "an effect, beside a send",
      `const save = async () => { await send(); setStep("sent"); }; useEffect(() => { focusIfLost(head); }, [step]);`,
    ],
    ["a frame that takes it whatever has it", `requestAnimationFrame(() => opener.current?.focus());`],
  ])("is let be asked for in %s", (_when, source) => {
    expect(asksLater(source)).toBe(false);
  });
});
