// A thing taken off and put back by presses, seeded runs (apps/ops/src/lib/take-off.tsx): each answer kept, or lost before or
// after it was carried out, the list read or not, a colleague taking the thing off or putting it back between any two
// calls, and some runs on an API that does not say what went. "Paused" is said only once the list, where it was read, shows
// it off; Undo is offered only for what this page's own press took; and no Undo brings back what a colleague took off. A
// failure names its seed.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { putBack, saveFresh, type TakenOff } from "../../apps/ops/src/api.ts";
import { useTakeOff } from "../../apps/ops/src/lib/take-off.tsx";
import { referralsApi } from "../../apps/ops/src/referrals/referrals-api.ts";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { SAID } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const SEEDS = 250;
const STEPS = 7;
const SAYS = "Paused";
drawMessages(oneUndo(putBack, saveFresh));
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const reached = { "said off": 0, "put back": 0, "refused to go back": 0, "stands after a replay": 0, "no Undo": 0 };

const ID = "5e000000-0000-4000-8000-000000000001";
const PARTNER = {
  ...{ id: ID, name: "Northside Gym", code: "NSG7P2QX", friend_visits: 2, valid_days: 180, commission: 150_000 },
  ...{ opens: 41, referred: 6, fitted: 2, earned: 300_000, owed: 150_000, discount_code: null },
};
const LIMITS = { max_visits: 12, min_days: 30, max_days: 1095, max_commission: 5_000_000 };

/** One partner as the API keeps it: who last paused it, and under which name. */
function world(next: () => number, did: string[]) {
  let pausedAs: string | null = null;
  let acts = 0;
  const mine = new Set<string>();
  const keys = new Map<string, object | string>();
  const isOld = next() < 0.15;
  const list = () => ({ channels: [{ ...PARTNER, paused_at: pausedAs }], limits: LIMITS });
  /** The last list the page read; null where that read had no answer. */
  let read: boolean | null = null;
  const pause = () => {
    acts += 1;
    pausedAs = new Date(Date.UTC(2026, 8, 21, 6, acts)).toISOString();
    return pausedAs;
  };
  const colleague = () => {
    const roll = next();
    if (roll < 0.25 && pausedAs !== null) {
      pausedAs = null;
      did.push("a colleague resumed it");
    }
    // Or paused it again, at once or later: another pause, whoever's was the first.
    if ((roll < 0.1 || roll > 0.9) && pausedAs === null) did.push(`a colleague paused it, ${pause()}`);
  };
  const carriedOut = (body: { paused: boolean; undo?: TakenOff }): object | string => {
    if (body.paused) {
      if (pausedAs !== null) return list();
      const from = pause();
      mine.add(from);
      return { ...list(), ...(isOld ? {} : { undo: { from, was: null } }) };
    }
    if (pausedAs === null) return list();
    if (pausedAs !== body.undo?.from) return "not_changeable";
    expect(mine.has(pausedAs), did.join("; ")).toBe(true);
    pausedAs = null;
    return list();
  };
  const fetched = (_url: string, init: RequestInit = {}): Promise<Response> => {
    colleague();
    const lost = () => Promise.reject(new TypeError("lost"));
    if ((init.method ?? "GET") === "GET") {
      read = next() < 0.15 ? null : pausedAs === null;
      did.push(read === null ? "list not read" : `list: ${read ? "on" : "off"}`);
      return read === null ? lost() : Promise.resolve(Response.json(list()));
    }
    const roll = next();
    const body = JSON.parse(init.body as string) as Parameters<typeof carriedOut>[0];
    const what = body.paused ? "pause" : "put back";
    if (roll < 0.15) {
      did.push(`${what} never came`);
      return lost();
    }
    const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
    const isReplay = keys.has(key);
    const answer = keys.get(key) ?? carriedOut(body);
    keys.set(key, answer);
    did.push(`${what}${isReplay ? " replayed" : ""}${roll < 0.4 ? ", answer lost" : ""}`);
    if (roll < 0.4) return lost();
    return Promise.resolve(
      typeof answer === "string"
        ? Response.json({ error: { code: answer, request_id: "r" } }, { status: 409 })
        : Response.json(answer),
    );
  };
  return { fetched, isOld, isOn: () => pausedAs === null, isMine: () => mine.has(pausedAs ?? ""), read: () => read };
}

/** The row: its button, and why the last press took nothing off. */
function Row() {
  const { take, refusal } = useTakeOff({ unknown: "Failed", offline: "Offline", unconfirmed: "Unconfirmed" });
  const press = () => {
    take({
      name: "Northside Gym",
      says: SAYS,
      send: () => referralsApi.pausePartner(ID, true),
      took: ({ undo }) => undo,
      putBack: (undo) => referralsApi.pausePartner(ID, false, undo),
      read: referralsApi.partners,
      isOn: ({ channels }) => channels.some((each) => each.paused_at === null),
    });
  };
  return createElement("div", null, createElement("button", { onClick: press }, "Pause"), refusal);
}

const message = () =>
  document.querySelector("[data-messages] :not([data-going]):not([data-going] *)")?.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => each.textContent === name && each.closest("[data-going]") === null,
  );

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))("says only what holds, seed %i", async (seed) => {
  const next = numbers(seed);
  const did: string[] = [];
  const api = world(next, did);
  vi.stubGlobal("fetch", contractChecked("ops", api.fetched));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => {
    root.render(createElement(Row));
  });
  for (let step = 0; step < STEPS; step += 1) {
    const choices = ["Pause", SAID.undo, SAID.again].filter((name) => button(name) !== undefined);
    const name = choices[Math.floor(next() * choices.length)] ?? "Pause";
    did.push(`press ${name}`);
    const from = did.length;
    const before = message();
    await act(async () => {
      button(name)?.click();
      await answered();
      await answered();
      await answered();
    });
    const why = did.join("; ");
    const news = did.slice(from);
    const said = message();
    if (said.startsWith(SAYS)) {
      // What the list showed as it was read, not what a colleague has done since.
      expect(api.read(), why).not.toBe(true);
      reached["said off"] += 1;
      if (button(SAID.undo) === undefined) reached["no Undo"] += 1;
      else expect(api.isOld, why).toBe(false);
    }
    if (name === SAID.undo && said === "") reached["put back"] += 1;
    if (said.includes("put back now")) reached["refused to go back"] += 1;
    if (name === SAID.again && news.some((each) => each.startsWith("pause replayed")) && api.read() === true) {
      expect(said, why).toBe(before);
      reached["stands after a replay"] += 1;
    }
    expect(said.endsWith(SAID.again) && said.startsWith(SAYS), why).toBe(false);
  }
  act(() => {
    root.unmount();
  });
  host.remove();
});

it("reached each end, many times", () => {
  expect(Math.min(...Object.values(reached)), JSON.stringify(reached)).toBeGreaterThan(5);
});
