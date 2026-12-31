// The photo permission (apps/app/src/frame/PhotoConsent.tsx) as Privacy asks it: nothing is sent until its yes is pressed,
// and a yes or a switching off whose answer was lost is said to be what is stored, or not to be known.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, profile } from "../../apps/app/src/content.ts";
import { became } from "../../apps/app/src/lib/became.ts";
import { ConsentList, type Consent } from "../../apps/app/src/profile/ConsentList.tsx";
import { somebodyIn } from "./app-somebody-in.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const calls = vi.hoisted(() => ({ switchConsent: vi.fn(), profile: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});

const cards = (granted: boolean): Consent => ({
  ...{ purpose: "photos_referral_cards", granted },
  since: granted ? "2027-03-01T08:00:00.000Z" : null,
});
const kept = (granted: boolean) => ({ ok: true, body: cards(granted) });
const stored = (granted: boolean) => ({ ok: true, body: { consents: [cards(granted)] } });
const REFUSED = { ok: false, status: 429 };
const BROKE = { ok: false, status: 503 };
const LOST = { ok: false, status: 0 };
const copy = profile.referralCards;

let page: HTMLDivElement;
let root: Root;
beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  calls.switchConsent.mockReset();
  calls.profile.mockReset().mockResolvedValue(LOST);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
});

function Privacy({ on }: { on: boolean }) {
  const [consents, setConsents] = useState([cards(on)]);
  return createElement(ConsentList, {
    consents,
    onSwitched: (now) => {
      setConsents([now]);
    },
  });
}
const open = (on: boolean) => {
  act(() => {
    root.render(createElement(Privacy, { on }));
  });
};
const press = async (what: HTMLElement | null | undefined) => {
  if (what === null || what === undefined) throw new Error("nothing to press");
  act(() => {
    what.click();
  });
  await answered();
  await answered();
};
const named = (words: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === words);
const toggle = () => document.querySelector<HTMLElement>("[role=switch]");
const isOn = () => toggle()?.getAttribute("aria-checked") === "true";
const sheet = () => document.querySelector("dialog[open]");

describe("switched on", () => {
  it("sends nothing until its line and link are shown and its yes pressed; No sends nothing", async () => {
    open(false);
    await press(toggle());
    expect(sheet()?.textContent).toContain(copy.line);
    expect(sheet()?.querySelector("a")?.getAttribute("href")).toMatch(/\/notices#photos$/);
    await press(named(copy.cancel));
    expect([sheet(), calls.switchConsent.mock.calls]).toEqual([null, []]);
    await press(toggle());
    calls.switchConsent.mockResolvedValue(kept(true));
    await press(named(copy.confirm));
    expect(calls.switchConsent.mock.calls).toEqual([["photos_referral_cards", true, "app_profile"]]);
    expect([sheet(), isOn()]).toEqual([null, true]);
  });

  it.each([
    ["refused", REFUSED, stored(true), profile.switchFailed],
    ["not answered, and not kept", BROKE, stored(false), profile.switchFailed],
    ["not answered, and not to be read", LOST, LOST, booking.notChecked],
  ])("%s: says so in the sheet, and stays off", async (_how, answer, read, words) => {
    open(false);
    await press(toggle());
    calls.switchConsent.mockResolvedValue(answer);
    calls.profile.mockResolvedValue(read);
    await press(named(copy.confirm));
    expect(sheet()?.textContent).toContain(words);
    expect([isOn(), calls.switchConsent.mock.calls.length]).toEqual([false, 1]);
  });

  it("not answered, and kept: is on, as if answered", async () => {
    open(false);
    await press(toggle());
    calls.switchConsent.mockResolvedValue(LOST);
    calls.profile.mockResolvedValue(stored(true));
    await press(named(copy.confirm));
    expect([sheet(), isOn()]).toEqual([null, true]);
  });

  it("not known, then left: reads once more, and draws what is stored", async () => {
    open(false);
    await press(toggle());
    calls.switchConsent.mockResolvedValue(LOST);
    await press(named(copy.confirm));
    calls.profile.mockResolvedValue(stored(true));
    await press(named(copy.cancel));
    expect([sheet(), isOn()]).toEqual([null, true]);
  });
});

describe("switched off", () => {
  it.each([
    ["kept as it is asked again", [BROKE, kept(false)], LOST, false, null],
    ["kept, though never answered", [BROKE, LOST], stored(false), false, null],
    ["not kept", [BROKE, BROKE], stored(true), true, profile.switchFailed],
    ["not to be known", [LOST, LOST], LOST, true, booking.notChecked],
  ])("with no answer, %s", async (_how, answers, read, on, words) => {
    open(true);
    for (const answer of answers) calls.switchConsent.mockResolvedValueOnce(answer);
    calls.profile.mockResolvedValue(read);
    await press(toggle());
    expect([sheet(), isOn(), calls.switchConsent.mock.calls.length]).toEqual([null, on, 2]);
    expect(document.querySelector("[role=alert]")?.textContent ?? null).toBe(words);
  });
});

it("asks a refused write no more, and reads nothing for it", async () => {
  const [send, stands] = [vi.fn().mockResolvedValue(REFUSED), vi.fn()];
  expect(await became(send, stands, true)).toBe("refused");
  expect([send.mock.calls.length, stands.mock.calls.length]).toEqual([1, 0]);
});
