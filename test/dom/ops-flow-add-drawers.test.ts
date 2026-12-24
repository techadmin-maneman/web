// A new message and a new call in their drawers (apps/ops/src/flows/AddMessage.tsx, AddCall.tsx), against the API's own
// contract: the words go first, then the step that says them, and nothing typed is lost or sent twice.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { adding as copy } from "../../apps/ops/src/content/flow-add.ts";
import { editing as words } from "../../apps/ops/src/content/flow-drawers.ts";
import { AddCall } from "../../apps/ops/src/flows/AddCall.tsx";
import type { AddTo } from "../../apps/ops/src/flows/adding.ts";
import { AddMessage } from "../../apps/ops/src/flows/AddMessage.tsx";
import { editingOf, type Sent } from "../../apps/ops/src/flows/editing.ts";
import { treeOf } from "../../apps/ops/src/flows/flow-tree.ts";
import type { FlowDefinition } from "../../src/policy/flows.ts";
import { flowRead } from "../node/apps/ops/flow-reads.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const PLACE = "path:going_ahead:else";
const ID = `own_${"b2".repeat(12)}`;
const REVISION = "11111111-1111-4111-8111-000000000001";
const LATE: Sent = { ok: false, code: "superseded" };

let page: HTMLDivElement;
let root: Root;
/** The words sent, and the steps sent after them. */
let said: { path: string; body: Record<string, unknown> }[];
let steps: FlowDefinition["steps"][];
let refusal: string | null;
const send = vi.fn<(mark: string, now: FlowDefinition) => Promise<Sent>>();
const onDone = vi.fn();

function reply(path: string, body: Record<string, unknown>): Response {
  if (refusal !== null) {
    return Response.json({ error: { code: "invalid_request", request_id: "r", fields: [refusal] } }, { status: 400 });
  }
  if (path === "/api/flow-messages") {
    const own = { message: ID, name: body.name, kind: body.kind, kind_locked: false, consent: "whatsapp_visits" };
    const rest = { about_visit: true, copied_from: null, locked: false, revision: "first" };
    return Response.json({ message: { ...own, ...rest } }, { status: 201 });
  }
  const next = { words: body.words, set: null, approved: null, revision: REVISION };
  const call = { locked: false, going: null, new: next, standing: "draft", history: [], used_asks: [] };
  return Response.json({ call: { ...call, revision: REVISION, longest: { script: 1200, name: 100 }, calls_on: true } });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  [said, steps, refusal] = [[], [], null];
  onDone.mockClear();
  send.mockReset().mockImplementation((_, now) => {
    steps.push(now.steps);
    return Promise.resolve({ ok: true, body: null });
  });
  const answers = (url: string, init?: RequestInit) => {
    const { pathname: path } = new URL(url, "https://ops.maneman.test");
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
    said.push({ path, body });
    return reply(path, body);
  };
  vi.stubGlobal("fetch", contractChecked("ops", answers));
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

const open = (Form: typeof AddCall | typeof AddMessage) => {
  const flow = flowRead("after");
  const { definition } = flow;
  const version = { version: 1, definition, published_at: "2026-12-01T00:00:00Z", published_by: null };
  const versions = [{ ...version, problems: [], swapped: [] }];
  const editing = editingOf({ mark: "m", locked: false, step_locks: {}, version: 1, versions }, definition, send);
  if (editing === null) throw new Error("nothing may be changed");
  const to: AddTo = { flow, tree: treeOf(flow), editing };
  act(() => {
    root.render(createElement(Form, { to, place: PLACE, onDone }));
  });
};
type Box = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const boxOf = (label: string): Box => {
  const found = [...page.querySelectorAll("label")].find((each) => each.textContent === label);
  const box = document.getElementById(found?.htmlFor ?? "");
  if (box === null) throw new Error(`no box "${label}"`);
  return box as Box;
};
const type = (label: string, value: string) => {
  const box = boxOf(label);
  act(() => {
    Reflect.set(Object.getPrototypeOf(box) as object, "value", value, box);
    box.dispatchEvent(new Event(box instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
};
const add = () =>
  act(async () => {
    page.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
    await answered();
  });

const FORMS = [
  { kind: "call", Form: AddCall, fill: () => undefined },
  {
    kind: "message",
    Form: AddMessage,
    fill: () => {
      type(copy.kind, "visit");
    },
  },
] as const;

describe.each(FORMS)("a new $kind", ({ kind, Form, fill }) => {
  const filled = () => {
    open(Form);
    type(copy.name, "Second try");
    fill();
    type(copy.words, "Hello {first name}, is now a good time?");
  };
  /** The step sent last that the flow did not have. */
  const stepSent = () => {
    const had = new Set(flowRead("after").definition.steps.map(({ id }) => id));
    return steps.at(-1)?.find(({ id }) => !had.has(id));
  };

  it("has its words kept first, then its step, which names them", async () => {
    filled();
    await add();
    expect(said).toHaveLength(1);
    const step = stepSent();
    expect(step?.kind).toBe(kind);
    if (step?.kind === "message") expect(step.template).toBe(ID);
    if (step?.kind === "call") {
      expect(said[0]?.path).toBe(`/api/flows/after/calls/${step.id}/words`);
      expect(step).toMatchObject({ name: "Second try", script: { en: "", hi: "" }, tries: 3, hours_apart: 2 });
    }
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("keeps what was typed where its step is refused, and never sends the same words twice", async () => {
    filled();
    send.mockResolvedValueOnce(LATE);
    await add();
    expect(onDone).not.toHaveBeenCalled();
    expect(page.textContent).toContain(words.errors.superseded);
    expect(boxOf(copy.words).value).toBe("Hello {first name}, is now a good time?");
    await add();
    expect(said).toHaveLength(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("says what is wrong with its words by their box, and sends no step", async () => {
    filled();
    refusal = kind === "call" ? "en.price" : "en.text.price";
    await add();
    expect(boxOf(copy.words).getAttribute("aria-invalid")).toBe("true");
    expect(page.textContent).toContain(callSaid.errors.price);
    expect(send).not.toHaveBeenCalled();
  });

  it("goes nowhere without a name", async () => {
    open(Form);
    await add();
    expect(page.textContent).toContain(copy.missing.name);
    expect(said).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });
});
