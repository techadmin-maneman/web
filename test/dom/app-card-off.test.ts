// "Switch off your photo card" (apps/app/src/refer/TrackerScreen.tsx): it goes at once, is asked for again where its answer
// was lost, and is said to be down, or still up, only as the invite read again has it.

import { act, createElement, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { booking, refer } from "../../apps/app/src/content.ts";
import { TrackerScreen } from "../../apps/app/src/refer/TrackerScreen.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { answered } from "./render-hook.ts";

const calls = vi.hoisted(() => ({ revokeCard: vi.fn(), refer: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
const said = vi.hoisted((): string[] => []);
vi.mock("@maneman/ui/say", async (original) => ({
  ...(await original<typeof import("@maneman/ui/say")>()),
  say: ({ words }: { words: string }) => said.push(words),
}));

const invite = (state: "personal" | "house") => ({
  ok: true,
  body: {
    ...{ code: "AB12CD34", link: "https://maneman.test/r/AB12CD34", named: false, invite_credits: null },
    ...{ card: { state, version: 3, consented: true }, credits: { visits: 1, earliest_expiry: null } },
    fitted: [{ first_name: "Karan", month: "2027-02", visits: 2 }],
  },
});
const DONE = { ok: true };
const REFUSED = { ok: false, status: 429 };
const LOST = { ok: false, status: 0 };
const me = { refers: true, referral_reward: null, initials: "KS" };
const session = { me, offline: false } as unknown as ContextType<typeof SessionContext>;
const off = () => [...document.querySelectorAll("button")].find((each) => each.textContent === refer.revoke.open);

let close: () => void = () => undefined;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  said.length = 0;
  calls.revokeCard.mockReset();
  calls.refer.mockReset().mockResolvedValueOnce(invite("personal"));
});
afterEach(() => {
  close();
});

async function pressed() {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  close = () => {
    act(() => {
      root.unmount();
    });
    page.remove();
  };
  act(() => {
    root.render(createElement(SessionContext, { value: session }, createElement(TrackerScreen)));
  });
  await answered();
  off()?.focus();
  act(() => {
    off()?.click();
  });
  await answered();
  await answered();
}

it.each([
  ["answered", [DONE], 1],
  ["not answered, then asked again", [LOST, DONE], 2],
  ["never answered, and down as it is read", [LOST, LOST], 2],
])("is down: %s", async (_how, answers, asks) => {
  for (const answer of answers) calls.revokeCard.mockResolvedValueOnce(answer);
  calls.refer.mockResolvedValue(invite("house"));
  await pressed();
  expect([calls.revokeCard.mock.calls.length, said, off()]).toEqual([asks, [refer.revoke.done], undefined]);
  expect(document.activeElement).toBe(document.querySelector("h1"));
});

it.each([
  ["refused", [REFUSED], invite("personal"), refer.revoke.failed],
  ["never answered, and standing as it is read", [LOST, LOST], invite("personal"), refer.revoke.failed],
  ["never answered, nor read", [LOST, LOST], LOST, booking.notChecked],
])("keeps its button and says so: %s", async (_how, answers, read, words) => {
  for (const answer of answers) calls.revokeCard.mockResolvedValueOnce(answer);
  calls.refer.mockResolvedValue(read);
  await pressed();
  expect(document.body.textContent).toContain(words);
  expect([said, off() === undefined]).toEqual([[], false]);
});
