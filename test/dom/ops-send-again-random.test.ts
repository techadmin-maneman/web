// A chat's replies by chance, the same for each seed: Send again (apps/ops/src/care/SendAgain.tsx) and the reply box with
// the same words, each answered, failed at the provider, refused, its answer lost, or lost on its way there, while a
// colleague's window sends the same one again, the client writes and another chat is opened. The API here keeps a key's success and frees one
// refused (src/http/idempotency.ts), as the real one does. Everyone in it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Thread } from "../../apps/ops/src/care/Thread.tsx";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { ARJUN, STRANGER } from "./ops-messages-fixtures.ts";
import { answered } from "./render-hook.ts";

drawMessages();

const WORDS = "Yes, 6:00 pm works.";
const START = Date.parse("2026-09-21T06:00:00Z");
const ME = "care@maneman.test";
const SIGNED_IN = {
  ...{ signed_in_as: ME, sign_out: null, cities: [], every_city: true },
  staff: { enforced: false, listed: true, roles: [], may_call: [] },
};
/** How a send goes. */
const WAYS = ["sent", "failed", "refused", "answer lost", "never arrived"] as const;

interface Said {
  readonly kind: "in" | "out";
  readonly at: string;
  readonly delivery: "sent" | "failed" | null;
  /** The key it was sent by. */
  readonly key: string;
}

/** A chat of its own for each test, as a lost reply is kept for the page's life. */
let chat = ARJUN;
let chats = 0;
let page: HTMLDivElement;
let root: Root;
/** The API's side: what was said, and what each key was answered with. */
let said: Said[];
let byKey: Map<string, ReturnType<typeof threadNow>>;
let goes: (typeof WAYS)[number];
/** Whether a colleague's window sends the same reply again just before ours arrives. */
let isBeaten: boolean;
/** Whether answers wait, and the one waiting, lost when called. */
let isHeld: boolean;
let lose: () => void;
let minute: number;
/** What the reply box was told of its last press, by the key it went by. */
let boxKeys: string[];
/** The box's reply whose answer was lost: its key, and when each reply the chat showed as it was pressed went. */
let lost: { readonly key: string; readonly before: ReadonlySet<string> } | null;
/** When each reply in the chat's last read went. */
let shown: readonly string[];

const threadNow = () => ({
  ...{ conversation: chat, close_reason: null, piece_report: null },
  items: said.map(({ kind, at, delivery }) => ({
    ...{ kind, at, delivery, author: kind === "in" ? "client" : ME, text: WORDS },
    ...{ delivered_at: null, read_at: null, photo: null },
    refusal: delivery === "failed" ? { code: "131047" } : null,
  })),
});

function say(kind: Said["kind"], delivery: Said["delivery"], key = "") {
  minute += 1;
  said.push({ kind, delivery, key, at: new Date(START + minute * 60_000).toISOString() });
}

const box = () => document.body.querySelector("textarea");
/** Whether the box is on Note. */
let isNote: boolean;

/** A lost reply the chat shows is answered by it, but where its words may yet be sent from the box. */
function settle(): void {
  const words = box()?.value ?? "";
  if (words !== "" && (isNote || words !== WORDS)) return;
  if (shown.some((at) => lost?.before.has(at) === false)) lost = null;
}

/** The chat as our page is given it, a colleague's window not. */
function give(body: ReturnType<typeof threadNow>): Response {
  shown = body.items.filter(({ kind }) => kind === "out").map(({ at }) => at);
  settle();
  return Response.json(body);
}

/** One send at the API: a key's success is answered again, and nothing is sent twice by it. */
function take(key: string, way: typeof goes): Response | ReturnType<typeof threadNow> | null {
  if (way === "never arrived") return null;
  if (!byKey.has(key)) {
    if (way === "refused") {
      return Response.json({ error: { code: "window_closed", request_id: "r-1" } }, { status: 409 });
    }
    say("out", way === "failed" ? "failed" : "sent", key);
    byKey.set(key, threadNow());
  }
  return way === "answer lost" ? null : (byKey.get(key) ?? null);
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
  chats += 1;
  chat = { ...ARJUN, id: `8c1d9f4b-5e6a-4b7c-9d8e-${String(chats).padStart(12, "0")}` };
  said = [];
  byKey = new Map();
  boxKeys = [];
  lost = null;
  shown = [];
  minute = 0;
  isBeaten = false;
  isHeld = false;
  isNote = false;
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
        if (isHeld) {
          return new Promise<Response>((_give, fail) => {
            lose = () => {
              fail(new TypeError("Failed to fetch"));
            };
          });
        }
        if (answer === null) return Promise.reject(new TypeError("Failed to fetch"));
        return Promise.resolve(answer instanceof Response ? answer : give(answer));
      }
      if (pathname === "/api/whoami") return Promise.resolve(Response.json(SIGNED_IN));
      if (pathname === `/api/conversations/${chat.id}`) return Promise.resolve(give(threadNow()));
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
const againKey = () => `again-${chat.id}-${newest()?.at ?? ""}`;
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
  const at = box();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(at, words);
    at?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const open = async (conversation: typeof ARJUN) => {
  act(() => {
    root.render(createElement(Thread, { key: conversation.id, conversation }));
  });
  await answered();
};

/** Send again, its answer lost only once `meanwhile` is over. */
async function pressAgainLate(meanwhile: () => Promise<void>) {
  isHeld = true;
  await press(copy.thread.sendAgain, "again");
  isHeld = false;
  await meanwhile();
  await act(async () => {
    lose();
    await answered();
  });
}

const turnTo = (words: string) => {
  isNote = words === copy.compose.noteMode;
  act(() => {
    button(words)?.click();
  });
};

/** The chat read again while the box is on Note, or its words are half changed; then the box as it was. */
async function readMeanwhile(onNote: boolean) {
  if (onNote) turnTo(copy.compose.noteMode);
  else type(`${WORDS} S`);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await answered();
  });
  if (onNote) turnTo(copy.compose.label);
  else type(WORDS);
}

const sendInBox = async (way: typeof goes) => {
  goes = way;
  type(WORDS);
  await press(copy.compose.send, "box");
};

/** What reached the client since the reply that failed. */
const reached = () => said.filter(({ kind, delivery }) => kind === "out" && delivery === "sent").length;

it.each([
  ["pressed again before the chat shows it goes once", () => Promise.resolve(), 1],
  // Another chat and back: the lost one shows now, and Send again went from the failed one.
  ["and the same words written once the chat shows it are two", () => open(STRANGER).then(() => open(chat)), 2],
])("a reply whose answer was lost, beneath a failed one of the same words, %s", async (_what, meanwhile, times) => {
  await open(chat);
  await sendInBox("answer lost");
  await meanwhile();
  await sendInBox("sent");
  expect(reached()).toBe(times);
});

it.each([
  ["the button went", () => sendInBox("sent"), 2],
  ["another chat was opened", () => open(STRANGER), 1],
])("the same words are a new reply after Send again's answer was lost once %s", async (_when, meanwhile, before) => {
  await open(chat);
  goes = "sent";
  await pressAgainLate(meanwhile);
  await open(chat);
  expect(reached()).toBe(before);
  await sendInBox("sent");
  expect(reached()).toBe(before + 1);
  expect(document.body.textContent).toContain(copy.compose.sent);
});

it("Send again pressed twice, its first answer lost, is one message", async () => {
  await open(chat);
  goes = "answer lost";
  await press(copy.thread.sendAgain, "again");
  if (button(copy.thread.sendAgain) !== undefined) await press(copy.thread.sendAgain, "again");
  expect(reached()).toBe(1);
});

/** Every way a send went in the runs, by where it was pressed. */
const met = new Set<string>();
const SEEDS = Array.from({ length: 60 }, (_, seed) => seed + 1);

it.each(SEEDS)("a reply reaches the client once for each time it was meant, seed %i", async (seed) => {
  const next = numbers(seed);
  const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)] as T;
  await open(chat);
  /** Each key the box's presses went by. */
  const boxed = new Set<string>();
  for (let step = 0; step < 10; step += 1) {
    goes = pick(WAYS);
    isBeaten = false;
    const did = pick([
      "again",
      "again",
      "again late",
      "box",
      "client writes",
      "another chat",
      "read meanwhile",
    ] as const);
    if (did === "client writes") say("in", null);
    if (did === "another chat") {
      await open(STRANGER);
      await open(chat);
    }
    if (did === "read meanwhile" && box()?.value === WORDS) await readMeanwhile(next() < 0.5);
    if (did === "again late" && button(copy.thread.sendAgain) !== undefined) {
      await pressAgainLate(() => open(STRANGER));
      await open(chat);
    }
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
      const waiting = lost;
      const seen = new Set(shown);
      await press(copy.compose.send, "box");
      const key = boxKeys.at(-1) ?? "";
      // The same words written in the box are another reply, never one sent again; and pressed again after an answer
      // that was lost they go by the key they went by, until the chat has shown the reply that was lost.
      expect(key, `step ${String(step)}`).not.toContain("again-");
      if (waiting === null) expect(boxed, `step ${String(step)}`).not.toContain(key);
      else expect(key, `step ${String(step)}`).toBe(waiting.key);
      boxed.add(key);
      // "Sent." is said only of a reply the client has.
      if (goes === "sent") expect(said.map((each) => each.key)).toContain(key);
      const isLost = goes === "answer lost" || goes === "never arrived";
      lost = isLost ? (waiting ?? { key, before: seen }) : null;
      settle();
      if (isLost && next() < 0.7) await readMeanwhile(next() < 0.5);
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
