// A chat's replies by chance, the same for each seed: Send again (apps/ops/src/care/SendAgain.tsx) and the reply box with
// the same words, each answered, failed at the provider, refused, its answer lost, or lost on its way there, while a
// colleague's window sends the same one again and the client writes. The API here keeps a key's success and frees one
// refused (src/http/idempotency.ts), as the real one does. Everyone in it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Thread } from "../../apps/ops/src/care/Thread.tsx";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { ARJUN } from "./ops-messages-fixtures.ts";
import { answered } from "./render-hook.ts";

drawMessages();

const WORDS = "Yes, 6:00 pm works.";
const START = Date.parse("2026-09-21T06:00:00Z");
/** How a send goes. */
const WAYS = ["sent", "failed", "refused", "answer lost", "never arrived"] as const;

interface Said {
  readonly kind: "in" | "out";
  readonly at: string;
  readonly delivery: "sent" | "failed" | null;
  /** The key it was sent by. */
  readonly key: string;
}

let page: HTMLDivElement;
let root: Root;
/** The API's side: what was said, and what each key was answered with. */
let said: Said[];
let byKey: Map<string, object>;
let goes: (typeof WAYS)[number];
/** Whether a colleague's window sends the same reply again just before ours arrives. */
let isBeaten: boolean;
let minute: number;
/** What the reply box was told of its last press, by the key it went by. */
let boxKeys: string[];

const threadNow = () => ({
  ...{ conversation: ARJUN, close_reason: null, piece_report: null },
  items: said.map(({ kind, at, delivery }) => ({
    ...{ kind, at, delivery, author: kind === "in" ? "client" : "care@maneman.test", text: WORDS },
    ...{ delivered_at: null, read_at: null, photo: null },
    refusal: delivery === "failed" ? { code: "131047" } : null,
  })),
});

function say(kind: Said["kind"], delivery: Said["delivery"], key = "") {
  minute += 1;
  said.push({ kind, delivery, key, at: new Date(START + minute * 60_000).toISOString() });
}

/** One send at the API: a key's success is answered again, and nothing is sent twice by it. */
function take(key: string, way: typeof goes): Response | null {
  if (way === "never arrived") return null;
  if (!byKey.has(key)) {
    if (way === "refused") {
      return Response.json({ error: { code: "window_closed", request_id: "r-1" } }, { status: 409 });
    }
    say("out", way === "failed" ? "failed" : "sent", key);
    byKey.set(key, threadNow());
  }
  return way === "answer lost" ? null : Response.json(byKey.get(key));
}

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

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(START), toFake: ["Date"] });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  said = [];
  byKey = new Map();
  boxKeys = [];
  minute = 0;
  isBeaten = false;
  say("out", "failed", "the first");
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (init?.method === "POST" && pathname.endsWith("/replies")) {
        const key = new Headers(init.headers).get("Idempotency-Key") ?? crypto.randomUUID();
        if (isBeaten) take(againKey(), "sent");
        if (pressed === "box") boxKeys.push(key);
        met.add(`${pressed}, ${goes}`);
        const answer = take(key, goes);
        return answer === null ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(answer);
      }
      if (pathname === `/api/conversations/${ARJUN.id}`) return Promise.resolve(Response.json(threadNow()));
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

let pressed: "again" | "box";
const newest = () => said.findLast(({ kind }) => kind === "out");
/** The key any window sends the newest reply again by. */
const againKey = () => `again-${ARJUN.id}-${newest()?.at ?? ""}`;
const button = (words: string) =>
  [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === words);

async function press(words: string, from: typeof pressed) {
  pressed = from;
  await act(async () => {
    button(words)?.click();
    await answered();
  });
}

function type(words: string) {
  const box = document.body.querySelector("textarea");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, words);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Every way a send went in the runs, by where it was pressed. */
const met = new Set<string>();
const SEEDS = Array.from({ length: 60 }, (_, seed) => seed + 1);

it.each(SEEDS)("a reply reaches the client once for each time it was meant, seed %i", async (seed) => {
  const next = numbers(seed);
  const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)] as T;
  act(() => {
    root.render(createElement(Thread, { conversation: ARJUN }));
  });
  await answered();
  /** The key of the box's last press, where its answer was lost. */
  let lostKey: string | null = null;
  for (let step = 0; step < 10; step += 1) {
    goes = pick(WAYS);
    isBeaten = false;
    const did = pick(["again", "again", "box", "client writes"] as const);
    if (did === "client writes") say("in", null);
    if (did === "again" && button(copy.thread.sendAgain) !== undefined) {
      const stood = newest();
      isBeaten = next() < 0.3;
      const before = said.filter(({ kind }) => kind === "out").length;
      await press(copy.thread.sendAgain, "again");
      const after = said.filter(({ kind }) => kind === "out").length;
      // Whoever pressed, and however often: one more message at most for the reply that failed.
      expect(after - before, `step ${String(step)}`).toBeLessThanOrEqual(1);
      if (stood?.delivery === "sent") expect(after, "nothing goes after one that went").toBe(before);
    }
    if (did === "box") {
      type(WORDS);
      const before = said.length;
      const answeredBefore = new Set(byKey.keys());
      await press(copy.compose.send, "box");
      const key = boxKeys.at(-1) ?? "";
      // The same words written in the box are another reply, never one sent again; and pressed again after an answer
      // that was lost they go by the key they went by, whatever the chat has shown since.
      expect(key, `step ${String(step)}`).not.toContain("again-");
      if (lostKey !== null) expect(key, `step ${String(step)}`).toBe(lostKey);
      lostKey = goes === "answer lost" || goes === "never arrived" ? key : null;
      const isNew = !answeredBefore.has(key);
      if (isNew && (goes === "sent" || goes === "failed")) expect(said.length).toBe(before + 1);
    }
  }
  const keys = said.filter(({ kind }) => kind === "out").map(({ key }) => key);
  expect(new Set(keys).size).toBe(keys.length);
});

it("met every way a send goes, from both places", () => {
  expect([...met].sort()).toEqual(["again", "box"].flatMap((from) => WAYS.map((way) => `${from}, ${way}`)).sort());
});
