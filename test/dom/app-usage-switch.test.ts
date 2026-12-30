// The switch that measures how the client uses the app (apps/app/src/profile/UsageLine.tsx): it shows off as it is
// pressed, so PostHog is stopped by then and not once the API answers; one that was refused is measured again.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { profile } from "../../apps/app/src/content.ts";
import { UsageLine } from "../../apps/app/src/profile/UsageLine.tsx";
import { contractChecked } from "./contract-fetch.ts";

const told = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("@maneman/web-kit/usage", async (actual) => ({
  ...(await actual<typeof import("@maneman/web-kit/usage")>()),
  stopUsage: () => told.calls.push("stop"),
  resumeUsage: () => told.calls.push("resume"),
  captureUsage: (name: string) => told.calls.push(name),
}));

let answer: (response: Response) => void;
let lose: () => void;
let reread: number;
let root: Root;
let box: HTMLElement;

beforeEach(() => {
  told.calls = [];
  reread = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    contractChecked(
      "client",
      () =>
        new Promise<Response>((resolve, reject) => {
          answer = resolve;
          lose = () => {
            reject(new DOMException("too long", "TimeoutError"));
          };
        }),
    ),
  );
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  box.remove();
  vi.unstubAllGlobals();
});

const draw = (measured: boolean) => {
  act(() => {
    root.render(createElement(UsageLine, { measured, onChoosing: () => () => (reread += 1) }));
  });
};
function theSwitch(): HTMLElement {
  const button = box.querySelector<HTMLElement>("[role=switch]");
  if (button === null) throw new Error("no switch");
  return button;
}
function pressed(measured: boolean): HTMLElement {
  draw(measured);
  const button = theSwitch();
  act(() => {
    button.click();
  });
  return button;
}
const answered = (response: Response) =>
  act(async () => {
    answer(response);
    await new Promise((resolve) => setTimeout(resolve));
  });
const lost = () =>
  act(async () => {
    lose();
    await new Promise((resolve) => setTimeout(resolve));
  });
const kept = (measured: boolean) => Response.json({ measured, since: "2026-12-01T06:00:00.000Z" });
const refusal = () => Response.json({ error: { code: "invalid_request", request_id: "r" } }, { status: 400 });

it("measures nothing from the press that turns it off, before the API has answered", async () => {
  const button = pressed(true);
  expect(button.getAttribute("aria-checked")).toBe("false");
  expect(told.calls).toEqual(["stop"]);
  await answered(kept(false));
  expect(told.calls).not.toContain("resume");
  expect(told.calls).not.toContain("privacy_choice_changed");
});

it("measures again where turning it off did not go through, and says so", async () => {
  const button = pressed(true);
  await answered(refusal());
  expect(told.calls).toEqual(["stop", "resume"]);
  expect(button.getAttribute("aria-checked")).toBe("true");
  expect(box.textContent).toContain(profile.switchFailed);
});

it("stays stopped where no answer came, as it may have been kept, and reads the session again to tell", async () => {
  const button = pressed(true);
  await lost();
  expect([told.calls, reread]).toEqual([["stop"], 1]);
  expect(box.textContent).toContain(profile.switchFailed);
  // The session says it was kept.
  draw(false);
  expect(button.getAttribute("aria-checked")).toBe("false");
  expect(box.textContent).not.toContain(profile.switchFailed);
});

it("measures only once turning it on was kept", async () => {
  pressed(false);
  expect(told.calls).toEqual([]);
  await answered(kept(true));
  expect(told.calls).toEqual(["resume", "privacy_choice_changed"]);
});

it("measures nothing where turning it on did not go through", async () => {
  pressed(false);
  await answered(refusal());
  expect(told.calls).toEqual([]);
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed + 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** What an answer can be, and whether the choice was kept by then. */
const ANSWERS = [
  { says: "kept", isKept: true },
  { says: "refused", isKept: false },
  { says: "lost", isKept: true },
  { says: "lost", isKept: false },
] as const;

it.each(Array.from({ length: 24 }, (_, seed) => seed))(
  "never measures against the choice kept, in any order (seed %i)",
  async (seed) => {
    const next = numbers(seed);
    let isOn = next() < 0.5;
    let asked: boolean | null = null;
    const wasOn = isOn;
    draw(isOn);
    const button = theSwitch();
    const isMeasured = () =>
      told.calls.findLast((call) => call !== "privacy_choice_changed") ?? (wasOn ? "resume" : "stop");
    for (let step = 0; step < 40; step += 1) {
      if (asked === null && next() < 0.3)
        draw(isOn); // Home, read again.
      else if (asked === null) {
        asked = button.getAttribute("aria-checked") !== "true";
        act(() => {
          button.click();
        });
      } else {
        const { says, isKept } = ANSWERS[Math.floor(next() * ANSWERS.length)] ?? ANSWERS[0];
        if (isKept) isOn = asked;
        if (says === "lost") await lost();
        else await answered(says === "kept" ? kept(asked) : refusal());
        // Told what was kept, it follows that either way.
        if (says === "kept") expect(isMeasured()).toBe(isOn ? "resume" : "stop");
        asked = null;
      }
      if (isMeasured() === "resume")
        expect([step, isOn, button.getAttribute("aria-checked")]).toEqual([step, true, "true"]);
    }
  },
);
