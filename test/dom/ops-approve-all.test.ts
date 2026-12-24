// Several messages' new words approved together from Check and publish (apps/ops/src/flows/ApproveAll.tsx), against the
// API's own contract. Every word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { said as copy } from "../../apps/ops/src/content/said.ts";
import { ApproveAll } from "../../apps/ops/src/flows/ApproveAll.tsx";
import type { FlowView } from "../../apps/ops/src/flows/flow-view.ts";
import type { MessageWords } from "../../apps/ops/src/flows/message-said.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const [FIRST, SECOND, LATER] = [1, 2, 3].map((each) => `11111111-1111-4111-8111-00000000000${String(each)}`);
const STEPS = [
  { template: "after_demo_v1", name: "Follow-up" },
  { template: "first_nudge_v1", name: "First nudge" },
];

const words = (text: string) => ({ text, buttons: [] });
const fresh = (text: string) => ({ ...words(text), status: "draft" as const, reason: null, set: null });
const draftOf = (message: string, revision: string | undefined, text: string): MessageWords => ({
  message,
  locked: false,
  standing: "draft",
  going: { en: words("Hi, all done."), hi: words("काम हो गया।"), approved: null, revision: null },
  new: { en: fresh(text), hi: fresh("धन्यवाद।"), approved: null, went_out: null },
  history: [],
  hindi_buttons: null,
  details: [],
  revision: revision ?? null,
  longest: { text: 550, label: 25 },
  submits: true,
});

let page: HTMLDivElement;
let root: Root;
/** The messages as the server has them, and what each approval named. */
let kept: MessageWords[];
let approved: unknown[];
/** Whether the words name a time a wait denies. */
let isUntrue: boolean;
const reread = vi.fn(() => Promise.resolve());
const onClose = vi.fn();

/** Approves words named as they stand, and refuses any other, as the server does. */
function approve(message: MessageWords, body: { revision: string }): Response {
  approved.push([message.message, body.revision]);
  if (isUntrue) {
    const error = { code: "invalid_request", fields: ["text.untrue"], request_id: "r" };
    return Response.json({ error }, { status: 400 });
  }
  if (message.revision !== body.revision || message.standing !== "draft") {
    return Response.json({ error: { code: "superseded", request_id: "r" } }, { status: 409 });
  }
  const now: MessageWords = { ...message, standing: "with_whatsapp" };
  kept = kept.map((each) => (each === message ? now : each));
  return Response.json({ message: now });
}

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  reread.mockClear();
  onClose.mockClear();
  approved = [];
  isUntrue = false;
  kept = [draftOf("after_demo_v1", FIRST, "Thank you."), draftOf("first_nudge_v1", SECOND, "Still thinking?")];
  const answers = (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url, "https://ops.maneman.test");
    const message = kept.find((each) => pathname.includes(each.message));
    if (message === undefined) {
      return Promise.resolve(Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 }));
    }
    if (typeof init?.body !== "string") return Promise.resolve(Response.json({ message }));
    return Promise.resolve(approve(message, JSON.parse(init.body) as { revision: string }));
  };
  vi.stubGlobal("fetch", contractChecked("ops", answers));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  await open();
});
const open = () =>
  act(async () => {
    const flow = { name: "After the demo", version: 1, versions: [] } as unknown as FlowView;
    root.render(createElement(ApproveAll, { flow, steps: STEPS, reread, onClose }));
    await answered();
  });
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const text = () => document.body.textContent;
const press = async (name: string) => {
  const button = [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === name);
  if (button === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    button.click();
    await answered();
  });
};

describe("a flow's new words approved together", () => {
  it("are each read under their step's name, and each approved as it was read", async () => {
    for (const said of ["Follow-up", "Thank you.", "First nudge", "Still thinking?"]) expect(text()).toContain(said);
    await press(copy.approve.all);
    expect(approved).toEqual([
      ["after_demo_v1", FIRST],
      ["first_nudge_v1", SECOND],
    ]);
    expect([reread.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
  });

  it("stop at one someone changed since, which is read again before it is approved", async () => {
    kept = kept.map((each) => (each.revision === SECOND ? draftOf(each.message, LATER, "Any questions?") : each));
    await press(copy.approve.all);
    expect(onClose).not.toHaveBeenCalled();
    expect(text()).toContain(copy.approve.moved);
    expect(text()).toContain("Any questions?");
    expect(text()).not.toContain("Thank you.");
    // The one left is named, though no heading of its own stands over it.
    expect(text()).toContain("First nudge");
    expect(text()).not.toContain("After the demo");
    await press(copy.approve.both);
    expect(approved.at(-1)).toEqual(["first_nudge_v1", LATER]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("say which one somebody else approved first, those left as they were", async () => {
    kept = kept.map((each) => (each.revision === FIRST ? { ...each, standing: "with_whatsapp" } : each));
    await press(copy.approve.all);
    expect(text()).toContain(`“Follow-up”: ${copy.approve.approved}`);
    expect(text()).toContain("Still thinking?");
    expect(text()).not.toContain(copy.approve.moved);
  });

  it.each([
    ["the first was approved", true, `“Follow-up”: ${copy.approve.approved}`],
    ["the first is refused for its words", false, copy.errors.untrue],
  ])("name another changed since it was read, where %s", async (_, isGone, says) => {
    isUntrue = !isGone;
    kept = kept.map((each) => {
      if (each.revision !== FIRST) return draftOf(each.message, LATER, "Any questions?");
      return isGone ? { ...each, standing: "with_whatsapp" } : each;
    });
    await press(copy.approve.all);
    expect(text()).toContain(says);
    expect(text()).toContain(`“First nudge”: ${copy.approve.moved}`);
    expect(text()).toContain("Any questions?");
  });

  it.each([
    ["the other is still refused", "Still thinking?"],
    ["somebody else approved the other", null],
  ])("name one approved here that came back as a draft, where %s", async (_, left) => {
    // The first goes and the second is refused; then somebody changes the first.
    const second = draftOf("first_nudge_v1", LATER, "Still thinking?");
    kept = kept.map((each) => (each.revision === SECOND ? second : each));
    await press(copy.approve.all);
    expect(text()).not.toContain("Thank you.");
    isUntrue = left !== null;
    kept = [
      draftOf("after_demo_v1", LATER, "Thank you, truly."),
      left === null ? { ...second, standing: "with_whatsapp" } : second,
    ];
    await press(copy.approve.both);
    expect(text()).toContain("Thank you, truly.");
    expect(text()).toContain(`“Follow-up”: ${copy.approve.moved}`);
    if (left === null) expect(text()).toContain(`“First nudge”: ${copy.approve.approved}`);
    else expect(text()).toContain(left);
  });

  it("close at once where nothing is left to approve as they open", async () => {
    kept = kept.map((each) => ({ ...each, standing: "with_whatsapp" }));
    act(() => {
      root.render(null);
    });
    await open();
    expect([reread.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
    expect(text()).not.toContain(copy.approve.all);
  });

  it("close where somebody else approved them all first", async () => {
    kept = kept.map((each) => ({ ...each, standing: "with_whatsapp" }));
    await press(copy.approve.all);
    expect(approved).toEqual([["after_demo_v1", FIRST]]);
    expect([reread.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
  });
});
