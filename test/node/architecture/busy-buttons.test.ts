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
const UNDER_WAY = [
  "acting",
  "busy",
  "charging",
  "checking",
  "codeSending",
  "isPending",
  "held",
  "isHeld",
  "loading",
  "pending",
  "removing",
  "saving",
  "sending",
  "working",
];

/**
 * Buttons that wait for a send and send nothing themselves: each opens something, turns a page, or steps back. By file,
 * and what a press of it runs.
 */
const ONLY_WAITS: Readonly<Record<string, readonly string[]>> = {
  "apps/app/src/booking/ChangeSheet.tsx": ["() => dialog.current?.close()"],
  "apps/app/src/booking/CodeBox.tsx": ["() => { setOpen(true); }"],
  "apps/app/src/booking/steps/WhenStep.tsx": ["props.later.onShow"],
  "apps/app/src/profile/DeletionCard.tsx": ["props.onNo"],
  "apps/app/src/profile/SessionsCard.tsx": ["() => { props.onAsk(true); }", "() => { props.onAsk(false); }"],
  "apps/app/src/refer/TrackerScreen.tsx": ["() => { setAsking(false); setFailed(false); }"],
  // "Keep changing", the way out where a test call did worse, as Cancel is elsewhere; or the drawer that rings one.
  "apps/ops/src/call-kinds/ApproveKind.tsx": ["isKept ? onClose : onTest"],
  "apps/ops/src/call-kinds/KindActions.tsx": [
    '() => { acts.ask({ what: "test" }); }',
    '() => { acts.ask({ what: "approve" }); }',
  ],
  "apps/ops/src/care/CareTeam.tsx": ["() => { setAdding(true); }"],
  "apps/ops/src/staff/StaffRoles.tsx": ["() => { setGiving(true); }"],
  "apps/ops/src/clients/BookSteps.tsx": [
    "() => { onFrom(firstDay === undefined ? undefined : addDays(firstDay, -STRIP_DAYS)); }",
    "() => { onFrom(firstDay === undefined ? undefined : addDays(firstDay, STRIP_DAYS)); }",
  ],
  "apps/ops/src/number-changes/ChangeRows.tsx": ["() => { onOpen(change.id, true); }"],
  "apps/ops/src/partner-commission/PartnerCommission.tsx": ["() => { act(kind); }"],
  "apps/ops/src/purchasing/ClaimSteps.tsx": ["() => { onWithdrawing(true); }"],
  "packages/ui/EditableRow.tsx": ["props.onOpen"],
  // A sheet's cross and a panel's Back, ways out of it as Cancel is.
  "packages/ui/PanelHead.tsx": ["back.onBack"],
  "packages/ui/Sheet.tsx": ["props.onCross"],
  "apps/ops/src/number-changes/NumberChangesScreen.tsx": ['() => { setDeciding({ step: "asking" }); }'],
  "apps/ops/src/referrals/ReferralsScreen.tsx": ['() => { setDecision({ step: "asking" }); }'],
  "apps/ops/src/supply-plan/LineDrawer.tsx": ["props.onReject"],
  "apps/ops/src/tasks/ClientChoice.tsx": ["props.onChange"],
  "apps/tech/src/camera/CaptureScreen.tsx": ["props.onRetake"],
  "apps/tech/src/job/DoorScreen.tsx": ["() => { setConfirming(true); }"],
  "apps/tech/src/kit/Arriving.tsx": ["props.onScan"],
  "apps/tech/src/kit/Tools.tsx": ["props.onCancel"],
};

/** Those whose `held` is a reason of their own, and never another's send: offline, nothing written, a time run out. */
const HELD_FOR_ITS_OWN: Readonly<Record<string, readonly string[]>> = {
  "apps/app/src/frame/ActionWithMissing.tsx": ["props.onClick"],
  "apps/ops/src/care/Composer.tsx": ["() => void writing.send()"],
  "apps/tech/src/steps/OwnPatchAsk.tsx": ["() => void once(askAgain)"],
};

const LET_BE = [ONLY_WAITS, HELD_FOR_ITS_OWN].flatMap((list) =>
  Object.entries(list).flatMap(([file, runs]) => runs.map((run) => `${file} ${run}`)),
);

/** The flow builder's, which wait to be drawn again. It only falls. */
const FLOWS = "apps/ops/src/flows/";
const FLOWS_LEFT = 6;

/** In a list, but drawn on one row of it alone. */
const ON_ONE_ROW = ["apps/ops/src/flows/SaidHistory.tsx RowButton () => { setAsked(true); }"];

/** Two handed one state, and never drawn together: a claim's Send has gone while its withdrawing is asked for. */
const NEVER_TOGETHER = "apps/ops/src/purchasing/ClaimSteps.tsx Button ";

const FILES = execFileSync("git", ["ls-files", "--", "packages/ui/*.tsx", "apps/*.tsx", "site/src/*.tsx"], {
  encoding: "utf8",
})
  .split("\n")
  // Cancel and Back themselves only wait, wherever they are drawn.
  .filter((file) => !["", "packages/ui/CancelButton.tsx"].includes(file) && !file.includes("/shown/"));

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
    // `!ready && !busy`: off for a reason of its own, and never while anything sends. `busy && !removing` is off while
    // another sends, which leaves a button its look (`settling`), so only every name denied is let be.
    const sending = nodesIn(part).filter((node) => ts.isIdentifier(node) && names.has(node.text));
    const never = sending.length > 0 && sending.every((node) => isDenied(node, part));
    return same || (says && !never);
  });
}

/** Whether a name is denied within a condition: `busy` of `!busy`, `!props.busy` and `!working("approve")`. */
function isDenied(name: ts.Node, within: ts.Node): boolean {
  if (name === within) return false;
  const { parent } = name;
  if (ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken) return true;
  const goesOn = ts.isPropertyAccessExpression(parent) || (ts.isCallExpression(parent) && parent.expression === name);
  return goesOn && isDenied(parent, within);
}

type Drawn = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

/** What an object spread into a part gives it by a name: `{...quiet}`, where `const quiet = { busy } as const`. */
function spread(expression: ts.Expression, name: string): ts.Expression | undefined {
  const meant = standsFor(expression) ?? expression;
  const object = ts.isAsExpression(meant) || ts.isParenthesizedExpression(meant) ? meant.expression : meant;
  if (!ts.isObjectLiteralExpression(object)) return undefined;
  const gives = object.properties.find((each) => each.name?.getText() === name);
  if (gives === undefined) return undefined;
  if (ts.isShorthandPropertyAssignment(gives)) return gives.name;
  return ts.isPropertyAssignment(gives) ? gives.initializer : undefined;
}

/** What a drawn part is given by a name, where it is an expression. */
function given(node: Drawn, name: string): ts.Expression | undefined {
  return node.attributes.properties
    .map((each) => {
      if (ts.isJsxSpreadAttribute(each)) return spread(each.expression, name);
      const { initializer } = each;
      const says = each.name.getText() === name && initializer !== undefined && ts.isJsxExpression(initializer);
      return says ? initializer.expression : undefined;
    })
    .find((each) => each !== undefined);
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
    if (!isDrawn(node)) return [];
    // A part that draws the button for it, told to hold it: `<PayFooter held={codeSending || late} />`.
    const told = /^ActionWithMissing$|Foot(er)?$/.test(node.tagName.getText()) ? given(node, "held") : undefined;
    const sends = new Set([...names].filter((name) => !["held", "isHeld"].includes(name)));
    if (told !== undefined && holdsWhileSending(told, undefined, sends)) return [{ file, runs: textOf(node.tagName) }];
    // A step of the technician app's, whose frame draws its action: ready again only once it is sent.
    const ready = node.tagName.getText() === "StepFrame" ? given(node, "ready") : undefined;
    const waits =
      ready !== undefined && nodesIn(ready).some((each) => names.has(each.getText()) && isDenied(each, ready));
    if (waits) return [{ file, runs: "StepFrame" }];
    if (!BUTTONS.has(node.tagName.getText())) return [];
    const [disabled, busy] = [
      given(node, "disabled") ?? given(node, "aria-disabled"),
      given(node, "busy") ?? given(node, "saving"),
    ];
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

/** Whether a button is drawn by a function its screen calls more than once, its busy state naming nothing of the call's. */
function everyCall(node: ts.Node, busy: ts.Expression): boolean {
  const drawer = around(node).find(
    (each): each is ts.ArrowFunction => ts.isArrowFunction(each) && ts.isVariableDeclaration(each.parent),
  );
  if (drawer === undefined || !ts.isVariableDeclaration(drawer.parent)) return false;
  const name = drawer.parent.name.getText();
  const calls = nodesIn(node.getSourceFile()).filter(
    (each) => ts.isCallExpression(each) && each.expression.getText() === name,
  );
  const own = drawer.parameters.map((each) => each.name.getText());
  return calls.length > 1 && !nodesIn(busy).some((each) => ts.isIdentifier(each) && own.includes(each.text));
}

/** Whether a part beside a button, that sends something of its own, is told of the same send: `<AssignAll busy={busy}>`. */
const sentBeside = (node: Drawn, busy: ts.Expression, drawn: readonly Drawn[]): boolean =>
  drawn.some((each) => {
    const told = given(each, "busy");
    const sends = each.attributes.properties.some(
      (one) => ts.isJsxAttribute(one) && nodesIn(one).some(ts.isVoidExpression),
    );
    const holds = around(node).includes(ts.isJsxOpeningElement(each) ? each.parent : each);
    return (
      each !== node &&
      !BUTTONS.has(each.tagName.getText()) &&
      sends &&
      told !== undefined &&
      textOf(told) === textOf(busy) &&
      !holds &&
      partOf(each) === partOf(node) &&
      !drawnApart(each, node)
    );
  });

/** One state many parts of a file are handed, as `acts.busy`: said by its own name there, and never `props.busy`. */
const isHandedOn = (busy: ts.Expression): boolean =>
  ts.isPropertyAccessExpression(busy) && ts.isIdentifier(busy.expression) && busy.expression.text !== "props";

/** Every button that turns busy for a press of another: of two drawn together, or of every row of a list. */
function busyTogether(file: string, source: string): string[] {
  const nodes = parsed(file, source);
  const drawn = nodes.filter(isDrawn);
  const buttons = nodes.flatMap((node) => {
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
          (partOf(each.node) === partOf(node) || isHandedOn(busy)) &&
          !drawnApart(each.node, node),
      );
      return beside || everyRows(node, busy) || everyCall(node, busy) || sentBeside(node, busy, drawn);
    })
    .map(({ node }) => `${file} ${textOf(node.tagName)} ${textOf(given(node, "onClick") ?? node.tagName)}`);
}

/** Every panel's button told of a send and not whether it was its own: it turns busy for one chosen beside it. */
const busyForAny = (file: string, source: string): string[] =>
  parsed(file, source).flatMap((node) =>
    isDrawn(node) &&
    node.tagName.getText() === "Popover" &&
    given(node, "busy") !== undefined &&
    given(node, "settling") === undefined
      ? [`${file} ${textOf(node)}`]
      : [],
  );

const FOUND = FILES.flatMap((file) => offWhileSending(file, readFileSync(file, "utf8")));

describe("a button whose press is being sent", () => {
  it("is busy, never disabled", () => {
    const wrong = FOUND.filter(({ file, runs }) => !file.startsWith(FLOWS) && !LET_BE.includes(`${file} ${runs}`));
    expect(wrong).toEqual([]);
  });

  it("is told from one that only waits by a list with nothing stale in it", () => {
    const found = new Set(FOUND.map(({ file, runs }) => `${file} ${runs}`));
    expect(LET_BE.filter((each) => !found.has(each))).toEqual([]);
  });

  it("is left disabled by the flow builder no oftener than it was", () => {
    expect(FOUND.filter(({ file }) => file.startsWith(FLOWS))).toHaveLength(FLOWS_LEFT);
  });

  it.each([
    ["with nothing said of it", `<IconButton disabled={busy} onClick={send} />`],
    ["for a screen reader alone, which greys it too", `<Button aria-disabled={props.sending} type="submit" />`],
    ["with both", `<Button disabled={sending} busy={sending} onClick={send} />`],
    ["beside a reason of its own", `<Button disabled={reason === "" || props.saving} onClick={send} />`],
    ["by a name of the file's own", `const [ruling, once] = useOneAtATime(); <Button disabled={ruling} />`],
    ["by a name standing for it", `const off = late || checking; <Button disabled={off} onClick={send} />`],
    ["while another sends", `<Button disabled={busy && !removing} busy={removing} onClick={send} />`],
    ["while another row sends", `<Button disabled={busy !== null && busy !== id} busy={busy === id} onClick={send} />`],
    ["by the part that draws it", `<PayFooter held={codeSending || left === 0} onPay={pay} />`],
    ["by the step that draws it", `<StepFrame ready={!busy && standing !== "asked"} onAction={ask} />`],
    ["by the step it is at", `<Button disabled={step === "sending"} onClick={send} />`],
  ])("is found disabled %s", (_how, source) => {
    expect(offWhileSending("example.tsx", source)).toHaveLength(1);
  });

  it.each([
    ["busy, and off for a reason of its own", `<Button disabled={reason === ""} busy={busy} onClick={send} />`],
    ["in its own look while another sends", `<Button settling={busy && !removing} busy={removing} onClick={send} />`],
    ["off for its own reason, and never as it sends", `<Button disabled={!ready && !props.busy} onClick={send} />`],
    ["Cancel, which sends nothing", `<CancelButton disabled={busy} onClick={close} />`],
  ])("is let be when it is %s", (_how, source) => {
    expect(offWhileSending("example.tsx", source)).toEqual([]);
  });
});

/** Every sending button of the site's that neither draws a sending mark nor changes its words while it sends. */
function saysNothing(file: string, source: string): string[] {
  return parsed(file, source).flatMap((node) => {
    if (!isDrawn(node) || !BUTTONS.has(node.tagName.getText())) return [];
    const sending = given(node, "settling");
    if (sending === undefined) return [];
    // What it is given and what it holds; its own name for a screen reader alone is not seen.
    const seen = ts.isJsxOpeningElement(node) ? node.parent.children : [];
    const icon = given(node, "icon");
    const changes = [...seen, ...(icon === undefined ? [] : [icon])]
      .flatMap(nodesIn)
      .some((each) => ts.isConditionalExpression(each) && textOf(each.condition) === textOf(sending));
    return changes ? [] : [`${file} ${textOf(given(node, "onClick") ?? node.tagName)}`];
  });
}

describe("a button of the site's whose press is being sent", () => {
  const site = FILES.filter((file) => file.startsWith("site/"));

  it("says so to the eye, by its mark or its words", () => {
    expect(site.flatMap((file) => saysNothing(file, readFileSync(file, "utf8")))).toEqual([]);
  });

  it.each([
    ["the same words throughout", `<Button settling={busy} onClick={send}>{words.stop}</Button>`],
    ["a name for a screen reader alone", `<Button settling={busy} aria-label={busy ? going : go}>{words.go}</Button>`],
  ])("is found saying nothing with %s", (_how, source) => {
    expect(saysNothing("example.tsx", source)).toHaveLength(1);
  });

  it.each([
    ["its mark", `<Button settling={busy} icon={busy ? ICONS.sending : undefined}>{words.go}</Button>`],
    ["its words", `<Button settling={props.checking}>{props.checking ? words.checking : words.check}</Button>`],
    ["the library's own spinner", `<Button busy={busy} onClick={send}>{words.stop}</Button>`],
  ])("is let be with %s", (_how, source) => {
    expect(saysNothing("example.tsx", source)).toEqual([]);
  });
});

describe("a button beside one whose press is being sent", () => {
  it("is not busy with it", () => {
    const found = FILES.flatMap((file) => busyTogether(file, readFileSync(file, "utf8")));
    expect(found.filter((each) => !each.startsWith(NEVER_TOGETHER))).toEqual(ON_ONE_ROW);
    expect(found.filter((each) => each.startsWith(NEVER_TOGETHER))).toHaveLength(2);
  });

  it("is not busy with it, where it opens a panel", () => {
    expect(FILES.flatMap((file) => busyForAny(file, readFileSync(file, "utf8")))).toEqual([]);
    expect(
      busyForAny("example.tsx", `<Popover label={words} busy={props.busy !== null}>{items}</Popover>`),
    ).toHaveLength(1);
    expect(busyForAny("example.tsx", `<Popover label={words} busy={own} settling={other}>{items}</Popover>`)).toEqual(
      [],
    );
  });

  it.each([
    ["of two in one row", `<><Button busy={busy} onClick={yes} /><Button busy={busy} onClick={no} /></>`, 2],
    ["of a list", `rows.map((row) => <RowButton busy={busy} onClick={() => remove(row.id)} />)`, 1],
    ["beside a form's own", `<><Button busy={busy} onClick={again} /><ActionWithMissing busy={busy} /></>`, 2],
    [
      "drawn twice by one function",
      `const word = (one: Word) => <Button busy={busy} onClick={() => tell(one)} />; const all = <>{word("a")}{word("b")}</>`,
      1,
    ],
    [
      "told by what is spread into it",
      `const quiet = { size: "small", busy } as const; const all = <><Button {...quiet} onClick={a} /><Button {...quiet} onClick={b} /></>`,
      2,
    ],
    [
      "in two parts handed one state",
      `function Row({ acts }) { return <RowButton busy={acts.busy} onClick={acts.download} />; }
       function Foot({ acts }) { return <Button busy={acts.busy} onClick={acts.check} />; }`,
      2,
    ],
    [
      "beside a part that sends its own",
      `<><Button busy={busy} onClick={take} /><AssignAll busy={busy} onAssign={(to) => void give(to)} /></>`,
      1,
    ],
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
    [
      "stands by fields held as it sends",
      `<><Dates busy={busy} onDates={setDates} /><Button busy={busy} onClick={send} /></>`,
    ],
    [
      "is drawn twice, each by its own name",
      `const word = (one: Word) => <Button busy={busy === one} />; const all = <>{word("a")}{word("b")}</>`,
    ],
  ])("is let be where it %s", (_how, source) => {
    expect(busyTogether("example.tsx", source)).toEqual([]);
  });
});
