// Which Home the client app draws and keeps (apps/app/src/App.tsx, apps/app/src/api.ts), through its real service worker
// (apps/app/sw/sw.ts) and the real usage switch, on networks that answer late, out of order, half way or not at all:
// none of a person signed out.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Me } from "../../apps/app/src/api.ts";
import type { useSession } from "../../apps/app/src/session.ts";
import { contractChecked } from "./contract-fetch.ts";

const seen = vi.hoisted(() => ({
  session: null as ReturnType<typeof useSession> | null,
  /** Each Home drawn, as it took the last one's place. */
  drawn: [] as string[],
  /** Whether "No connection" stood at any time since this was last emptied. */
  cutOff: false,
  isMeasured: false,
  /** Whether the API has a session for them. */
  isIn: true,
}));
/** The app's own code, new with each page opened, so what one page counted is not the next one's. */
let api: typeof import("../../apps/app/src/api.ts");
let sessions: typeof import("../../apps/app/src/session.ts");
let switches: typeof import("../../apps/app/src/profile/UsageLine.tsx");
vi.mock("../../apps/app/src/home/HomeScreen.tsx", () => ({
  HomeScreen: () => {
    const session = sessions.useSession();
    seen.session = session;
    if (seen.drawn.at(-1) !== session.me.name) seen.drawn.push(session.me.name);
    seen.cutOff ||= session.offline;
    return createElement(
      "div",
      null,
      createElement("h1", null, session.me.name),
      createElement(switches.UsageLine, { measured: session.me.usage_measured, onSwitched: session.refresh }),
    );
  },
}));
vi.mock("../../apps/app/src/login/Login.tsx", () => ({
  Login: ({ onSignedIn }: { onSignedIn: () => void }) =>
    createElement(
      "button",
      {
        id: "sign-in",
        onClick: () => {
          seen.isIn = true;
          onSignedIn();
        },
      },
      "Sign in",
    ),
}));
vi.mock("@maneman/web-kit/usage", async (actual) => {
  const turned = (to: boolean) => () => {
    seen.isMeasured = to;
  };
  return {
    ...(await actual<typeof import("@maneman/web-kit/usage")>()),
    ...{ startUsage: vi.fn(), captureUsage: vi.fn(), forgetUsage: vi.fn() },
    ...{ identifyUsage: turned(true), resumeUsage: turned(true), stopUsage: turned(false) },
  };
});
/** The page's own, which the worker reads as each request comes. */
const ORIGIN = window.location.origin;
const VISIT = "11111111-1111-4111-8111-111111111111";

/** What the API holds: a word a letter longer for each write taken, and whether use is measured. */
let held: { word: string; measured: boolean };
/** A read answered at once whose body comes this much later, as on a signal that stalls. */
interface Stalls {
  readonly body: number;
  /** The signal goes then: said by the browser, or the body so far given as if it were whole, as WebKit has done. */
  readonly breaks?: "said" | "unsaid";
}
/** How long each read of Home from now on takes, the last one for all after it; null finds no network. */
let readsTake: (number | Stalls | null)[];
let writeTakes: number;
/** What a write answers: taken, refused, the session over, taken with its answer lost, or never sent. */
let write: "taken" | "refused" | "ended" | "lost" | "unsent";
/** The page open now, by number: one closed since is told nothing more. */
let page = 0;
let workers = 0;
let worker: Listener;
/** The phone: the one copy it keeps, no room for it, no cache at all, and how long it takes to open one and to save. */
let homesKept: Map<string, Response>;
let phone: { isFull: boolean; isShut: boolean; opens: () => number; saves: () => number; empties: () => number };
let root: Root;

const after = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
const me = (): Me => ({
  ...{ state: "nothing_booked", refers: false, name: held.word, first_name: held.word, initials: "MK" },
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
  usage_measured: held.measured,
  person_key: held.measured ? "a".repeat(32) : null,
});

/** A read as the API answers it: what stood when it was asked, however late it comes. */
async function readHome(): Promise<Response> {
  const isIn = seen.isIn;
  const body = JSON.stringify(me());
  const takes = readsTake.length > 1 ? readsTake.shift() : readsTake[0];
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
function forPage(answer: Response): Response {
  if (answer.type === "error") throw new TypeError("no network");
  const headers = new Headers(answer.headers);
  headers.set("Content-Type", "application/json");
  return new Response(answer.body, { status: answer.status, headers });
}

const refusal = (status: number, code: string) => Response.json({ error: { code, request_id: "r-1" } }, { status });

/** A write is done half way through its time, and answered at its end. */
async function answerWrite(url: string, init: RequestInit): Promise<Response> {
  const [now, takes] = [write, writeTakes];
  const isLogout = url.endsWith("/logout");
  const isUsage = url.endsWith("usage-measurement");
  await after(takes / 2);
  if (now === "taken" || now === "lost") {
    if (isUsage) held.measured = (JSON.parse(init.body as string) as { measured: boolean }).measured;
    if (isLogout) seen.isIn = false;
    else held.word = `${held.word}+`;
  }
  if (now === "ended") seen.isIn = false;
  const { measured } = held;
  await after(takes / 2);
  if (now === "lost" || now === "unsent") throw new TypeError("no network");
  if (now === "refused") return isLogout ? refusal(503, "unavailable") : refusal(400, "invalid_request");
  if (now === "ended") return refusal(401, "session_required");
  if (!isUsage) return new Response(null, { status: 204 });
  return Response.json({ measured, since: "2026-12-01T06:00:00.000Z" });
}

type Listener = (event: {
  request: Request;
  respondWith: (answer: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
}) => void;

/** What the page and the worker keep things in, as a browser's: what is put in a cache deleted since is gone with it. */
const cachesOfThePhone = () => {
  const match = (path: string) => Promise.resolve(homesKept.get(path)?.clone());
  // Two saves into one cache land in the order asked for.
  let saving: Promise<unknown> = Promise.resolve();
  const opened = (store: Map<string, Response>) => ({
    match,
    // It ends once the body has come whole.
    put: async (path: string, kept: Response) => {
      const text = await kept.text();
      const mine = saving.then(async () => {
        const takes = phone.saves();
        if (takes > 0) await after(takes);
        if (phone.isFull) throw new DOMException("no room", "QuotaExceededError");
        store.set(path, new Response(text, kept));
      });
      saving = mine.catch(() => undefined);
      return mine;
    },
  });
  return {
    match,
    open: async () => {
      const takes = phone.opens();
      if (takes > 0) await after(takes);
      if (phone.isShut) throw new DOMException("not here", "SecurityError");
      return opened(homesKept);
    },
    delete: async () => {
      const takes = phone.empties();
      if (takes > 0) await after(takes);
      if (phone.isShut) throw new DOMException("not here", "SecurityError");
      homesKept = new Map();
      return true;
    },
  };
};

/** The worker, in charge of the page, over what the phone keeps: started anew, it remembers nothing else. */
async function startWorker(): Promise<Listener> {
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
function whileOpen(answer: Promise<Response>, { signal }: RequestInit): Promise<Response> {
  const from = page;
  return new Promise<Response>((resolve, reject) => {
    const ifOpen =
      <T>(tell: (value: T) => void) =>
      (value: T) => {
        if (from === page) tell(value);
      };
    signal?.addEventListener("abort", () => {
      ifOpen(reject)(new DOMException("too long", "AbortError"));
    });
    answer.then(ifOpen(resolve), ifOpen(reject));
  });
}

/** The page's read of Home, through the worker. */
function throughWorker(path: string): Promise<Response> {
  const url = `${ORIGIN}${path}`;
  return new Promise<Response>((resolve, reject) => {
    worker({
      // The worker passes on the request it was given, read by its address here.
      request: Object.assign(new Request(url), { toString: () => url }),
      respondWith: (answer) => void answer.then(forPage).then(resolve, reject),
      waitUntil: vi.fn(),
    });
  });
}

/**
 * Lets `ms` go by, a tenth of a second at a time, with a turn of the real loop after each for the answers to be read, and
 * what changed drawn then, as a browser would.
 */
async function pass(ms: number): Promise<void> {
  for (let gone = 0; gone <= ms; gone += 100) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(gone === 0 ? 0 : 100);
      await new Promise((resolve) => setImmediate(resolve));
    });
  }
}
const shown = () => document.querySelector("h1")?.textContent ?? null;
function session() {
  if (seen.session === null) throw new Error("not signed in");
  return seen.session;
}
/** Home read again on a timer. */
const look = () => {
  session().refresh();
};
/** A press: sent, answered, and Home read again after it. */
const press = async () => {
  const { refresh } = session();
  if ((await api.api.removeFitCode(VISIT)).ok) refresh();
};
beforeEach(async () => {
  vi.useFakeTimers({
    now: new Date("2026-12-10T06:00:00Z"),
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const marks = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => marks.get(key) ?? null,
    setItem: (key: string, value: string) => marks.set(key, value),
    removeItem: (key: string) => marks.delete(key),
  });
  held = { word: "Home", measured: true };
  [readsTake, writeTakes, write] = [[100], 100, "taken"];
  Object.assign(seen, { session: null, drawn: [], cutOff: false, isMeasured: false, isIn: true });
  homesKept = new Map();
  phone = { isFull: false, isShut: false, opens: () => 0, saves: () => 0, empties: () => 0 };
  worker = await startWorker();
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (asked: unknown, init) => {
      if (typeof asked !== "string") return readHome();
      return whileOpen((init.method ?? "GET") === "GET" ? throughWorker(asked) : answerWrite(asked, init), init);
    }),
  );
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  close();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(within = 500): Promise<void> {
  vi.resetModules();
  [api, sessions, switches] = await Promise.all([
    import("../../apps/app/src/api.ts"),
    import("../../apps/app/src/session.ts"),
    import("../../apps/app/src/profile/UsageLine.tsx"),
  ]);
  const { App } = await import("../../apps/app/src/App.tsx");
  act(() => {
    root.render(createElement(App, { linked: null as never }));
  });
  await pass(within);
}
function close(): void {
  page += 1;
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  Object.assign(seen, { session: null, drawn: [], cutOff: false, isMeasured: false });
  root = createRoot(document.body.appendChild(document.createElement("div")));
}
/** The app closed, and opened again with no signal. */
async function openAgainOffline(): Promise<void> {
  close();
  readsTake = [null];
  await open();
}

// ---- Signed out ---------------------------------------------------------------

it.each([
  { still: "not answered", takes: 2_000, saves: 0 },
  { still: "half way", takes: { body: 2_000 }, saves: 0 },
  { still: "being saved", takes: 100, saves: 2_000 },
])("keeps no Home of a person who signed out while one was $still", async ({ takes, saves }) => {
  await open();
  readsTake = [takes];
  phone.saves = () => saves;
  look();
  await pass(200);
  void session().logOut();
  await pass(5_000);
  expect(homesKept.size).toBe(0);
  await openAgainOffline();
  expect(seen.drawn).toEqual([]);
});

it.each([
  { phoneIs: "empties what it keeps", isShut: false },
  { phoneIs: "will not", isShut: true },
])(
  "draws no Home of a person whose app was closed before the log out was answered, where the phone $phoneIs",
  async ({ isShut }) => {
    await open();
    writeTakes = 5_000;
    void session().logOut();
    await pass(200);
    // A timer's read, before the API has logged them out.
    look();
    await pass(500);
    phone.isShut = isShut;
    await openAgainOffline();
    expect(seen.drawn).toEqual([]);
    // The log out reaches the API all the same.
    await pass(6_000);
    phone.isShut = false;
    await openAgainOffline();
    expect([seen.drawn, homesKept.size]).toEqual([[], 0]);
  },
);

it("draws no Home of a person signed out by a log out whose answer was lost", async () => {
  await open();
  [write, readsTake] = ["lost", [null]];
  void session().logOut();
  await pass(500);
  await openAgainOffline();
  expect([seen.drawn, homesKept.size]).toEqual([[], 0]);
});

it("shows the login once Home says a log out went through whose answer was lost", async () => {
  await open();
  write = "lost";
  void session().logOut();
  await pass(500);
  expect(shown()).toBeNull();
});

it("opens on Home for a person whose log out never reached the API, once Home has come since", async () => {
  await open();
  [write, readsTake] = ["unsent", [null]];
  void session().logOut();
  await pass(500);
  readsTake = [100];
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await pass(500);
  await openAgainOffline();
  expect(shown()).toBe("Home");
});

it.each([
  { closed: "after", waits: 1_500 },
  { closed: "before", waits: 300 },
])("draws no Home after a second log out, the first’s answer lost, closed $closed its answer", async ({ waits }) => {
  await open();
  [write, readsTake, writeTakes] = ["unsent", [600, 100], 100];
  void session().logOut();
  await pass(200);
  [write, writeTakes] = ["taken", 1_000];
  void session().logOut();
  // The Home read for the first comes fresh while the second is out.
  await pass(waits + 400);
  await openAgainOffline();
  expect([seen.drawn, homesKept.size]).toEqual([[], 0]);
  expect(document.querySelector("#sign-in")).not.toBeNull();
});

it("opens on Home for a person signed in again, the app closed before it was drawn", async () => {
  await open();
  void session().logOut();
  await pass(500);
  readsTake = [1_000];
  act(() => {
    document.querySelector<HTMLElement>("#sign-in")?.click();
  });
  await pass(200);
  close();
  await pass(1_500);
  await openAgainOffline();
  expect(shown()).toBe("Home");
});

it("keeps Home where the log out was refused", async () => {
  await open();
  write = "refused";
  void session().logOut();
  await pass(500);
  expect(shown()).toBe("Home");
  await openAgainOffline();
  expect(shown()).toBe("Home");
});

it("keeps no Home of a session ended elsewhere, met while one was on its way", async () => {
  await open();
  readsTake = [2_000];
  look();
  write = "ended";
  void press();
  await pass(3_000);
  expect([shown(), homesKept.size]).toEqual([null, 0]);
  await openAgainOffline();
  expect(seen.drawn).toEqual([]);
});

it("draws nothing the last person’s session asked for in the next one’s", async () => {
  await open();
  readsTake = [8_000, 100];
  look();
  await pass(100);
  void session().logOut();
  await pass(300);
  expect(shown()).toBeNull();
  held.word = "Next";
  seen.drawn = [];
  act(() => {
    document.querySelector<HTMLElement>("#sign-in")?.click();
  });
  await pass(12_000);
  expect(seen.drawn).toEqual(["Next"]);
  await openAgainOffline();
  expect(seen.drawn).toEqual(["Next"]);
});
