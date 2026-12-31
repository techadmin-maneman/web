// The sheet a mobile number is changed in (apps/app/src/profile/NumberSheet.tsx), against an API whose change can be
// begun, withdrawn or decided elsewhere, and whose answers can be lost. Every number is made up, masked as the API has it.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NumberChange, Profile } from "../../apps/app/src/api.ts";
import { booking, login, profile } from "../../apps/app/src/content.ts";
import { NumberChangeCard } from "../../apps/app/src/profile/NumberChangeCard.tsx";
import { readAndDraw } from "../../apps/app/src/profile/useProfile.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const copy = profile.change;
const calls = vi.hoisted(() => ({
  ...{ startNumberChange: vi.fn(), verifyNumberChange: vi.fn(), profile: vi.fn(), withdrawNumberChange: vi.fn() },
}));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
const said = vi.hoisted((): { words: string; undo?: unknown }[] => []);
vi.mock("@maneman/ui/say", async (original) => ({
  ...(await original<typeof import("@maneman/ui/say")>()),
  say: (one: (typeof said)[number]) => said.push(one),
}));

const LOST = { ok: false, status: 0, code: "offline" } as const;
const changeOf = (nth: number, over: Partial<NumberChange> = {}): NumberChange => ({
  ...{ request_id: `c${String(nth)}`, state: "verifying", new_mobile: `+91 98xxx x000${String(nth)}` },
  ...{ old_verified: false, new_verified: false, asked_here: true, ...over },
});

/** The change the API holds, how many were begun, and whether it can be read. */
let held: NumberChange | null;
let decided: Profile["number_change_decided"];
let begun: number;
let reads: boolean;
let page: HTMLElement;
let root: Root;

const Page = () => {
  const [now, setNow] = useState({ number_change: held, number_change_decided: decided } as Profile);
  return createElement(NumberChangeCard, {
    ...{ mobile: "+91 98xxx x4417", change: now.number_change, decided: now.number_change_decided },
    read: () => readAndDraw(setNow),
    onWithdrawn: () => {
      setNow((was) => ({ ...was, number_change: null }));
    },
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  [held, decided, begun, reads] = [null, null, 0, true];
  said.length = 0;
  calls.profile
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve(reads ? { ok: true, body: { number_change: held, number_change_decided: decided } } : LOST),
    );
  calls.startNumberChange.mockReset().mockImplementation(() => {
    held = changeOf((begun += 1));
    return Promise.resolve({ ok: true, body: { request_id: held.request_id, expires_in_s: 600 } });
  });
  calls.verifyNumberChange.mockReset();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  page.remove();
  await historySettled();
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 5)));
async function opens(name: string) {
  act(() => {
    root.render(createElement(Page));
  });
  await press(name);
}
const sheet = () => page.querySelector("dialog");
async function press(name: string) {
  const found = [...page.querySelectorAll("button")]
    .filter((each) => (each.getAttribute("aria-label") ?? each.textContent).startsWith(name))
    .at(-1);
  if (found === undefined) throw new Error(`no button says ${name}`);
  act(() => {
    // As a browser's own press does.
    found.focus();
    found.click();
  });
  await settle();
}
const boxes = () => [...(sheet()?.querySelectorAll("input") ?? [])];
function types(nth: number, words: string) {
  const box = boxes()[nth];
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", words, box);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const says = (words: string) => sheet()?.textContent.includes(words) ?? false;
const lost = (then: () => void) => () => {
  then();
  return Promise.resolve(LOST);
};

it("asks for the number, then a code to each, and closes on the card once both are proven", async () => {
  await opens(copy.start);
  types(0, "98000");
  await press(copy.start);
  expect([says(copy.invalid), begun, document.activeElement === boxes()[0]]).toEqual([true, 0, true]);
  types(0, "9800000001");
  await press(copy.start);
  expect(says(copy.newCode("+91 98xxx x0001"))).toBe(true);
  types(0, "111111");
  types(1, "222222");
  calls.verifyNumberChange.mockImplementation((_, which: "old" | "new") => {
    held = changeOf(1, { old_verified: true, ...(which === "new" && { state: "awaiting_ops", new_verified: true }) });
    return Promise.resolve({ ok: true, body: { attempts_left: null } });
  });
  await press(copy.check);
  expect([sheet(), page.textContent.includes(copy.waiting("+91 98xxx x0001"))]).toEqual([null, true]);
});

it("is one sheet, whose steps come and go in it with the keyboard on their first box", async () => {
  await opens(copy.start);
  const opened = sheet();
  const isOn = (nth: number) => document.activeElement === boxes()[nth];
  types(0, "9800000001");
  await press(copy.start);
  expect([says(copy.oldCode), sheet() === opened, isOn(0)]).toEqual([true, true, true]);
  // Another begun elsewhere takes its place in it too.
  held = changeOf(2);
  types(0, "111111");
  calls.verifyNumberChange.mockResolvedValue({ ok: false, status: 410, code: "code_expired" });
  await press(copy.check);
  expect([says(copy.newCode("+91 98xxx x0002")), sheet() === opened, isOn(0)]).toEqual([true, true, true]);
  await press("Back");
  expect([boxes().map((box) => box.value), sheet() === opened, isOn(0)]).toEqual([[""], true, true]);
});

it("a code that no longer works says so, and Back sends new ones", async () => {
  held = changeOf((begun = 1));
  await opens(copy.check);
  types(0, "111111");
  calls.verifyNumberChange.mockResolvedValue({ ok: false, status: 410, code: "code_expired" });
  await press(copy.check);
  expect(says(login.code.expired)).toBe(true);
  await press("Back");
  types(0, "9800000001");
  await press(copy.start);
  expect([begun, says(copy.newCode("+91 98xxx x0002")), says(login.code.expired)]).toEqual([2, true, false]);
});

it("a change begun in another window is drawn, its boxes empty, and a code goes only for the one it was typed for", async () => {
  held = changeOf(1);
  await opens(copy.check);
  types(0, "111111");
  calls.verifyNumberChange.mockImplementation(() => {
    held = changeOf(2);
    return Promise.resolve({ ok: false, status: 410, code: "code_expired" });
  });
  await press(copy.check);
  expect([says(copy.newCode("+91 98xxx x0002")), boxes().map((box) => box.value)]).toEqual([true, ["", ""]]);
  expect(calls.verifyNumberChange.mock.calls.map(([id]) => id as string)).toEqual(["c1"]);
});

it("codes that are right, and what stands not read, says that it could not be checked, of that step alone", async () => {
  held = changeOf((begun = 1));
  await opens(copy.check);
  types(0, "111111");
  types(1, "222222");
  calls.verifyNumberChange.mockResolvedValue({ ok: true, body: { attempts_left: null } });
  reads = false;
  await press(copy.check);
  expect(says(booking.notChecked)).toBe(true);
  await press("Back");
  expect(says(booking.notChecked)).toBe(false);
});

it("a change taken back goes from the card at once, though what stands cannot be read", async () => {
  held = changeOf((begun = 1));
  calls.withdrawNumberChange.mockReset().mockResolvedValue({ ok: true });
  act(() => {
    root.render(createElement(Page));
  });
  reads = false;
  await press(copy.withdraw);
  expect([page.textContent.includes(copy.oldCode), said.map((one) => one.words)]).toEqual([false, [copy.withdrawn]]);
});

it("closes on the card where the change was withdrawn or decided meanwhile", async () => {
  held = changeOf(1);
  await opens(copy.check);
  types(0, "111111");
  calls.verifyNumberChange.mockImplementation(lost(() => (held = null)));
  await press(copy.check);
  expect(sheet()).toBeNull();
});

it.each([
  ["kept, goes on to its codes", true, null],
  ["not kept, says that it did not go", false, copy.failed],
])("a number sent with its answer lost, %s", async (_, isKept, words) => {
  held = changeOf(7, { old_verified: true });
  await opens(copy.check);
  await press("Back");
  types(0, "9800000001");
  calls.startNumberChange.mockImplementation(lost(() => (held = isKept ? changeOf(8) : held)));
  await press(copy.start);
  expect(says(words ?? copy.newCode("+91 98xxx x0008"))).toBe(true);
});

it("a number sent, and nobody can say: the next press looks before it sends again", async () => {
  await opens(copy.start);
  types(0, "9800000001");
  calls.startNumberChange.mockImplementation(lost(() => (held = changeOf(1))));
  reads = false;
  await press(copy.start);
  expect(says(booking.notChecked)).toBe(true);
  reads = true;
  await press(copy.start);
  expect([calls.startNumberChange.mock.calls.length, says(copy.newCode("+91 98xxx x0001"))]).toEqual([1, true]);
});

it("a number corrected after a press with no answer is sent at once, and what stands is drawn", async () => {
  await opens(copy.start);
  types(0, "9800000001");
  calls.startNumberChange.mockImplementation(lost(() => (held = changeOf(1))));
  reads = false;
  await press(copy.start);
  types(0, "9800000002");
  // It never reached the API, so the first is what stands.
  calls.startNumberChange.mockResolvedValue(LOST);
  reads = true;
  await press(copy.start);
  expect(calls.startNumberChange.mock.calls.map(([digits]) => digits as string)).toEqual(["9800000001", "9800000002"]);
  expect(says(copy.newCode("+91 98xxx x0001"))).toBe(true);
});

const rejected = (msFromNow: number, new_mobile: string): NonNullable<typeof decided> => ({
  ...{ state: "rejected", new_mobile, reason: null },
  decided_at: new Date(Date.now() + msFromNow).toISOString(),
});
it.each([
  ["with none decided", null, true],
  ["with an older no to the same number", rejected(-86_400_000, "+91 98xxx x0001"), true],
  ["with an older no to another", rejected(-86_400_000, "+91 98xxx x0009"), true],
  ["with a no given meanwhile", rejected(60_000, "+91 98xxx x0001"), false],
])("a withdrawal never answered, the change gone, %s", async (_, then, isWithdrawn) => {
  held = changeOf(1, { state: "awaiting_ops", old_verified: true, new_verified: true });
  calls.withdrawNumberChange.mockImplementation(lost(() => ([held, decided] = [null, then])));
  await opens(copy.withdraw);
  expect(said).toEqual(isWithdrawn ? [{ words: copy.withdrawn, undo: expect.any(Function) as unknown }] : []);
  expect(page.textContent.includes("we didn’t change your number")).toBe(then !== null);
});
