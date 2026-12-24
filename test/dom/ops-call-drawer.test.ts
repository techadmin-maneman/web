// A call's drawer on its flow's page (apps/ops/src/flows/CallDrawer.tsx), against the API's own contract: what each
// change, approval and discarding names, and what is offered where the words stand. Everything in it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FlowStep } from "@rules/policy/flows.ts";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { said as copy } from "../../apps/ops/src/content/said.ts";
import { CallDrawer } from "../../apps/ops/src/flows/CallDrawer.tsx";
import type { CallStanding, CallWords } from "../../apps/ops/src/flows/call-said.ts";
import type { FlowPage } from "../../apps/ops/src/flows/flow-view.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const [GOING, DRAFT, LATER] = [1, 2, 3].map((each) => `11111111-1111-4111-8111-00000000000${String(each)}`);
const NEHA = { by: "neha.kapoor@maneman.test", at: "2026-12-22T05:20:00.000Z" };
const KARAN = { by: "karan.sethi@maneman.test", at: "2026-12-22T05:34:00.000Z" };

const saying = (en: string, hi: string): CallWords => ({
  script: { en, hi },
  asks: [{ key: "wants_demo", name: "Wants a demo", type: "yes_no" }],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
});
const HEARD = {
  words: saying("Hello {{1}}, a word?", "नमस्ते {{1}}, बात करें?"),
  approved: NEHA,
};
const BEFORE = { words: saying("Hello {{1}}.", "नमस्ते {{1}}।"), approved: KARAN };
const NEXT = saying("Hi {{1}}, is now good?", "नमस्ते {{1}}, अभी ठीक है?");
const live: CallStanding = {
  ...{
    locked: false,
    going: { ...HEARD, revision: GOING ?? "" },
    new: null,
    standing: null,
    history: [HEARD],
    revision: GOING ?? "",
  },
  ...{ longest: { script: 2000, name: 80 }, used_asks: [...HEARD.words.asks, { key: "answer", name: "कौन सा", type: "day" }], calls_on: true },
};
const draftOf = (words: CallWords, set = NEHA, revision = DRAFT ?? ""): CallStanding => ({
  ...live,
  ...{ new: { words, set, approved: null, revision }, standing: "draft", revision },
});
const draft = draftOf(NEXT);
const approved: CallStanding = {
  ...draft,
  ...{ new: { words: NEXT, set: NEHA, approved: KARAN, revision: DRAFT ?? "" }, standing: "approved" },
};

let page: HTMLDivElement;
let root: Root;
let sent: { call: string; body: unknown }[];
/** The call as the server has it; null where it cannot be read. */
let kept: CallStanding | null;
/** What a write comes to: the call as it leaves it, or its refusal. */
let write: () => Response;
const reread = vi.fn(() => Promise.resolve());

const refused = (code: string, status: number, fields?: string[]) =>
  Response.json({ error: { code, request_id: "r", ...(fields && { fields }) } }, { status });
const takes = (now: CallStanding) => () => {
  kept = now;
  return Response.json({ call: now });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  sent = [];
  reread.mockClear();
  const answers = (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url, "https://ops.maneman.test");
    if (pathname === "/api/whoami" || kept === null) return Promise.resolve(refused("internal_error", 500));
    if ((init?.method ?? "GET") === "GET") return Promise.resolve(Response.json({ call: kept }));
    sent.push({
      call: `${init?.method ?? ""} ${pathname.split("/ring")[1] ?? ""}`,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });
    return Promise.resolve(write());
  };
  vi.stubGlobal("fetch", contractChecked("ops", answers));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const step = {
  ...{ id: "ring", kind: "call", ...HEARD.words, hours: { from: 10, to: 19 }, if_none: "end", next: "end" },
} as unknown as Extract<FlowStep, { kind: "call" }>;
const open = async (call: CallStanding | null) => {
  kept = call;
  const flow = { id: "after_demo", name: "After the demo", definition: { steps: [step] } };
  const shown = { flow, editing: null, reread, choose: vi.fn() } as unknown as FlowPage;
  await act(async () => {
    root.render(createElement(CallDrawer, { page: shown, step, title: "First call", above: null, remove: undefined }));
    await answered();
  });
};
const text = () => document.body.textContent;
const buttonsOf = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
    (each) => each.textContent.trim() === name || each.getAttribute("aria-label") === name,
  );
const press = async (name: string) => {
  const button = buttonsOf(name).at(-1);
  if (button === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    button.click();
    await answered();
  });
};
const pencils = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].filter((each) =>
    (each.getAttribute("aria-label") ?? each.textContent).startsWith("Change"),
  );
const change = async (at: number, value: string) => {
  await act(async () => {
    pencils()[at]?.click();
    await answered();
  });
  const box = document.querySelector<HTMLInputElement | HTMLTextAreaElement>("textarea, input");
  if (box === null) throw new Error("no box");
  act(() => {
    Reflect.set(Object.getPrototypeOf(box) as object, "value", value, box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(EDITING.save);
};

describe("a call's words changed in its drawer", () => {
  it("name the words they were written over, and keep the other language and the answers", async () => {
    await open(live);
    write = takes(draft);
    await change(0, "Hi {first name}, is now good?");
    const words = { ...HEARD.words, script: { en: "Hi {{1}}, is now good?", hi: HEARD.words.script.hi } };
    expect(sent).toEqual([{ call: "PATCH /words", body: { words, revision: GOING } }]);
    expect(reread).toHaveBeenCalled();
    expect(text()).toContain(callSaid.notes.draft);
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
  });

  it("say what is wrong with them, and stay in the box", async () => {
    await open(live);
    write = () => refused("invalid_request", 400, ["script.price"]);
    await change(0, "Hi {first name}, only Rs. 500.");
    expect(text()).toContain(callSaid.errors.price);
    expect(document.querySelector("textarea")?.value).toContain("Rs. 500");
  });

  it("are the new ones alone: those heard now only read beside them", async () => {
    await open(draft);
    const offered = pencils().length;
    expect(offered).toBeGreaterThan(0);
    await press(copy.versions.now);
    expect(text()).toContain("Hello Rohit, a word?");
    expect(pencils()).toHaveLength(0);
    expect(text().split(callSaid.late.label)).toHaveLength(2);
    await press(copy.versions.new);
    expect(pencils()).toHaveLength(offered);
  });

  it("give a new answer no key that one taken out had", async () => {
    await open(live);
    write = takes(draft);
    await press(callSaid.finds.add);
    const box = document.querySelector<HTMLInputElement>("input");
    act(() => {
      if (box !== null) Reflect.set(HTMLInputElement.prototype, "value", "कौन सा दिन", box);
      box?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press(callSaid.finds.add);
    const asks = [...HEARD.words.asks, { key: "answer_2", name: "कौन सा दिन", type: "yes_no" }];
    expect(sent).toMatchObject([{ call: "PATCH /words", body: { words: { asks } } }]);
  });

  it("are not offered to be discarded for words nobody approved, which cannot be gone back to", async () => {
    const came = { words: HEARD.words, approved: null, revision: null };
    await open({ ...draft, going: came, history: [] });
    expect(buttonsOf(copy.discard.button)).toEqual([]);
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
    act(() => {
      root.render(null);
    });
    await open({ ...approved, going: came, history: [] });
    expect(buttonsOf(copy.discard.button)).toHaveLength(1);
  });

  it("offer nothing where the flow is locked", async () => {
    await open({ ...draft, locked: true });
    for (const name of [copy.approve.title, copy.discard.button, copy.test.title]) expect(buttonsOf(name)).toEqual([]);
    expect(pencils()).toHaveLength(0);
  });

  it("show the step's own rows and offer nothing where they cannot be read", async () => {
    await open(null);
    expect(text()).toContain(callSaid.tries.value(3, 2));
    expect(pencils()).toHaveLength(0);
    expect(buttonsOf(copy.test.title)).toEqual([]);
  });
});

describe("a call's new words approved", () => {
  it("in both languages at once, by the words read", async () => {
    await open(draft);
    write = takes(approved);
    await press(copy.approve.title);
    expect(text()).toContain("Hi Rohit, is now good?");
    expect(text()).toContain("नमस्ते रोहित, अभी ठीक है?");
    await press(copy.approve.both);
    expect(sent).toEqual([{ call: "POST /words/approve", body: { revision: DRAFT } }]);
    expect(text()).toContain(callSaid.notes.approved);
    expect(buttonsOf(copy.approve.title)).toEqual([]);
  });

  it("show how late the call may go now, over how late it might, where that changes", async () => {
    await open(draftOf({ ...NEXT, longest: { hours: 4 } }));
    await press(copy.approve.title);
    expect(text()).toContain("Up to 4 hours later");
    expect(text()).toContain("Until the end of that day");
  });

  it("show what they find out and the tries once, only where those change", async () => {
    await open(draft);
    await press(copy.approve.title);
    expect(text()).not.toContain(callSaid.tries.label);
    const asks: CallWords["asks"] = [{ key: "day", name: "Day that suits", type: "day" }];
    act(() => {
      root.render(null);
    });
    await open(draftOf({ ...NEXT, asks, tries: 2 }));
    await press(copy.approve.title);
    expect(text().split("Day that suits: A day")).toHaveLength(2);
    expect(text()).toContain("Wants a demo: Yes or no");
    expect(text()).toContain(callSaid.tries.value(2, 2));
    expect(text()).toContain(callSaid.tries.value(3, 2));
  });

  it("only once read again, where somebody changed them since", async () => {
    await open(draft);
    await press(copy.approve.title);
    kept = draftOf(saying(NEXT.script.en, "नमस्ते {{1}}, फिर बात करें?"), KARAN, LATER);
    write = () => refused("superseded", 409);
    await press(copy.approve.both);
    expect(text()).toContain("changed the Hindi at 11:04 am. Read it again before you approve.");
    expect(text()).toContain("फिर बात करें");
    write = takes(approved);
    await press(copy.approve.both);
    expect(sent[1]?.body).toEqual({ revision: LATER });
  });

  it("not before the Hindi is written", async () => {
    await open(draftOf(saying(NEXT.script.en, "")));
    expect(buttonsOf(copy.approve.title)).toEqual([]);
    expect(text()).toContain(copy.approve.missing);
  });
});

describe("a call's words let go", () => {
  it("discard the new ones once asked", async () => {
    await open(draft);
    write = takes(live);
    await press(copy.discard.button);
    expect(sent).toEqual([]);
    expect(text()).toContain(callSaid.discard.body);
    await press(copy.discard.button);
    expect(sent).toEqual([{ call: "POST /words/give-up", body: { revision: DRAFT } }]);
    expect(buttonsOf(copy.discard.button)).toEqual([]);
  });

  it("say so where the new ones were published first", async () => {
    await open(approved);
    kept = { ...live, going: { ...HEARD, words: NEXT, revision: DRAFT ?? "" }, revision: DRAFT ?? "" };
    write = () => refused("superseded", 409);
    await press(copy.discard.button);
    await press(copy.discard.button);
    expect(text()).toContain(callSaid.discard.late);
  });

  it("have none to discard to where nobody has heard any", async () => {
    await open({ ...draft, going: null, history: [] });
    expect(buttonsOf(copy.discard.button)).toEqual([]);
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
  });

  it("go back to the ones before, naming those heard now, once asked", async () => {
    await open({ ...live, history: [HEARD, BEFORE] });
    write = takes(live);
    const use = [...document.querySelectorAll("button")].filter((each) => each.ariaLabel?.startsWith("Use the"));
    expect(use).toHaveLength(1);
    await press(use[0]?.ariaLabel ?? "");
    expect(sent).toEqual([]);
    expect(text()).toContain(callSaid.back(false));
    await press(copy.history.yes);
    expect(sent).toEqual([{ call: "POST /words/go-back", body: { revision: GOING, going_revision: GOING } }]);
  });
});

describe("a test of a call's words", () => {
  it("is offered over words that are approved, and never over a draft", async () => {
    await open(live);
    expect(buttonsOf(copy.test.title)).toHaveLength(1);
    act(() => {
      root.render(null);
    });
    await open(draft);
    expect(buttonsOf(copy.test.title)).toEqual([]);
  });

  it("is left out while calls are off, which the drawer says", async () => {
    await open({ ...live, calls_on: false });
    expect(text()).toContain(callSaid.off);
    expect(buttonsOf(copy.test.title)).toEqual([]);
  });
});
