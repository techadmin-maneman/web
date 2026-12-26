// Two or three SOS held one after another for one need of help (apps/tech/src/lib/sos.ts, apps/tech/src/frame/Safety.tsx):
// whatever order they are answered in, fail in or hang in, once ops have one nothing is said of the others, and after
// "I'm safe" nothing old speaks, to the technician or to ops.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Safety, UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { safety } from "../../apps/tech/src/content.ts";
import { putAway, raiseSos, signedOutSos } from "../../apps/tech/src/lib/sos.ts";
import { keptUnsentSos } from "../../apps/tech/src/store/unsent-sos.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const RAVI = "7e000000-0000-4000-8000-000000000001";
const ID = "5e000000-0000-4000-8000-000000000001";
const RAISED = "2026-11-12T10:42:00.000Z";

type Sos = { id: string; sent_at: string; safe: boolean };

let page: HTMLDivElement;
let root: Root;
/** What the API holds: one open SOS, as it keeps them (src/domain/field/safety.ts). */
let api: Sos | null;
/** The requests on their way, in the order they left. */
let going: PromiseWithResolvers<Response>[];
let paths: string[];
const vibrate = vi.fn(() => true);

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** One reaches the API: the first opens it, one after "I'm safe" opens it again, any other joins it. */
function reachesApi(): Sos {
  if (api === null || api.safe) api = { id: ID, sent_at: new Date().toISOString(), safe: false };
  return api;
}

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.useFakeTimers({ now: new Date(RAISED) });
  openDialogsAsJsdomCan();
  api = null;
  going = [];
  paths = [];
  vibrate.mockClear();
  Reflect.set(navigator, "vibrate", vibrate);
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://tech.test").pathname;
      if (init?.method !== "POST")
        return path === "/api/tech/sos" ? Promise.resolve(Response.json({ sos: api })) : Promise.resolve(notTheApi());
      paths.push(path);
      if (path.endsWith("/safe")) {
        if (api !== null) api = { ...api, safe: true };
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (path !== "/api/tech/sos") return Promise.resolve(notTheApi());
      const request = Promise.withResolvers<Response>();
      init.signal?.addEventListener("abort", () => {
        request.reject(new DOMException("Aborted", "AbortError"));
      });
      going.push(request);
      return request.promise;
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(UnsentSos, { key: "sos", technician: RAVI }),
        createElement(Safety, { key: "visit", jobId: null }),
      ),
    );
  });
  act(() => {
    page.querySelector("button")?.click();
  });
  await pass(600);
});

afterEach(async () => {
  await pass(30_000);
  act(() => {
    root.unmount();
    putAway();
    signedOutSos();
  });
  page.remove();
  Reflect.deleteProperty(navigator, "vibrate");
  Reflect.deleteProperty(navigator, "geolocation");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const said = () => document.querySelector("dialog[open]")?.textContent ?? "";

async function raise(times: number): Promise<void> {
  for (let at = 0; at < times; at += 1) {
    act(() => {
      void raiseSos(null);
    });
    await pass(100);
  }
}

type End = "answered" | "fails";
const ends: Record<End, (number: number) => void> = {
  answered: (number) => {
    going[number]?.resolve(Response.json(reachesApi(), { status: 201 }));
  },
  fails: (number) => going[number]?.reject(new TypeError("Failed to fetch")),
};

async function saySafe(): Promise<void> {
  await pass(600);
  const button = [...document.querySelectorAll("dialog[open] button")].find((one) => one.textContent === safety.safe);
  act(() => {
    (button as HTMLButtonElement | undefined)?.click();
  });
  await pass(0);
  expect(said()).toContain(safety.safeSaid);
}

type Step = readonly [number: number, End];

/** Every order in which some of `count` requests are answered or fail, the rest hanging until they are given up. */
function orders(count: number): Step[][] {
  const from = (left: readonly number[]): Step[][] => [
    [],
    ...left.flatMap((number) =>
      (["answered", "fails"] as const).flatMap((end) =>
        from(left.filter((one) => one !== number)).map((rest) => [[number, end] as const, ...rest]),
      ),
    ),
  ];
  return from([...Array(count).keys()]);
}

const named = (steps: Step[]) =>
  [steps.map(([number, end]) => `${String(number + 1)} ${end}`).join(", ") || "all hang", steps] as const;

describe.each([2, 3])("%i raised for one need of help", (count) => {
  it.each(orders(count).map(named))("%s", async (_, steps) => {
    await raise(count);
    expect(going).toHaveLength(count);
    let hasOne = false;
    for (const [number, end] of steps) {
      ends[end](number);
      await pass(100);
      hasOne ||= end === "answered";
      expect(said().includes(safety.sentBody)).toBe(hasOne);
      expect(said().includes(safety.failed)).toBe(!hasOne);
    }
    await pass(20_000);
    expect(said().includes(safety.sentBody)).toBe(hasOne);
    expect(said().includes(safety.failed)).toBe(!hasOne);
    expect(said()).not.toContain(safety.sending);
    expect(keptUnsentSos() === null).toBe(hasOne);
  });

  it.each(
    orders(count)
      .filter(([first]) => first?.[1] === "answered")
      .map(named),
  )('%s, "I’m safe" said after the first', async (_, [first, ...steps]) => {
    await raise(count);
    // The others had reached the API before they said so.
    if (first !== undefined) ends[first[1]](first[0]);
    const held = api;
    await saySafe();
    const quiet = () => {
      expect(said()).toContain(safety.safeSaid);
      for (const old of [safety.failed, safety.sentBody, safety.sending]) expect(said()).not.toContain(old);
      expect(keptUnsentSos()).toBeNull();
    };
    quiet();
    vibrate.mockClear();
    for (const [number, end] of steps) {
      if (end === "fails") ends.fails(number);
      else going[number]?.resolve(Response.json(held, { status: 201 }));
      await pass(100);
      quiet();
    }
    await pass(20_000);
    quiet();
    expect(vibrate).not.toHaveBeenCalled();
  });
});

it("one still waiting for its place as they say they are safe never leaves: ops would be called again", async () => {
  await raise(1);
  Reflect.set(navigator, "geolocation", { getCurrentPosition: () => undefined });
  await raise(1);
  ends.answered(0);
  await saySafe();
  await pass(20_000);
  expect(paths.filter((path) => path === "/api/tech/sos")).toHaveLength(1);
  expect(api?.safe).toBe(true);
  expect(said()).toContain(safety.safeSaid);
});

it("says ops have one open, where one reached them only after they were told", async () => {
  await raise(2);
  ends.answered(0);
  await saySafe();
  ends.answered(1);
  await pass(100);
  expect(said()).toContain(safety.sentBody);
});

it("held again after they said so is another alarm, and its failure is said", async () => {
  await raise(2);
  ends.answered(0);
  await saySafe();
  await raise(1);
  expect(said()).toContain(safety.sending);
  ends.fails(1);
  await pass(100);
  expect(said()).not.toContain(safety.failed);
  api = null;
  ends.fails(2);
  await pass(100);
  expect(said()).toContain(safety.failed);
});

it("is felt once, however many are answered", async () => {
  await raise(3);
  for (const number of [1, 0, 2]) ends.answered(number);
  await pass(100);
  expect(vibrate).toHaveBeenCalledTimes(1);
});
