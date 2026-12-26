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
import { settingsPath } from "../../apps/ops/src/route.ts";
import { CLOSE } from "../../packages/ui/words.ts";
import { CALL_TIMES } from "../../src/policy/calls.ts";
import { CALL_KINDS } from "../node/apps/ops/flow-reads.ts";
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
    leaves: null,
    history: [HEARD],
    revision: GOING ?? "",
  },
  ...{
    longest: { script: 2000, name: 80 },
    calls_on: true,
  },
};
const draftOf = (words: CallWords, set = NEHA, revision = DRAFT ?? ""): CallStanding => ({
  ...live,
  ...{ new: { words, set, approved: null, revision }, standing: "draft", leaves: "heard", revision },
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
const leave = vi.fn();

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
  leave.mockClear();
  const answers = (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url, "https://ops.maneman.test");
    if (pathname === "/api/step-testers") return Promise.resolve(Response.json({ people: [NEHA.by] }));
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
const open = async (call: CallStanding | null, more: Partial<FlowPage["flow"]> = {}) => {
  kept = call;
  const kinds = { call_kinds: CALL_KINDS, retired_kinds: [], versions: [], version: null, lost: [] };
  const steps = { definition: { steps: [step] }, awaiting_yes: {}, call_hours: CALL_TIMES, ...kinds, ...more };
  const flow = { id: "after_demo", name: "After the demo", ...steps };
  const shown = { flow, editing: null, reread, choose: leave } as unknown as FlowPage;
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
const typed = () => document.querySelector<HTMLInputElement | HTMLTextAreaElement>("textarea, input");
const type = async (at: number, value: string) => {
  await act(async () => {
    pencils()[at]?.click();
    await answered();
  });
  const box = typed();
  if (box === null) throw new Error("no box");
  act(() => {
    Reflect.set(Object.getPrototypeOf(box) as object, "value", value, box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const change = async (at: number, value: string) => {
  await type(at, value);
  await press(EDITING.save);
};

describe("a call's words changed in its drawer", () => {
  it("name the words they were written over, and keep the other language and the answers", async () => {
    await open(live);
    write = takes(draft);
    await change(1, "Hi {first name}, is now good?");
    const words = { ...HEARD.words, script: { en: "Hi {{1}}, is now good?", hi: HEARD.words.script.hi } };
    expect(sent).toEqual([{ call: "PATCH /words", body: { words, revision: GOING } }]);
    expect(reread).toHaveBeenCalled();
    expect(text()).toContain(callSaid.notes.draft);
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
  });

  it("say what is wrong with them, and stay in the box", async () => {
    await open(live);
    write = () => refused("invalid_request", 400, ["script.price"]);
    await change(1, "Hi {first name}, only Rs. 500.");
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

  it("have who approved those heard now under them, and that nobody has the new ones", async () => {
    await open(draft);
    expect(text()).toContain(copy.notApproved);
    await press(copy.versions.now);
    expect(text()).not.toContain(copy.notApproved);
    expect(text()).toContain(copy.by("Neha Kapoor", NEHA.at));
    await press(copy.versions.new);
    expect(text()).toContain(copy.notApproved);
  });

  it("are not offered to be discarded where that leaves nothing", async () => {
    const came = { words: HEARD.words, approved: null, revision: null };
    await open({ ...draft, going: came, history: [], leaves: null });
    expect(buttonsOf(copy.discard.button)).toEqual([]);
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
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

describe("what is typed in a call's drawer and not saved", () => {
  // The pencils in their order: the kind, the words, how late, the tries.
  const BOXES = [
    ["the words", 1, "Hi {first name}, half a sentence", "The English you typed isn’t saved."],
    ["the tries", 3, "2", "The change to the tries you typed isn’t saved."],
  ] as const;

  it.each(BOXES)("is asked about once before the drawer is left: %s", async (_, at, value, asks) => {
    await open(draft);
    await type(at, value);
    await press(CLOSE);
    expect(leave).not.toHaveBeenCalled();
    expect(text()).toContain(asks);
    await press(copy.unsaved.no);
    expect(typed()?.value).toBe(value);
    await press(copy.approve.title);
    expect(buttonsOf(copy.approve.both)).toEqual([]);
    await press(copy.unsaved.yes);
    expect(buttonsOf(copy.approve.both)).toHaveLength(1);
  });

  it.each(BOXES)("is asked about before Escape puts it back: %s", async (_, at, value, asks) => {
    await open(draft);
    await type(at, value);
    await act(async () => {
      typed()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      await answered();
    });
    expect(text()).toContain(asks);
    expect(typed()?.value).toBe(value);
    await press(copy.unsaved.yes);
    expect(typed()).toBeNull();
    expect(leave).not.toHaveBeenCalled();
  });

  it("is asked about by name where there are two", async () => {
    await open(draft);
    await type(3, "2");
    await type(1, "Hi {first name}, half a sentence");
    await press(CLOSE);
    expect(text()).toContain("The English and change to the tries you typed aren’t saved.");
  });

  it("is asked about before a test takes the drawer's place", async () => {
    await open(live);
    await type(1, "Hi {first name}, half a sentence");
    await press(copy.test.title);
    expect(text()).toContain("The English you typed isn’t saved.");
    await press(copy.unsaved.yes);
    expect(text()).toContain(copy.test.to);
  });

  it.each(BOXES)("stays in its box as the words heard now are read: %s", async (_, at, value) => {
    await open(draft);
    await type(at, value);
    await press(copy.versions.now);
    expect(typed()?.closest("[hidden]")).not.toBeNull();
    await press(copy.versions.new);
    expect(typed()?.value).toBe(value);
    expect(typed()?.closest("[hidden]")).toBeNull();
  });

  it("is kept in its box where somebody changed the words first, and saved over theirs", async () => {
    await open(draft);
    kept = draftOf(saying("Hi {{1}}, who changed this?", NEXT.script.hi), KARAN, LATER);
    write = () => refused("superseded", 409);
    await change(1, "Hi {first name}, mine.");
    expect(text()).toContain(copy.errors.superseded);
    expect(typed()?.value).toBe("Hi {first name}, mine.");
    write = takes(draft);
    await press(EDITING.save);
    expect(sent[1]?.body).toMatchObject({ revision: LATER, words: { script: { en: "Hi {{1}}, mine." } } });
  });
});

describe("a call's new words approved", () => {
  it("say over the words that somebody else approved them first, the approval closed", async () => {
    await open(draft);
    await press(copy.approve.title);
    kept = approved;
    write = () => refused("superseded", 409);
    await press(copy.approve.both);
    expect(buttonsOf(copy.approve.both)).toEqual([]);
    expect(text()).toContain(copy.approve.approved);
  });

  it("say over the words that somebody else discarded them first", async () => {
    await open(draft);
    await press(copy.approve.title);
    kept = live;
    write = () => refused("superseded", 409);
    await press(copy.approve.both);
    expect(text()).toContain(copy.approve.discarded);
  });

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
    expect(text()).toContain("Up to a day later");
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

  it("discard the new ones over approved ones, which stay, though nobody approved those heard now", async () => {
    await open({ ...draft, going: { words: HEARD.words, approved: null, revision: null }, leaves: "waiting" });
    write = takes(approved);
    await press(copy.discard.button);
    expect(text()).toContain(callSaid.discard.bodyWaiting);
    await press(copy.discard.button);
    expect(sent).toEqual([{ call: "POST /words/give-up", body: { revision: DRAFT } }]);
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
    await open({ ...draft, going: null, history: [], leaves: null });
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

describe("the words a call has had", () => {
  const history = [HEARD, { ...BEFORE, words: { ...BEFORE.words, tries: 2 } }];

  it("tell what else going back would change, in English under either language", async () => {
    await open({ ...live, history });
    await press(copy.languages.hi);
    const versions = [...document.querySelectorAll("ol li")].filter((each) => each.textContent.includes("Tries: "));
    expect(versions.map((each) => each.querySelector("[lang=hi]")?.textContent)).toEqual([
      "नमस्ते {first name}, बात करें?",
      "नमस्ते {first name}।",
    ]);
    // A line clear of the script, or it reads as said to the client.
    expect(versions[0]?.textContent).toContain("\n\nTries: 3 at most, 2 hours apart");
    expect(versions[1]?.textContent).toContain("Tries: 2 at most, 2 hours apart");
  });

  it.each(["flow", "draft"] as const)("say over the words why the %s kept them from going back", async (field) => {
    await open({ ...live, history });
    write = () => refused("invalid_request", 400, [field]);
    await press(
      [...document.querySelectorAll("button")].find((each) => each.ariaLabel?.startsWith("Use"))?.ariaLabel ?? "",
    );
    await press(copy.history.yes);
    const told = [...document.querySelectorAll("[role=alert]")].filter(
      (each) => each.textContent === callSaid.errors[field],
    );
    const words = [...document.querySelectorAll("[lang=en]")][0];
    expect(told).toHaveLength(1);
    expect(told[0]?.compareDocumentPosition(words as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("while something is sent", () => {
  it("nothing else is changed, as the words it would be kept with are changing", async () => {
    await open(draft);
    let answer: (response: Response) => void = () => undefined;
    write = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }) as unknown as Response;
    await press(copy.discard.button);
    await press(copy.discard.button);
    const areWaiting = () => new Set(pencils().map((each) => each.disabled || each.ariaDisabled === "true"));
    expect(areWaiting()).toEqual(new Set([true]));
    await act(async () => {
      answer(takes(live)());
      await answered();
    });
    expect(areWaiting()).toEqual(new Set([false]));
  });
});

describe("a call's kind in its drawer", () => {
  const ofKind = (words: CallWords, call_kind: string): CallWords => ({
    ...words,
    ...{ call_kind, asks: CALL_KINDS.find(({ id }) => id === call_kind)?.finds ?? [] },
  });
  const heard = { ...HEARD, words: ofKind(HEARD.words, "demo") };
  const demo: CallStanding = { ...live, going: { ...heard, revision: GOING ?? "" }, history: [heard] };
  const service: CallStanding = {
    ...demo,
    ...{ standing: "draft", leaves: "heard", revision: DRAFT ?? "" },
    new: { words: ofKind(HEARD.words, "service"), set: NEHA, approved: null, revision: DRAFT ?? "" },
  };
  const choose = async (kind: string) => {
    await act(async () => {
      pencils()[0]?.click();
      await answered();
    });
    const box = document.querySelector("select");
    act(() => {
      if (box !== null) Reflect.set(HTMLSelectElement.prototype, "value", kind, box);
      box?.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await press(EDITING.save);
  };

  it("is asked for where there is none, and is not saved as none", async () => {
    await open(live);
    expect(text()).toContain(callSaid.kind.notes.none);
    expect(text()).toContain(callSaid.kind.none);
    expect(text()).not.toContain(callSaid.told);
    await choose("");
    expect(text()).toContain(callSaid.errors.kind);
    expect(sent).toEqual([]);
  });

  it("says none is approved yet, with the way to where one is", async () => {
    await open(live, { call_kinds: [] });
    const said = document.querySelector("[role=status]");
    expect(said?.textContent).toContain(callSaid.kind.unapproved);
    expect(said?.querySelector("a")?.getAttribute("href")).toBe(settingsPath("kinds-of-call"));
  });

  it("has what comes with one just saved read out, from a place that was there before", async () => {
    await open(demo);
    const status = document.querySelector("[role=status]");
    expect(status?.textContent).toBe("");
    write = takes(service);
    await choose("service");
    expect(document.querySelector("[role=status]")).toBe(status);
    expect(status?.textContent).toContain("Service due is getting ready.");
  });

  it("is kept with the words as they stand, which are then to approve again", async () => {
    await open(demo);
    write = takes(service);
    await choose("service");
    const words = { ...heard.words, call_kind: "service" };
    expect(sent).toEqual([{ call: "PATCH /words", body: { words, revision: GOING } }]);
    expect(reread).toHaveBeenCalled();
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
  });

  it("is not sent where the same one is chosen", async () => {
    await open(demo);
    await choose("demo");
    expect(sent).toEqual([]);
  });

  it("brings its answers and what it is told, neither of them changed here", async () => {
    await open(demo);
    for (const words of ["What holds them back", "Time, Family", "First name, Area"]) expect(text()).toContain(words);
    // The kind, the words, how late and the tries.
    expect(pencils()).toHaveLength(4);
    expect(text()).not.toContain(callSaid.finds.isNew);
  });

  it("is that of the version shown", async () => {
    await open(service);
    const shown = () => [...document.querySelectorAll("a, dt")].filter((each) => each.closest("[hidden]") === null);
    const names = () => shown().map((each) => each.textContent.trim());
    expect(names()).toContain("Service due");
    expect(names()).not.toContain("Wants a demo");
    await press(copy.versions.now);
    expect(names()).toContain("Demo booking");
    expect(names()).not.toContain("Service due");
    expect(names()).toContain("Wants a demo");
  });

  it("is read again as its words are approved, over the one before", async () => {
    await open(service);
    await press(copy.approve.title);
    expect(text()).toContain(callSaid.kind.label);
    expect(text()).toContain("Service due");
    expect(text()).toContain("Demo booking");
  });

  it.each([
    [["call_kind.gone"], callSaid.errors.gone],
    [["en.price"], callSaid.errors.price],
  ])("says why it was refused, by %s", async (fields, words) => {
    await open(demo);
    write = () => refused("invalid_request", 400, fields);
    await choose("service");
    expect(text()).toContain(words);
    expect(document.querySelector("select")?.value).toBe("service");
  });

  it("only reads where the flow is locked, and asks nothing of whoever may not change it", async () => {
    await open({ ...live, locked: true });
    expect(pencils()).toHaveLength(0);
    expect(text()).toContain(callSaid.kind.none);
    expect(text()).not.toContain(callSaid.kind.notes.none);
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

  it("is closed where the words are others by now, which stand there with why said over them", async () => {
    await open(live);
    await press(copy.test.title);
    const who = document.querySelector("select");
    if (who === null) throw new Error("nobody to choose");
    act(() => {
      who.value = NEHA.by;
      who.dispatchEvent(new Event("change", { bubbles: true }));
    });
    kept = draft;
    write = () => refused("superseded", 409);
    await press(copy.test.send);
    expect(text()).toContain(copy.test.moved);
    expect(text()).toContain(callSaid.notes.draft);
    expect(buttonsOf(copy.test.send)).toEqual([]);
  });

  it("is left out while calls are off, which the drawer says", async () => {
    await open({ ...live, calls_on: false });
    expect(text()).toContain(callSaid.off);
    expect(buttonsOf(copy.test.title)).toEqual([]);
  });
});
