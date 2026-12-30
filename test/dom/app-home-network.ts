// The network, the API and the phone that the client app's Home is tested on (./app-home-drawn.test.ts), and its real
// service worker (apps/app/sw/sw.ts) between them, each as a browser's is where it matters to a Home that comes late.

import { act } from "react";
import { vi } from "vitest";
import type { Me } from "../../apps/app/src/api.ts";
import { spoiltOnItsWay } from "./contract-fetch.ts";

/** How it all stands, which a test sets. */
interface Net {
  /** What the API holds: a word a letter longer for each write taken, and whether use is measured. */
  held: { word: string; measured: boolean };

  /** How long each read of Home from now on takes, the last one for all after it; null finds no network. */
  readsTake: (number | Stalls | null)[];

  writeTakes: number;

  /**
   * What a write answers: taken, refused, denied by something before the API, the session over, taken with its answer lost or a failure
   * said, or never sent.
   */
  write: "taken" | "refused" | "denied" | "ended" | "lost" | "failed" | "unsent";

  /** How the API says a write is taken: with nothing, or with what it made, which no test here reads. */
  says: 200 | 204;

  /** The word as of the last write the page was told of, by its length. */
  told: number;

  writesOut: number;

  /** Whether the next person's code is right, and its answer reaches them. */
  code: "right" | "lost" | "wrong";

  /** How many log outs were sent, heard or not. */
  logOutsSent: number;

  /** How many times the API was asked for Home. */
  homesAsked: number;

  /** How many times the phone is still emptying what it keeps. */
  emptying: number;

  /** The page open now, by number: one closed since is told nothing more. */
  page: number;

  /** The clock the network goes by, whichever page is open. */
  timer: (run: () => void, ms?: number) => unknown;

  /** What the worker has asked the browser to wait for: it is not stopped till then. */
  waiting: number;

  worker: Listener;

  /** The phone: the one copy it keeps, no room for it, no cache at all, and how long it takes to open one and to save. */
  homesKept: Map<string, Response>;

  phone: { isFull: boolean; isShut: boolean; opens: () => number; saves: () => number; empties: () => number };

  /** Whether the API has a session for them. */
  isIn: boolean;
}
export const net = { page: 0 } as Net;

/** The page's own, which the worker reads as each request comes. */
export const ORIGIN = window.location.origin;
/** A read answered at once whose body comes this much later, as on a signal that stalls. */
export interface Stalls {
  readonly body: number;
  /** The signal goes then: said by the browser, or the body so far given as if it were whole, as WebKit has done. */
  readonly breaks?: "said" | "unsaid";
}
let workers = 0;

export const after = (ms: number) =>
  new Promise<void>((resolve) => {
    net.timer(resolve, ms);
  });
export const me = (): Me => ({
  ...{ state: "nothing_booked", refers: false, name: net.held.word, first_name: net.held.word, initials: "MK" },
  ...{ consultation: null, next_visit: null, own_patch: null, add_ons_asked: [], questions: null, consulted: null },
  ...{ being_booked: null, first_fit_held: false, visit_held: false, custom_order_to_pay: false, remake: null },
  ...{ missed_visit: null, payment_owed: null, alerts_unread: 0, issues_open: 0, look_to_show: null, credits: null },
  ...{ prompt: null, invoice: null, guarantee_days: 14, hair_system: null, own_hair_patch: null, pending_invite: null },
  booking: {
    ...{ self_serve: true, pay_before_fit: true, self_serve_kinds: [], types: [], services: [] },
    ...{ one_visit: null, next: null },
  },
  care_hours: { opens: 10, closes: 19, opens_minute: 600, closes_minute: 1140, first_reply: 60 },
  answers_within: { grievance_days: 30, deletion_days: 30, invoices_kept_years: 8 },
  referral_reward: { referrer_visits: 1, friend_visits: 1, valid_days: 90 },
  usage_measured: net.held.measured,
  person_key: net.held.measured ? "a".repeat(32) : null,
});

/** A read as the API answers it: what stood when it was asked, however late it comes. */
export async function readHome(): Promise<Response> {
  net.homesAsked += 1;
  const isIn = net.isIn;
  const body = JSON.stringify(me());
  const takes = net.readsTake.length > 1 ? net.readsTake.shift() : net.readsTake[0];
  if (takes === null || takes === undefined) throw new TypeError("no network");
  if (typeof takes === "number") await after(takes);
  if (!isIn) return refusal(401, "session_required");
  const { body: late = 0, breaks } = typeof takes === "number" ? {} : takes;
  const stream = new ReadableStream({
    start: async (sent) => {
      if (late > 0) await after(late);
      if (breaks === "said") {
        sent.error(new TypeError("no network"));
        return;
      }
      sent.enqueue(new TextEncoder().encode(breaks === "unsaid" ? body.slice(0, 40) : body));
      sent.close();
    },
  });
  // Of no type yet, so the contract's check hands it to the worker as it comes, its body still on its way.
  return new Response(stream);
}

/** The worker's answer as the page is given it, its body held to the contract: a failed one is no network, as in a browser. */
export function forPage(answer: Response): Response {
  if (answer.type === "error") throw new TypeError("no network");
  const headers = new Headers(answer.headers);
  headers.set("Content-Type", "application/json");
  return new Response(answer.body, { status: answer.status, headers });
}

export const refusal = (status: number, code: string) =>
  Response.json({ error: { code, request_id: "r-1" } }, { status });

/** The right code: the next person's session, from half way through, whatever other writes answer. */
async function answerCode(): Promise<Response> {
  await after(50);
  if (net.code === "wrong") return Response.json({ verified: false, attempts_left: 2 });
  if (net.write !== "unsent") net.isIn = true;
  await after(50);
  if (net.code === "lost") throw new TypeError("no network");
  return Response.json({ verified: true, first_name: "Kabir" });
}

/** A write is done half way through its time, and answered at its end. */
export async function answerWrite(url: string, init: RequestInit): Promise<Response> {
  const [now, takes] = [net.write, net.writeTakes];
  const isLogout = url.endsWith("/logout");
  if (isLogout) net.logOutsSent += 1;
  if (url.endsWith("/verify")) return answerCode();
  const isUsage = url.endsWith("usage-measurement");
  net.writesOut += 1;
  await after(takes / 2);
  if (now === "taken" || now === "lost" || now === "failed") {
    if (isUsage) net.held.measured = (JSON.parse(init.body as string) as { measured: boolean }).measured;
    if (isLogout) net.isIn = false;
    else net.held.word = `${net.held.word}+`;
  }
  if (now === "ended") net.isIn = false;
  const [at, measured] = [net.held.word.length, net.held.measured];
  await after(takes / 2);
  net.writesOut -= 1;
  if (now === "lost" || now === "unsent") throw new TypeError("no network");
  if (now === "refused") return isLogout ? refusal(503, "unavailable") : refusal(400, "invalid_request");
  if (now === "denied") return spoiltOnItsWay(403);
  if (now === "failed") return refusal(503, "unavailable");
  if (now === "ended") return refusal(401, "session_required");
  if (!isLogout) net.told = at;
  if (!isUsage) return net.says === 204 || isLogout ? new Response(null, { status: 204 }) : new Response("{}");
  return Response.json({ measured, since: "2026-12-01T06:00:00.000Z" });
}

type Listener = (event: {
  request: Request;
  respondWith: (answer: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
}) => void;

/** What the page and the worker keep things in, as a browser's: what is put in a cache deleted since is gone with it. */
export const cachesOfThePhone = () => {
  const match = (path: string) => Promise.resolve(net.homesKept.get(path)?.clone());
  // Two saves into one cache land in the order asked for.
  let saving: Promise<unknown> = Promise.resolve();
  const opened = (store: Map<string, Response>) => ({
    match,
    // It ends once the body has come whole.
    put: async (path: string, kept: Response) => {
      const text = await kept.text();
      const mine = saving.then(async () => {
        const takes = net.phone.saves();
        if (takes > 0) await after(takes);
        if (net.phone.isFull) throw new DOMException("no room", "QuotaExceededError");
        store.set(path, new Response(text, kept));
      });
      saving = mine.catch(() => undefined);
      return mine;
    },
  });
  return {
    match,
    open: async () => {
      const takes = net.phone.opens();
      if (takes > 0) await after(takes);
      if (net.phone.isShut) throw new DOMException("not here", "SecurityError");
      return opened(net.homesKept);
    },
    delete: async () => {
      const takes = net.phone.empties();
      net.emptying += 1;
      if (takes > 0) await after(takes);
      net.emptying -= 1;
      if (net.phone.isShut) throw new DOMException("not here", "SecurityError");
      net.homesKept = new Map();
      return true;
    },
  };
};

/** The worker, in charge of the page, over what the phone keeps: started anew, it remembers nothing else. */
export async function startWorker(): Promise<Listener> {
  let answers: Listener | undefined;
  vi.stubGlobal("caches", cachesOfThePhone());
  vi.stubGlobal("MM_PRECACHE", []);
  vi.stubGlobal("MM_VERSION", "test");
  const real = window.self;
  vi.stubGlobal("self", {
    location: { origin: ORIGIN },
    addEventListener: (name: string, listener: Listener) => {
      if (name === "fetch") answers = listener;
    },
  });
  // Named in a variable, as the worker is typed as a worker's code and the page's is not; and each time anew.
  workers += 1;
  const at = `../../apps/app/sw/sw.ts?${String(workers)}`;
  await import(/* @vite-ignore */ at);
  vi.stubGlobal("self", real);
  if (answers === undefined) throw new Error("the worker answers nothing");
  return answers;
}

/** An answer for as long as the page is open, and has the patience for it. */
export function whileOpen(answer: Promise<Response>, { signal }: RequestInit): Promise<Response> {
  const from = net.page;
  return new Promise<Response>((resolve, reject) => {
    const ifOpen =
      <T>(tell: (value: T) => void) =>
      (value: T) => {
        if (from === net.page) tell(value);
      };
    signal?.addEventListener("abort", () => {
      ifOpen(reject)(new DOMException("too long", "AbortError"));
    });
    answer.then(ifOpen(resolve), ifOpen(reject));
  });
}

/** The page's read of Home, through the worker. */
export function throughWorker(path: string): Promise<Response> {
  const url = `${ORIGIN}${path}`;
  return new Promise<Response>((resolve, reject) => {
    net.worker({
      // The worker passes on the request it was given, read by its address here.
      request: Object.assign(new Request(url), { toString: () => url }),
      respondWith: (answer) => void answer.then(forPage).then(resolve, reject),
      waitUntil: (work) => {
        net.waiting += 1;
        void work.then(() => {
          net.waiting -= 1;
        });
      },
    });
  });
}

/**
 * Lets `ms` go by, a tenth of a second at a time, with a turn of the real loop after each for the answers to be read, and
 * what changed drawn then, as a browser would.
 */
export async function pass(ms: number): Promise<void> {
  for (let gone = 0; gone <= ms; gone += 100) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(gone === 0 ? 0 : 100);
      await new Promise((resolve) => setImmediate(resolve));
    });
  }
}

/** The same draws each time for a seed. */
export const randomOf = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

/** What the phone remembers for the app beside its caches. */
export function marksOfThePhone() {
  const marks = new Map<string, string>();
  return {
    getItem: (key: string) => marks.get(key) ?? null,
    setItem: (key: string, value: string) => marks.set(key, value),
    removeItem: (key: string) => marks.delete(key),
  };
}

/** The browser's locks, one at a time over its windows. A closed page lets go of its own; one asleep never does. */
export function locksOfTheBrowser() {
  let holder: object | null = null;
  const waiting: (() => void)[] = [];
  const letGo = (of: object) => {
    if (holder !== of) return;
    holder = null;
    waiting.shift()?.();
  };
  type Work = (lock: object | null) => Promise<unknown>;
  const request = async (_name: string, asked: { ifAvailable?: boolean; signal?: AbortSignal }, work: Work) => {
    if (holder !== null && asked.ifAvailable === true) return work(null);
    if (holder !== null)
      await new Promise<void>((resolve, reject) => {
        waiting.push(resolve);
        asked.signal?.addEventListener("abort", () => {
          waiting.splice(waiting.indexOf(resolve), 1);
          reject(new DOMException("too long", "AbortError"));
        });
      });
    const mine = {};
    holder = mine;
    try {
      return await work(mine);
    } finally {
      letGo(mine);
    }
  };
  return {
    request,
    /** Every page closed: what they held is free. */
    closed: () => {
      waiting.length = 0;
      holder = null;
    },
    /** Another window takes it, and falls asleep. */
    asleep: () => {
      holder = {};
    },
  };
}

/** A closed app's own timers stop with it, from the page open now on; the network's go on. */
export function stopWithThePage(): void {
  const [page, timer] = [net.page, net.timer];
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) =>
    timer(() => {
      if (page === net.page) run();
    }, ms),
  );
}

/** A client signed in, on a quick network, with a phone that keeps nothing yet. */
export function begin(): void {
  net.timer = setTimeout;
  net.held = { word: "Home", measured: true };
  [net.readsTake, net.writeTakes, net.write, net.told] = [[100], 100, "taken", 0];
  [net.says, net.writesOut, net.homesAsked, net.emptying, net.waiting] = [204, 0, 0, 0, 0];
  net.homesKept = new Map();
  [net.isIn, net.code, net.logOutsSent] = [true, "right", 0];
  net.phone = { isFull: false, isShut: false, opens: () => 0, saves: () => 0, empties: () => 0 };
}
