// The time of day a wait in days ends, in its drawer (apps/ops/src/flows/WaitRows.tsx): set, taken off, and refused where
// it is in the night; a call's results offered to the branch after it (BranchRows.tsx).

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editing as words } from "../../apps/ops/src/content/flow-drawers.ts";
import { BranchRows } from "../../apps/ops/src/flows/BranchRows.tsx";
import { editingOf, type Sent } from "../../apps/ops/src/flows/editing.ts";
import { treeOf } from "../../apps/ops/src/flows/flow-tree.ts";
import type { FlowPage } from "../../apps/ops/src/flows/flow-view.ts";
import { WaitRows } from "../../apps/ops/src/flows/WaitRows.tsx";
import type { FlowDefinition, FlowStep } from "../../src/policy/flows.ts";
import { flowRead } from "../node/apps/ops/flow-reads.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;

let page: HTMLDivElement;
let root: Root;
const send = vi.fn<(mark: string, now: FlowDefinition) => Promise<Sent>>();
const AFTER = flowRead("after");
const WAIT = AFTER.definition.steps.find(
  (step): step is Of<"wait"> => step.kind === "wait" && "by" in step.until && "days" in step.until.by,
);
if (WAIT === undefined) throw new Error("no wait in days");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  send.mockReset().mockResolvedValue({ ok: true, body: null });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

function open(definition: FlowDefinition, id: string, mayChange = true) {
  const flow = { ...AFTER, definition, waiting: {}, in_it: null };
  const versions = [
    { version: 1, definition, published_at: "2026-12-01T00:00:00Z", published_by: null, problems: [], swapped: [] },
  ];
  const kept = { made: false, mark: "m", locked: false, step_locks: {}, version: 1, versions };
  const editing = mayChange ? editingOf(kept, definition, send) : null;
  const shown = { flow, tree: treeOf(flow), editing, choose: vi.fn(), add: vi.fn() } as unknown as FlowPage;
  const step = definition.steps.find((each) => each.id === id);
  act(() => {
    if (step?.kind === "wait") root.render(createElement(WaitRows, { page: shown, step }));
    if (step?.kind === "branch") root.render(createElement(BranchRows, { page: shown, step }));
  });
}
const withAt = (at: string): FlowDefinition => ({
  ...AFTER.definition,
  steps: AFTER.definition.steps.map((step) =>
    step.id === WAIT.id && step.kind === "wait" && "by" in step.until
      ? { ...step, until: { ...step.until, at } }
      : step,
  ),
});
const press = async (name: string) => {
  const button = [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
  if (button === undefined) throw new Error(`no button "${name}": ${page.innerHTML.slice(0, 3000)}`);
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
};
const type = (value: string) => {
  const box = document.querySelector("input");
  if (box === null) throw new Error("no box");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const sentAt = (): unknown => {
  const step = send.mock.calls.at(-1)?.[1].steps.find(({ id }) => id === WAIT.id);
  return step?.kind === "wait" && "by" in step.until ? step.until.at : "not sent";
};

describe("the time of day a wait in days ends", () => {
  it("is set from its row", async () => {
    open(AFTER.definition, WAIT.id);
    expect(page.textContent).toContain("TimeNot set");
    await press("Change Time");
    type("10 am");
    await press("Save");
    expect(sentAt()).toBe("10:00");
  });

  it("is taken off again", async () => {
    open(withAt("10:00"), WAIT.id);
    expect(page.textContent).toContain("TimeFrom 10 am");
    await press("Change Time");
    type("");
    await press("Save");
    expect(sentAt()).toBeUndefined();
  });

  it("is refused in the night, beside its box, and nothing is sent", async () => {
    open(AFTER.definition, WAIT.id);
    await press("Change Time");
    type("9:15 pm");
    await press("Save");
    expect(document.body.textContent).toContain("Choose a time from 9:00 am to 9:00 pm.");
    expect(document.querySelector("input")?.value).toBe("9:15 pm");
    expect(send).not.toHaveBeenCalled();
  });

  it("is read by view only, with no control, and left out while there is none", () => {
    open(withAt("10:00"), WAIT.id, false);
    expect(page.textContent).toContain("TimeFrom 10 am");
    expect(page.querySelectorAll("button, input, select")).toHaveLength(0);
    open(AFTER.definition, WAIT.id, false);
    expect(page.textContent).not.toContain("Time");
  });
});

describe("a branch after a message", () => {
  it("offers how the message went", async () => {
    const branch = AFTER.definition.steps.findLast(({ kind }) => kind === "branch");
    open(AFTER.definition, branch?.id ?? "");
    await press(words.add.condition);
    const [asks] = page.querySelectorAll("select");
    const offered = [...(asks?.options ?? [])].map(({ text }) => text);
    expect(offered.some((each) => each.endsWith("They replied"))).toBe(true);
    expect(offered.some((each) => each.endsWith("didn’t go"))).toBe(true);
  });
});
