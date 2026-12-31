// A choice on Privacy (apps/app/src/profile/ConsentList.tsx) is counted for its press alone, and one only read again
// waits its turn, so it never lands over a newer press.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { profile } from "../../apps/app/src/content.ts";
import { ConsentList } from "../../apps/app/src/profile/ConsentList.tsx";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const calls = vi.hoisted(() => ({ switchConsent: vi.fn(), profile: vi.fn(), usage: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, switchConsent: calls.switchConsent, profile: calls.profile } };
});
vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: calls.usage }));

const LOST = { ok: false, status: 0, code: "offline" };
const CARDS = { purpose: "photos_referral_cards", granted: false, since: null } as const;

it("a yes left not knowing is read again in its turn, and not counted", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  const onSwitched = vi.fn();
  act(() => {
    root.render(createElement(ConsentList, { consents: [CARDS], onSwitched }));
  });
  const settle = () => act(() => new Promise((done) => setTimeout(done, 5)));
  const press = async (found: HTMLElement | null | undefined) => {
    act(() => found?.click());
    await settle();
  };
  const turns = () => page.querySelector<HTMLElement>("[role=switch]");
  const button = (name: string) => [...page.querySelectorAll("button")].find((each) => each.textContent === name);
  calls.switchConsent.mockResolvedValue(LOST);
  calls.profile.mockResolvedValue(LOST);
  await press(turns());
  await press(button(profile.referralCards.confirm));

  let reads: (answer: unknown) => void = () => undefined;
  calls.profile.mockReturnValue(new Promise((done) => (reads = done)));
  await press(button(profile.referralCards.cancel));
  expect(turns()?.getAttribute("aria-busy")).toBe("true");
  await act(async () => {
    reads({ ok: true, body: { consents: [{ ...CARDS, granted: true, since: "2026-09-21T06:30:00.000Z" }] } });
    await Promise.resolve();
  });
  expect(onSwitched).toHaveBeenCalledOnce();
  expect(calls.usage).not.toHaveBeenCalled();

  calls.switchConsent.mockResolvedValue({ ok: true, body: { granted: true, since: "2026-09-21T06:30:00.000Z" } });
  await press(turns());
  await press(button(profile.referralCards.confirm));
  expect(calls.usage.mock.calls).toEqual([[{ name: "privacy_choice_changed", purpose: CARDS.purpose, on: true }]]);
  act(() => {
    root.unmount();
  });
  page.remove();
  await historySettled();
});
