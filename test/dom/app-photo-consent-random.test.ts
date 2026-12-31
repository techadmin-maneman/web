// Their photographs on the cards they send, as Privacy switches it (apps/app/src/profile/ConsentList.tsx) and as "Switch off
// your photo card" takes the card down (apps/app/src/refer/TrackerScreen.tsx), in random orders of presses and of what the
// API makes of them: answered, refused, or lost before or after it was kept, and a read after that may be lost too. Whatever
// the order: a yes is sent once, by its own press; what the switch shows and what is said of it are never other than what the
// app was last told; and a card is said to be gone only where the API has it down.

import { act, createElement, useState, type ContextType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { booking, profile, refer } from "../../apps/app/src/content.ts";
import { ConsentList, type Consent } from "../../apps/app/src/profile/ConsentList.tsx";
import { TrackerScreen } from "../../apps/app/src/refer/TrackerScreen.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { randomOf } from "./app-home-network.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const calls = vi.hoisted(() => ({ switchConsent: vi.fn(), profile: vi.fn(), revokeCard: vi.fn(), refer: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
const said = vi.hoisted((): string[] => []);
vi.mock("@maneman/ui/say", async (original) => ({
  ...(await original<typeof import("@maneman/ui/say")>()),
  say: ({ words }: { words: string }) => said.push(words),
}));

const LOST = { ok: false, status: 0 };
const REFUSED = { ok: false, status: 429 };
const copy = profile.referralCards;

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  said.length = 0;
});

/** What a seed draws, and a write that is kept and answered, refused, or lost before or after it is kept. */
function chance(seed: number) {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const write = (keep: () => void, body: () => unknown) => {
    const way = pick(["answered", "answered", "refused", "lost before", "lost after"]);
    if (way === "refused") return Promise.resolve(REFUSED);
    if (way !== "lost before") keep();
    return Promise.resolve(way === "answered" ? { ok: true, body: body() } : LOST);
  };
  return { random, pick, write };
}

function drawn(what: ReactNode): HTMLElement {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  onTestFinished(async () => {
    act(() => {
      root.unmount();
    });
    await historySettled();
    page.remove();
  });
  act(() => {
    root.render(what);
  });
  return page;
}
const named = (words: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === words);
const press = async (what: HTMLElement | null | undefined) => {
  act(() => what?.click());
  for (let wait = 0; wait < 4; wait += 1) await answered();
};

async function privacy(seed: number): Promise<void> {
  const { random, pick, write } = chance(seed);
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;

  // As the API has it, and as the app was last told, or null once a write was lost and no read has come since.
  let isKept = pick([true, false]);
  let told = isKept as boolean | null;
  const consent = (): Consent => ({
    ...{ purpose: "photos_referral_cards", granted: isKept },
    since: isKept ? "2027-03-01T08:00:00.000Z" : null,
  });
  let [yeses, sentYeses, wasRefused] = [0, 0, false];
  calls.switchConsent.mockImplementation((_purpose: string, granted: boolean) => {
    if (granted) sentYeses += 1;
    const answer = write(() => (isKept = granted), consent);
    return answer.then((came) => {
      if (came.ok) told = isKept;
      else if (came === LOST) told = null;
      wasRefused = came === REFUSED;
      return came;
    });
  });
  calls.profile.mockImplementation(() => {
    if (random() < 0.4) return Promise.resolve(LOST);
    told = isKept;
    return Promise.resolve({ ok: true, body: { consents: [consent()] } });
  });

  const opened = consent();
  function Privacy() {
    const [consents, setConsents] = useState([opened]);
    return createElement(ConsentList, {
      consents,
      onSwitched: (now) => {
        setConsents([now]);
      },
    });
  }
  const page = drawn(createElement(Privacy));
  const toggle = () => page.querySelector<HTMLElement>("[role=switch]");
  const isOn = () => toggle()?.getAttribute("aria-checked") === "true";
  const isAsked = () => named(copy.confirm) !== undefined;

  for (let turn = 0; turn < 12; turn += 1) {
    const name = isAsked() ? pick([copy.confirm, copy.confirm, copy.cancel]) : "the switch";
    names.push(name);
    const [wasOn, wasTold] = [isOn(), told];
    const isSent = name === copy.confirm || (name === "the switch" && wasOn);
    if (name === copy.confirm) yeses += 1;
    await press(name === "the switch" ? toggle() : named(name));
    expect(sentYeses, `${at()}: a yes with no press of its own`).toBe(yeses);
    if (name === "the switch" && !wasOn) expect([isAsked(), told], at()).toEqual([true, wasTold]);
    if (told !== null) expect(isOn(), `${at()}: the switch is not as was told`).toBe(told);
    const words = document.body.textContent;
    if (words.includes(profile.switchFailed) && !wasRefused)
      expect(told, `${at()}: not kept, though not known`).toBe(isOn());
    // Left with a no, it is asked once more, and what is not known then is left unsaid.
    if (isSent && told === null && !wasRefused)
      expect(words, `${at()}: not known, and not said`).toContain(booking.notChecked);
    if (words.includes(booking.notChecked)) expect(told, `${at()}: not known, though told`).toBeNull();
  }
}
it.each(Array.from({ length: 80 }, (_, at) => at + 1))("Privacy shows what it was told: order %i", privacy);

async function tracker(seed: number): Promise<void> {
  const { random, pick, write } = chance(seed);
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;

  let isUp = true as boolean;
  // The first read comes, so there is a card to switch off.
  let isFirst = true as boolean;
  calls.refer.mockImplementation(() => {
    if (!isFirst && random() < 0.4) return Promise.resolve(LOST);
    isFirst = false;
    const card = { state: isUp ? "personal" : "house", version: 3, consented: isUp };
    return Promise.resolve({
      ok: true,
      body: {
        ...{ code: "AB12CD34", link: "https://maneman.test/r/AB12CD34", named: false, invite_credits: null },
        ...{ card, credits: { visits: 1, earliest_expiry: null } },
        fitted: [{ first_name: "Karan", month: "2027-02", visits: 2 }],
      },
    });
  });
  calls.revokeCard.mockImplementation(() =>
    write(
      () => (isUp = false),
      () => null,
    ),
  );
  const me = { refers: true, referral_reward: null, initials: "KS" };
  const session = { me, offline: false } as unknown as ContextType<typeof SessionContext>;
  const page = drawn(createElement(SessionContext, { value: session }, createElement(TrackerScreen)));
  await answered();

  const off = () => named(refer.revoke.open);
  for (let turn = 0; turn < 6 && off() !== undefined; turn += 1) {
    if (pick(["press", "press", "press", "elsewhere"]) === "elsewhere") {
      names.push("taken down elsewhere");
      isUp = false;
      continue;
    }
    names.push("pressed");
    await press(off());
    const words = page.textContent;
    if (said.length > 0) expect(isUp, `${at()}: said to be gone, and it stands`).toBe(false);
    // Down and said to be, or still there with why, one of the two.
    const whys = [refer.revoke.failed, booking.notChecked].filter((why) => words.includes(why));
    expect(said.length + whys.length, `${at()}: said ${[...said, ...whys].join(" ")}`).toBe(1);
    if (said.length > 0) break;
    expect(off(), `${at()}: nothing left to press`).toBeDefined();
  }
  expect(said.length, at()).toBeLessThanOrEqual(1);
}
it.each(Array.from({ length: 80 }, (_, at) => at + 1))(
  "the photo card is said to be gone only once it is: order %i",
  tracker,
);
