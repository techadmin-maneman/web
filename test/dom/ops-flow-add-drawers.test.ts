// A new message and a new call in their drawers (apps/ops/src/flows/AddMessage.tsx, AddCall.tsx), against the API's own
// contract: the words go first, then the step that says them, and nothing typed is lost or sent twice.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { adding as copy } from "../../apps/ops/src/content/flow-add.ts";
import { drawers, editing as words } from "../../apps/ops/src/content/flow-drawers.ts";
import { AddCall } from "../../apps/ops/src/flows/AddCall.tsx";
import type { AddTo } from "../../apps/ops/src/flows/adding.ts";
import { AddMessage } from "../../apps/ops/src/flows/AddMessage.tsx";
import { editingOf, type Sent } from "../../apps/ops/src/flows/editing.ts";
import { messageGoes, removed } from "../../apps/ops/src/flows/flow-edit.ts";
import { treeOf } from "../../apps/ops/src/flows/flow-tree.ts";
import type { FlowDefinition } from "../../src/policy/flows.ts";
import { CALL_KINDS, flowRead } from "../node/apps/ops/flow-reads.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const PLACE = "path:going_ahead:else";
const ID = `own_${"b2".repeat(12)}`;
const REVISION = "11111111-1111-4111-8111-000000000001";

let page: HTMLDivElement;
let root: Root;
/** The words sent, and the steps sent after them. */
let said: { path: string; body: Record<string, unknown> }[];
let steps: FlowDefinition["steps"][];
let refusal: string | null;
/** The flow as the server has it, by its mark. */
let standing: { mark: string; definition: FlowDefinition };
let lost: boolean;
/** Whether the flow cannot be read again: the form then stands over it as it was. */
let unread: boolean;
/** Whether the words are kept but the answer never comes. */
let isCut: boolean;
/** The kinds a call may be of, as the flow is read. */
let kinds: typeof CALL_KINDS;
const send = vi.fn<(mark: string, now: FlowDefinition) => Promise<Sent>>();
const [onDone, onCancel] = [vi.fn(), vi.fn()];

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
  const call = { locked: false, going: null, new: next, standing: "draft", leaves: null, history: [] };
  return Response.json({ call: { ...call, revision: REVISION, longest: { script: 1200, name: 100 }, calls_on: true } });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  [said, steps, refusal] = [[], [], null];
  standing = { mark: "m1", definition: flowRead("after").definition };
  [lost, unread, isCut] = [false, false, false];
  kinds = CALL_KINDS;
  onDone.mockClear();
  // As the server does: an edit made from any mark but the flow's own is refused.
  send.mockReset().mockImplementation((mark, now) => {
    if (mark !== standing.mark) return Promise.resolve({ ok: false, code: "superseded" });
    steps.push(now.steps);
    standing = { mark: `${mark}+`, definition: now };
    return Promise.resolve(lost ? { ok: false, code: "unconfirmed" } : { ok: true, body: null });
  });
  const answers = (url: string, init?: RequestInit) => {
    const { pathname: path } = new URL(url, "https://ops.maneman.test");
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
    said.push({ path, body });
    if (isCut) throw new TypeError("Failed to fetch");
    if (path === "/api/whoami") {
      const staff = { enforced: false, listed: true, roles: [], may_call: ["GET /api/call-kinds"] };
      return Response.json({
        signed_in_as: "asha.nair@maneman.test",
        sign_out: null,
        cities: [],
        every_city: true,
        staff,
      });
    }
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

/** The form over the flow as it stands, drawn again each time that is read. */
const draw = (Form: typeof AddCall | typeof AddMessage, place: string) => {
  const { mark, definition } = standing;
  const flow = { ...flowRead("after"), definition, call_kinds: kinds };
  const version = { version: 1, definition, published_at: "2026-12-01T00:00:00Z", published_by: null };
  const versions = [{ ...version, problems: [], swapped: [] }];
  const standingNow = { made: false, mark, locked: false, step_locks: {}, version: 1, versions };
  const editing = editingOf(standingNow, definition, send);
  if (editing === null) throw new Error("nothing may be changed");
  const to: AddTo = { flow, tree: treeOf(flow), editing };
  act(() => {
    const reread = () => {
      if (!unread) draw(Form, place);
      return Promise.resolve();
    };
    root.render(createElement(Form, { to, place, onDone, onCancel, reread }));
  });
};
const open = (Form: typeof AddCall | typeof AddMessage, place = PLACE) => {
  draw(Form, place);
};
/** Someone else's edit, which lands first. */
const theirs = (definition: FlowDefinition) => {
  standing = { mark: "theirs", definition };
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
const choose = (language: string) => {
  act(() => {
    [...page.querySelectorAll("button")].find((each) => each.textContent === language)?.click();
  });
};
const add = () =>
  act(async () => {
    page.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
    await answered();
  });

const FORMS = [
  {
    kind: "call",
    Form: AddCall,
    fill: () => {
      type(callSaid.kind.label, "demo");
    },
  },
  {
    kind: "message",
    Form: AddMessage,
    fill: () => {
      type(copy.kind, "visit");
    },
  },
] as const;

describe.each(FORMS)("a new $kind", ({ kind, Form, fill }) => {
  const filled = (place = PLACE) => {
    open(Form, place);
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
      expect(step).toMatchObject({ call_kind: "demo", asks: CALL_KINDS[0]?.finds });
      expect(said[0]?.body.words).toMatchObject({ call_kind: "demo", asks: [] });
    }
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("keeps what was typed where its step is refused, and never sends the same words twice", async () => {
    filled();
    theirs(messageGoes(standing.definition, "follow_up", "any_time"));
    await add();
    expect(onDone).not.toHaveBeenCalled();
    expect(page.textContent).toContain(words.errors.add_again);
    expect(boxOf(copy.words).value).toBe("Hello {first name}, is now a good time?");
    await add();
    expect(said).toHaveLength(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    // It goes into the flow as they left it.
    expect(steps).toHaveLength(1);
    expect(steps[0]).toContainEqual(expect.objectContaining({ id: "follow_up", goes: "any_time" }));
  });

  it("asks where it goes again, once its place is out of the flow", async () => {
    filled("follow_up");
    theirs(removed(standing.definition, "follow_up"));
    await add();
    expect(boxOf(drawers.comesAfter).value).toBe("");
    // Its other boxes stay where they were.
    expect(boxOf(drawers.goes).value).not.toBe("");
    expect(boxOf(drawers.howLate).value).not.toBe("");
    await add();
    expect(page.textContent).toContain(copy.missing.place);
    expect(steps).toEqual([]);
    type(drawers.comesAfter, PLACE);
    await add();
    expect(said).toHaveLength(1);
    expect(steps).toHaveLength(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is in the flow once, where it landed and no answer came", async () => {
    filled();
    lost = true;
    await add();
    expect(onDone).not.toHaveBeenCalled();
    await add();
    expect(steps).toHaveLength(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is in the flow once, where one refused was changed and then landed with no answer", async () => {
    filled();
    theirs(messageGoes(standing.definition, "follow_up", "any_time"));
    await add();
    type(drawers.comesAfter, "follow_up");
    lost = true;
    await add();
    lost = false;
    await add();
    expect(steps).toHaveLength(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is judged by the press that landed, where one before it was lost on the way", async () => {
    filled();
    // Neither came to the flow nor was answered.
    send.mockImplementationOnce(() => Promise.resolve({ ok: false, code: "unconfirmed" }));
    await add();
    type(drawers.comesAfter, "follow_up");
    lost = true;
    await add();
    lost = false;
    type(drawers.comesAfter, PLACE);
    await add();
    expect(page.textContent).toContain(words.errors.in_flow);
    expect(onDone).not.toHaveBeenCalled();
    type(drawers.comesAfter, "follow_up");
    await add();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(steps).toHaveLength(1);
  });

  it.each([
    ["its place, the flow read after it", drawers.comesAfter, true],
    ["its place, the flow not read until a third", drawers.comesAfter, false],
    ["how late it may go, the flow read after it", drawers.howLate, true],
    ["how late it may go, the flow not read until a third", drawers.howLate, false],
  ])("is never said to be added as a press that was lost had it: %s", async (_, box, isRead) => {
    filled();
    const was = boxOf(box).value;
    // It landed, but neither its answer nor the flow after it came back.
    [lost, unread] = [true, true];
    await add();
    type(box, box === drawers.howLate ? ([...boxOf(box).querySelectorAll("option")].at(-1)?.value ?? "") : "follow_up");
    expect(boxOf(box).value).not.toBe(was);
    send.mockImplementationOnce(() => Promise.resolve({ ok: false, code: "unconfirmed" }));
    unread = !isRead;
    await add();
    [lost, unread] = [false, false];
    if (!isRead) await add();
    await add();
    expect(page.textContent).toContain(words.errors.in_flow);
    expect(onDone).not.toHaveBeenCalled();
    expect(steps).toHaveLength(1);
    type(box, was);
    await add();
    // How late a call may go is kept with its words, which the press that was lost had kept anew.
    const isKeptAnew = kind === "call" && box === drawers.howLate;
    expect(onDone).toHaveBeenCalledTimes(isKeptAnew ? 0 : 1);
    expect(steps).toHaveLength(1);
  });

  it("is never said to be added at another place that leads to the same step", async () => {
    filled("path:may_follow:0");
    [lost, unread] = [true, true];
    await add();
    type(drawers.comesAfter, "follow_up");
    send.mockImplementationOnce(() => Promise.resolve({ ok: false, code: "unconfirmed" }));
    unread = false;
    await add();
    await add();
    expect(page.textContent).toContain(words.errors.in_flow);
    expect(onDone).not.toHaveBeenCalled();
    expect(steps).toHaveLength(1);
  });

  it.each([
    ["its name", copy.name, "Third try"],
    ["its words", copy.words, "Hello, a word?"],
    ["its place", drawers.comesAfter, "follow_up"],
    ["how late it may go", drawers.howLate, null],
  ])("says it is in the flow already, where it landed and %s changed since", async (_, box, value) => {
    filled();
    lost = true;
    await add();
    lost = false;
    type(box, value ?? [...boxOf(box).querySelectorAll("option")].at(-1)?.value ?? "");
    await add();
    expect(page.textContent).toContain(words.errors.in_flow);
    expect(onDone).not.toHaveBeenCalled();
    expect(said).toHaveLength(1);
    expect(steps).toHaveLength(1);
  });

  it("says what is wrong with its words by their box, and sends no step", async () => {
    filled();
    refusal = kind === "call" ? "en.price" : "en.text.price";
    await add();
    expect(boxOf(copy.words).getAttribute("aria-invalid")).toBe("true");
    expect(page.textContent).toContain(callSaid.errors.price);
    expect(send).not.toHaveBeenCalled();
    // Of the English, so the Hindi says nothing of it.
    choose("Hindi");
    expect(boxOf(copy.words).getAttribute("aria-invalid")).not.toBe("true");
    choose("English");
    expect(boxOf(copy.words).getAttribute("aria-invalid")).toBe("true");
  });

  it("goes nowhere without a name", async () => {
    open(Form);
    await add();
    expect(page.textContent).toContain(copy.missing.name);
    expect(said).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("a new call's words", () => {
  const filled = () => {
    open(AddCall);
    type(callSaid.kind.label, "demo");
    type(copy.name, "Second try");
    type(copy.words, "Hello, is now a good time?");
  };
  const callOf = (at: number) => said[at]?.path.split("/").at(-2);

  it("changed after its step was refused, go to the same call over the ones kept", async () => {
    filled();
    theirs(messageGoes(standing.definition, "follow_up", "any_time"));
    await add();
    type(copy.words, "Hello, a word?");
    await add();
    expect(said).toHaveLength(2);
    expect(callOf(1)).toBe(callOf(0));
    expect(said.map(({ body }) => body.revision)).toEqual([null, REVISION]);
  });

  it("are said to be added only as they were last kept, where its step landed before they changed", async () => {
    filled();
    [lost, unread] = [true, true];
    await add();
    [lost, unread] = [false, false];
    type(copy.words, "Hello, a word?");
    await add();
    expect(said).toHaveLength(2);
    type(copy.words, "Hello, is now a good time?");
    await add();
    expect(page.textContent).toContain(words.errors.in_flow);
    expect(onDone).not.toHaveBeenCalled();
    type(copy.words, "Hello, a word?");
    await add();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(said).toHaveLength(2);
    expect(steps).toHaveLength(1);
  });

  it("are not said to be added where later ones may have been kept with no answer", async () => {
    filled();
    [lost, unread] = [true, true];
    await add();
    [lost, unread] = [false, false];
    type(copy.words, "Hello, a word?");
    isCut = true;
    await add();
    isCut = false;
    type(copy.words, "Hello, is now a good time?");
    // The flow is read again only once this press is refused.
    await add();
    await add();
    expect(page.textContent).toContain(words.errors.in_flow);
    expect(onDone).not.toHaveBeenCalled();
    expect(steps).toHaveLength(1);
  });

  it("go to a call of another ID once they were refused", async () => {
    filled();
    theirs(messageGoes(standing.definition, "follow_up", "any_time"));
    await add();
    type(copy.words, "Hello, a word?");
    refusal = "en.price";
    await add();
    refusal = null;
    await add();
    expect(said).toHaveLength(3);
    expect(callOf(1)).toBe(callOf(0));
    expect(callOf(2)).not.toBe(callOf(0));
    expect(said[2]?.body.revision).toBeNull();
  });
});

describe("the kind of a new call", () => {
  const fill = () => {
    type(copy.name, "Second try");
    type(copy.words, "Hello {first name}, is now a good time?");
  };

  it("is asked for with whatever else is missing, and nothing is sent", async () => {
    open(AddCall);
    await add();
    expect(page.textContent).toContain(callSaid.errors.kind);
    expect(page.textContent).toContain(copy.missing.name);
    expect([callSaid.kind.label, copy.name].map((label) => boxOf(label).getAttribute("aria-invalid"))).toEqual([
      "true",
      "true",
    ]);
    expect([said, steps]).toEqual([[], []]);
  });

  it("is read out with every other box that is missing, in the order they stand", async () => {
    open(AddCall, "");
    await add();
    const { missing } = copy;
    const heard = [...page.querySelectorAll('[role="alert"]')].map(({ textContent }) => textContent);
    expect(heard.slice(0, 3)).toEqual([callSaid.errors.kind, missing.place, missing.name]);
    expect(new Set(heard).size).toBe(heard.length);
  });

  it("is said to be approved nowhere yet, and no box is shown, where there is none", () => {
    kinds = [];
    open(AddCall);
    expect(page.textContent).toContain(callSaid.kind.unapproved);
    expect(page.querySelectorAll("input, select, textarea, form")).toHaveLength(0);
  });

  it("brings what it finds out, which nobody types", () => {
    open(AddCall);
    expect(page.textContent).not.toContain(callSaid.finds.title);
    type(callSaid.kind.label, "demo");
    for (const words of ["What holds them back", "Time, Family"]) {
      expect(page.textContent).toContain(words);
    }
    type(callSaid.kind.label, "service");
    expect(page.textContent).not.toContain("Wants a demo");
    expect(page.textContent).toContain("Day they want");
  });

  it("is asked for again where it has been retired since", async () => {
    open(AddCall);
    type(callSaid.kind.label, "demo");
    fill();
    kinds = CALL_KINDS.slice(1);
    open(AddCall);
    expect(boxOf(callSaid.kind.label).value).toBe("");
    await add();
    expect(page.textContent).toContain(callSaid.errors.kind);
    expect(said).toEqual([]);
  });

  it("is said to be gone in its own box where the server finds it so", async () => {
    open(AddCall);
    type(callSaid.kind.label, "demo");
    fill();
    refusal = "call_kind.gone";
    await add();
    expect(page.textContent).toContain(callSaid.errors.gone);
    expect(boxOf(callSaid.kind.label).getAttribute("aria-invalid")).toBe("true");
    expect(steps).toEqual([]);
  });
});
