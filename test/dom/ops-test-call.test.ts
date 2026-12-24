// "Send a test" of a call's words (apps/ops/src/flows/TestCall.tsx), against the API's own contract: whom it rings and in
// which words, how its end is waited for, and what is said where it was not placed. Everybody in it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { said as copy } from "../../apps/ops/src/content/said.ts";
import type { CallStanding, CallWords } from "../../apps/ops/src/flows/call-said.ts";
import { TestCall } from "../../apps/ops/src/flows/TestCall.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const [GOING = "", NEW = ""] = [1, 2].map((each) => `11111111-1111-4111-8111-00000000000${String(each)}`);
const NEHA = "neha.kapoor@maneman.test";
const BY = { by: NEHA, at: "2026-12-22T05:20:00.000Z" };
const saying = (hi: string): CallWords => ({
  ...{ script: { en: "Hello {{1}}.", hi }, asks: [], tries: 3, hours_apart: 2, longest: { days: 1 } },
});
const past = { words: saying("नमस्ते {{1}}।"), approved: BY };
const heard = { ...past, revision: GOING };
const live: CallStanding = {
  ...{ locked: false, going: heard, new: null, standing: null, leaves: null, history: [past], revision: GOING },
  ...{ longest: { script: 2000, name: 80 }, used_asks: [], calls_on: true },
};
const ENDED = {
  ...{ state: "ended", result: "done", seconds: 42, note: "Asked for a demo.", found: [] },
  transcript: [{ who: "person", said: "Yes, speaking." }],
};

let page: HTMLDivElement;
let root: Root;
let sent: unknown[];
let testers: string[];
/** What placing it comes to, and each reading of it after that; the last answers for the rest. */
let placed: () => Response;
let readings: (() => Response)[];
let read: string[];
const onClose = vi.fn();
const onMoved = vi.fn(() => Promise.resolve());

const refused = (code: string, status: number, fields?: string[]) =>
  Response.json({ error: { code, request_id: "r", ...(fields && { fields }) } }, { status });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  [sent, read, testers] = [[], [], [NEHA]];
  placed = () => Response.json({ state: "calling", call: "test-call-1" });
  readings = [() => Response.json({ state: "calling" }), () => Response.json(ENDED)];
  onClose.mockClear();
  const answers = (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url, "https://ops.maneman.test");
    if (pathname === "/api/whoami") return Promise.resolve(refused("internal_error", 500));
    if (pathname === "/api/step-testers") return Promise.resolve(Response.json({ people: testers }));
    if (typeof init?.body === "string") {
      sent.push(JSON.parse(init.body));
      return Promise.resolve(placed());
    }
    read.push(pathname.split("/test/")[1] ?? "");
    const reading = readings.length > 1 ? readings.shift() : readings[0];
    return Promise.resolve(reading?.() ?? refused("internal_error", 500));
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const open = async (call: CallStanding = live) => {
  const at = { id: "after_demo", step: "ring" };
  act(() => {
    root.render(createElement(TestCall, { at, name: "First call", call, onMoved, onClose }));
  });
  await pass(1);
};
const text = () => document.body.textContent;
const buttonsOf = (name: string) =>
  [...document.querySelectorAll("button")].filter((each) => each.textContent.trim() === name);
const press = async (name: string) => {
  const button = buttonsOf(name).at(-1);
  if (button === undefined) throw new Error(`no button "${name}"`);
  act(() => {
    button.click();
  });
  await pass(1);
};
const choose = (at: number, value: string) => {
  const box = document.querySelectorAll("select")[at];
  if (box === undefined) throw new Error("no select");
  act(() => {
    box.value = value;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
};
const send = async () => {
  choose(0, NEHA);
  await press(copy.test.send);
};

describe("a test of a call's words", () => {
  it("rings the one chosen in the words read, never by a number, and tells how it ended", async () => {
    await open();
    await press(copy.test.send);
    expect(text()).toContain(copy.test.missing);
    expect(sent).toEqual([]);
    choose(1, "hi");
    await send();
    expect(sent).toEqual([{ to: NEHA, language: "hi", revision: GOING }]);
    expect(text()).toContain(callSaid.test.calling("Neha"));
    // Another chosen now would be named as the one being called.
    for (const box of document.querySelectorAll("select")) expect(box.disabled).toBe(true);
    await pass(3000);
    expect(text()).toContain(callSaid.test.calling("Neha"));
    await pass(3000);
    expect(read).toEqual(["test-call-1", "test-call-1"]);
    expect(text()).toContain("Asked for a demo.");
    expect(text()).toContain("Yes, speaking.");
    // Told to a screen reader too, as nothing was pressed for it to come.
    expect(document.querySelector("[role=status]")?.textContent).toBe("Spoke to them");
    await press(callSaid.test.again);
    expect(buttonsOf(copy.test.send)).toHaveLength(1);
    expect(text()).not.toContain("Asked for a demo.");
  });

  it("is made in the new words once they are approved", async () => {
    const next = { ...heard, set: BY, revision: NEW };
    await open({ ...live, new: next, standing: "approved", revision: NEW });
    await send();
    expect(sent).toEqual([{ to: NEHA, language: "en", revision: NEW }]);
  });

  it("offers only a language the words are written in", async () => {
    await open({ ...live, going: { ...heard, words: saying("") } });
    const [, language] = document.querySelectorAll("select");
    expect([...(language?.options ?? [])].map(({ value }) => value).filter(Boolean)).toEqual(["en"]);
  });

  it("asks again where a reading fails, and is told as not confirmed once it is asked no more", async () => {
    readings = [() => refused("internal_error", 500), () => Response.json({ state: "calling" })];
    await open();
    await send();
    await pass(9 * 60_000);
    expect(text()).toContain(callSaid.test.calling("Neha"));
    await pass(2 * 60_000);
    expect(text()).toContain("Not confirmed");
    const asked = read.length;
    await pass(60_000);
    expect(read).toHaveLength(asked);
  });

  it("is asked after no more once its drawer has gone", async () => {
    readings = [() => Response.json({ state: "calling" })];
    await open();
    await send();
    await pass(3000);
    act(() => {
      root.render(null);
    });
    await pass(30_000);
    expect(read).toHaveLength(1);
  });

  it.each([
    ["not_placed", "Couldn’t connect"],
    ["not_known", "Not confirmed"],
  ])("says at once where it is %s, and reads nothing back", async (state, words) => {
    placed = () => Response.json({ state, call: null });
    await open();
    await send();
    expect(text()).toContain(words);
    await pass(10_000);
    expect(read).toEqual([]);
  });

  it.each([
    ["not_ready", 409, undefined, callSaid.test.errors("Neha").not_ready],
    ["number_in_use", 409, undefined, callSaid.test.errors("Neha").number_in_use],
    ["unavailable", 503, undefined, callSaid.test.errors("Neha").unavailable],
    ["invalid_request", 400, ["to"], callSaid.test.errors("Neha").to],
  ])("says why it was refused: %s", async (code, status, fields, words) => {
    placed = () => refused(code, status, fields);
    await open();
    await send();
    expect(text()).toContain(words);
    expect(buttonsOf(copy.test.send)).toHaveLength(1);
  });

  it("has the words read again where they are others by now", async () => {
    placed = () => refused("superseded", 409);
    await open();
    await send();
    expect(onMoved).toHaveBeenCalledOnce();
  });

  it("has nobody to ring while nobody on the team has a mobile", async () => {
    testers = [];
    await open();
    expect(text()).toContain(copy.test.nobody);
    expect(buttonsOf(copy.test.send)).toEqual([]);
  });
});
