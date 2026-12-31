// A change of number (apps/app/src/profile/NumberChangeCard.tsx, NumberSheet.tsx) in seeded random orders: presses whose
// answers are lost, a profile that cannot be read, another window and ops changing what stands. Whatever the order: no
// second pair of codes goes out for a press whose first was kept, a code goes only with the change it was typed for, the
// codes asked for are those of the change last read, and none that ops decided is said to be withdrawn.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NumberChange, Profile } from "../../apps/app/src/api.ts";
import { profile } from "../../apps/app/src/content.ts";
import { NumberChangeCard } from "../../apps/app/src/profile/NumberChangeCard.tsx";
import { readAndDraw } from "../../apps/app/src/profile/useProfile.ts";
import { EDITING } from "../../packages/ui/words.ts";
import { randomOf } from "./app-home-network.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const copy = profile.change;
const calls = vi.hoisted(() => ({
  ...{ startNumberChange: vi.fn(), verifyNumberChange: vi.fn(), profile: vi.fn(), withdrawNumberChange: vi.fn() },
}));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
vi.mock("@maneman/ui/say", async (original) => ({
  ...(await original<typeof import("@maneman/ui/say")>()),
  say: ({ words }: { words: string }) => {
    if (words === copy.withdrawn && byOps.has(withdrawn)) wrong.push(`${withdrawn} was decided, and said withdrawn`);
    if (words === copy.withdrawn) reached.add("withdrawn");
  },
}));

type Decided = Profile["number_change_decided"];
const LOST = { ok: false, status: 0, code: "offline" } as const;
const NUMBERS = ["9800000001", "9800000002"];

let random: () => number;
const chance = (of: number) => random() < of;
const wrong: string[] = [];
/** Every moment the seeds are to come to between them. */
const reached = new Set<string>();

/** What the API holds, and which changes ops decided. */
let held: NumberChange | null;
let decided: Decided;
let begun: number;
const byOps = new Set<string>();
/** The change as the page last read it, and the last one it asked to withdraw. */
let read: NumberChange | null;
let withdrawn: string;
/** The last press of "Change number" in this opening of the sheet that was kept, until a read shows it. */
let unseen: { digits: string; id: string } | null;
/** The change each code was typed for. */
const typedFor = new Map<string, string>();

const begins = (digits: string) => {
  held = {
    ...{ request_id: `c${String((begun += 1))}`, state: "verifying", new_mobile: `+91 98xxx x${digits.slice(-4)}` },
    ...{ old_verified: chance(0.3), new_verified: false, asked_here: true },
  };
  return held.request_id;
};
const answered = (body: object) => Promise.resolve(chance(0.4) ? LOST : { ok: true, status: 200, body });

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

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  wrong.length = 0;
  byOps.clear();
  typedFor.clear();
  calls.profile.mockReset().mockImplementation(() => {
    if (chance(0.4)) return Promise.resolve(LOST);
    read = held;
    if (held?.request_id === unseen?.id) unseen = null;
    return Promise.resolve({ ok: true, body: { number_change: held, number_change_decided: decided } });
  });
  calls.startNumberChange.mockReset().mockImplementation((digits: string) => {
    if (unseen?.digits === digits && held?.request_id === unseen.id) wrong.push(`a second pair for ${unseen.id}`);
    unseen = null;
    if (chance(0.2)) return Promise.resolve(LOST);
    const id = begins(digits);
    unseen = { digits, id };
    return answered({ request_id: id, expires_in_s: 600 });
  });
  calls.verifyNumberChange.mockReset().mockImplementation((id: string, which: "old" | "new", code: string) => {
    if (typedFor.get(code) !== id) wrong.push(`a code typed for ${String(typedFor.get(code))} sent for ${id}`);
    if (held?.request_id !== id) return Promise.resolve({ ok: false, status: 410, code: "code_expired" });
    if (chance(0.3)) return answered({ attempts_left: 3 });
    held = { ...held, [`${which}_verified`]: true };
    if (held.old_verified && held.new_verified) held = { ...held, state: "awaiting_ops" };
    return answered({ attempts_left: null });
  });
  calls.withdrawNumberChange.mockReset().mockImplementation((id: string) => {
    withdrawn = id;
    if (chance(0.2)) return Promise.resolve(LOST);
    if (held?.request_id !== id) return chance(0.5) ? LOST : { ok: false, status: 409, code: "not_changeable" };
    held = null;
    return answered({});
  });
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

const sheet = () => page.querySelector("dialog");
const boxes = () => [...(sheet()?.querySelectorAll("input") ?? [])];
const isAtCodes = () => sheet()?.textContent.includes(copy.oldCode) ?? false;
const button = (name: string, within: ParentNode | null) =>
  [...(within?.querySelectorAll("button") ?? [])].find((each) =>
    (each.getAttribute("aria-label") ?? each.textContent).startsWith(name),
  );
async function press(name: string, within: ParentNode | null) {
  act(() => {
    button(name, within)?.click();
  });
  await act(() => new Promise((done) => setTimeout(done, 1)));
}
function types(box: HTMLInputElement, words: string) {
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", words, box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** What another window or ops do, which the page hears of only as it next reads. */
const ELSEWHERE = [
  () => begins("9800000009"),
  () => (held = null),
  () => {
    if (held?.state !== "awaiting_ops") return;
    byOps.add(held.request_id);
    decided = { state: "rejected", new_mobile: held.new_mobile, reason: null, decided_at: new Date().toISOString() };
    held = null;
    reached.add("decided");
  },
];

async function step(nth: number) {
  if (chance(0.25)) {
    ELSEWHERE[Math.floor(random() * ELSEWHERE.length)]?.();
    return;
  }
  if (sheet() === null) {
    const opens = button(copy.start, page) ?? button(copy.check, page);
    unseen = null;
    if (opens === undefined || chance(0.4)) await press(copy.withdraw, page);
    else await press(opens.textContent, page);
    return;
  }
  if (chance(0.1)) {
    await press(EDITING.cancel, sheet());
    return;
  }
  if (!isAtCodes()) {
    const [box] = boxes();
    if (box && (box.value === "" || chance(0.3))) types(box, NUMBERS[Math.floor(random() * 2)] ?? "");
    if (unseen !== null) reached.add("pressed again unseen");
    await press(copy.start, sheet());
    return;
  }
  reached.add("codes");
  if (chance(0.15)) {
    await press("Back", sheet());
    return;
  }
  for (const [which, box] of boxes().entries()) {
    const code = String(100_000 + nth * 10 + which);
    typedFor.set(code, read?.request_id ?? "none");
    if (box.value === "") types(box, code);
  }
  if (chance(0.7)) await press(copy.check, sheet());
}

const SEEDS = Array.from({ length: 80 }, (_, nth) => nth + 1);
it.each(SEEDS)("seed %i: what stands is what is shown, and nothing goes twice or for another", async (seed) => {
  random = randomOf(seed);
  [held, decided, begun, unseen, withdrawn] = [null, null, 0, null, ""];
  if (chance(0.6)) begins("9800000005");
  const first = held as NumberChange | null;
  if (first !== null && chance(0.5)) held = { ...first, state: "awaiting_ops", old_verified: true, new_verified: true };
  read = held;
  act(() => {
    root.render(createElement(Page));
  });
  for (let nth = 0; nth < 16; nth += 1) {
    await step(nth);
    if (isAtCodes() && read?.state !== "verifying")
      wrong.push(`step ${String(nth)}: codes asked for with none to check`);
    if (isAtCodes() && !sheet()?.textContent.includes(copy.newCode(read?.new_mobile ?? "none")))
      wrong.push(`step ${String(nth)}: another change's codes`);
    expect(wrong).toEqual([]);
  }
});

it("comes to every moment it is for", () => {
  expect([...reached].sort()).toEqual(["codes", "decided", "pressed again unseen", "withdrawn"]);
});
