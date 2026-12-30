// Free visits put right by presses, seeded runs (apps/ops/src/clients/Payments.tsx, with the boxes held by
// apps/ops/src/lib/ask.ts and the key kept by packages/web-kit/api.ts): each write carried out or not, its answer kept or
// lost or cut off, the first still running as it is pressed again, refused, or stopped before the API reads its key, and
// a box changed or No pressed in between. Nothing is sent but by the question's own button, and only what the question
// says; once an answer is lost only the same write goes again, and why it is held is said, once; and one form gives its
// visits once at most. A failure names its seed.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { client } from "../../apps/ops/src/api.ts";
import { Payments } from "../../apps/ops/src/clients/Payments.tsx";
import { clients } from "../../apps/ops/src/content.ts";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { contractChecked, notTheApi, spoiltOnItsWay } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
openDialogsAsJsdomCan();
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const SEEDS = 120;
const STEPS = 14;
const ID = "96000000-0000-4000-8000-000000000072";
const copy = clients.credits;
const reached = {
  ...{ done: 0, "lost, carried out": 0, "lost, never came": 0, "still running": 0, refused: 0, replayed: 0 },
  ...{ "cut off": 0, "stopped before its key was read": 0 },
  ...{ "a Wi-Fi's page, none lost": 0, "a Wi-Fi's page, one lost": 0 },
};
/** What stands before the API reads a write's key, so it says nothing of an earlier press; an edge's page; a Wi-Fi's. */
const STOPS: readonly (readonly [number, string | null])[] = [
  ...([
    [503, "unavailable"],
    [500, "internal_error"],
    [403, "access_required"],
    [403, "not_permitted"],
  ] as const),
  ...([
    [401, null],
    [403, null],
    [502, null],
    [200, null],
    [200, null],
  ] as const),
];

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

interface Write {
  readonly key: string;
  readonly visits: number;
}

/** The API: what it carried out, under which key, and every write that reached the network. */
function world(next: () => number) {
  const sent: Write[] = [];
  const carriedOut: Write[] = [];
  const running = new Set<string>();
  const lostKeys = new Set<string>();
  let lost = false;
  const refusal = (status: number, code: string) => Response.json({ error: { code, request_id: "r" } }, { status });
  const balance = () => Response.json({ visits: 2, earliest_expiry: "2028-01-03T06:00:00.000Z", from: [] });
  const drop = (how: "lost, carried out" | "lost, never came") => {
    reached[how] += 1;
    lost = true;
    return Promise.reject(new TypeError("lost"));
  };
  /** One that stops a write with none lost before is a plain refusal, but for a page of the edge's, which may follow it in. */
  const stop = (key: string) => {
    const [status, code] = STOPS[Math.floor(next() * STOPS.length)] ?? [503, "unavailable"];
    reached["stopped before its key was read"] += 1;
    lost = lostKeys.has(key) || (status > 500 && code === null);
    if (status === 200) reached[lost ? "a Wi-Fi's page, one lost" : "a Wi-Fi's page, none lost"] += 1;
    return Promise.resolve(code === null ? spoiltOnItsWay(status) : refusal(status, code));
  };
  const reply = (init: RequestInit): Promise<Response> => {
    if ((init.method ?? "GET") === "GET") return Promise.resolve(notTheApi());
    const { visits } = JSON.parse(init.body as string) as { visits: number };
    const write = { key: new Headers(init.headers).get("Idempotency-Key") ?? "", visits };
    sent.push(write);
    lost = false;
    if (next() < 0.25) return stop(write.key);
    if (running.delete(write.key)) {
      reached["still running"] += 1;
      lost = true;
      return Promise.resolve(refusal(409, "idempotency_in_progress"));
    }
    if (carriedOut.some(({ key }) => key === write.key)) {
      reached.replayed += 1;
      return Promise.resolve(balance());
    }
    const roll = next();
    if (roll < 0.2) return drop("lost, never came");
    if (roll < 0.35) {
      reached.refused += 1;
      return Promise.resolve(refusal(400, "invalid_request"));
    }
    carriedOut.push(write);
    if (roll < 0.45) {
      reached["cut off"] += 1;
      lost = true;
      return Promise.resolve(spoiltOnItsWay(200, '{"visits":'));
    }
    if (roll < 0.75) {
      if (next() < 0.4) running.add(write.key);
      return drop("lost, carried out");
    }
    reached.done += 1;
    return Promise.resolve(balance());
  };
  const fake = (_url: string, init: RequestInit) => {
    const replied = reply(init);
    if (lost) lostKeys.add(sent.at(-1)?.key ?? "");
    return replied;
  };
  return { fake, sent, carriedOut, isLost: () => lost };
}

const seen = (name: string) =>
  [...document.querySelectorAll("button")].find((at) => at.textContent === name && at.closest("[hidden]") === null);
const boxOf = (label: string) =>
  [...document.querySelectorAll("label")].find((each) => each.textContent === label)?.control as
    HTMLInputElement | undefined;
const asked = () => document.querySelector("[data-question] h3")?.textContent ?? null;
const press = async (at: HTMLElement | undefined, times = 1) => {
  await act(async () => {
    for (let time = 0; time < times; time += 1) at?.click();
    await answered();
  });
};
/** Typed as a person can: a box held takes nothing. */
const type = async (words: string) => {
  const at = boxOf(copy.change);
  if (at === undefined || at.disabled) return;
  await act(async () => {
    Reflect.set(HTMLInputElement.prototype, "value", words, at);
    at.dispatchEvent(new Event("input", { bubbles: true }));
    await answered();
  });
};

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))("gives them once at most, seed %i", async (seed) => {
  const next = numbers(seed);
  const api = world(next);
  vi.stubGlobal("fetch", contractChecked("ops", api.fake));
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const form = createElement(Payments, {
    ...{ clientId: ID, payments: [], links: [], invoices: [], advance: null, onCredits: () => undefined },
    credits: null,
  });
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, form));
  });
  /** What had been carried out as this form opened, and the write whose answer it has not had. */
  let before = 0;
  let waits: Write | null = null;
  const did: string[] = [];

  for (let step = 0; step < STEPS; step += 1) {
    if (boxOf(copy.change) === undefined) {
      before = api.carriedOut.length;
      waits = null;
      await press(seen(copy.adjust));
      await type(String(1 + Math.floor(next() * 3)));
      await press(boxOf("Goodwill"));
      did.push("opened");
    }
    const stood = asked();
    const sends = api.sent.length;
    const roll = next();
    if (stood === null) {
      if (roll < 0.25) await type(String(1 + Math.floor(next() * 3)));
      else await press(seen(copy.save));
      did.push(roll < 0.25 ? "typed" : "asked");
      expect(api.sent, did.join("; ")).toHaveLength(sends);
    } else if (roll < 0.2) {
      const isHeld = boxOf(copy.change)?.disabled === true;
      await type(String(4 + Math.floor(next() * 3)));
      did.push("typed behind the question");
      expect(asked(), did.join("; ")).toBe(isHeld ? stood : null);
      expect(api.sent, did.join("; ")).toHaveLength(sends);
    } else if (roll < 0.3) {
      const [no] = document.querySelectorAll<HTMLButtonElement>(`[role="group"] button[data-leaves]`);
      expect(no?.textContent).toBe(DISMISS.cancel);
      await press(no);
      did.push("No");
      expect(api.sent, did.join("; ")).toHaveLength(sends);
    } else {
      await press(seen(stood.replace("?", "")), roll < 0.6 ? 2 : 1);
      did.push(`sent ${stood}${api.isLost() ? ", answer lost" : ""}`);
      expect(api.sent, did.join("; ")).toHaveLength(sends + 1);
      const write = api.sent.at(-1);
      expect(`${copy.adjusts(write?.visits ?? 0)}?`, did.join("; ")).toBe(stood);
      if (waits !== null) expect(write, did.join("; ")).toEqual(waits);
      waits = api.isLost() ? (write ?? null) : null;
    }
    expect(api.carriedOut.length - before, did.join("; ")).toBeLessThanOrEqual(1);
    const box = boxOf(copy.change);
    if (box === undefined) continue;
    expect(box.disabled, did.join("; ")).toBe(waits !== null);
    const alerts = [...(box.closest("dialog")?.querySelectorAll('[role="alert"]') ?? [])];
    const says = alerts.filter((at) => at.textContent === copy.errors.unconfirmed);
    expect(says, did.join("; ")).toHaveLength(waits === null ? 0 : 1);
  }
  act(() => {
    root.unmount();
  });
  page.remove();
  // One client serves every run: a key still kept is this run's own.
  client.letGo(`/api/clients/${ID}/credits`);
});

it("reaches every answer the runs are for", () => {
  for (const [how, times] of Object.entries(reached)) expect(times, how).toBeGreaterThan(5);
});
