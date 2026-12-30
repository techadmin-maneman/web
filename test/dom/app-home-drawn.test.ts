// Which Home the client app draws (apps/app/src/App.tsx, lib/home-reads.ts), through its real service worker
// (apps/app/sw/sw.ts), on networks that answer late, out of order or not at all: never one from before what the client
// last did, and never none for long.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Me } from "../../apps/app/src/api.ts";
import { useSession } from "../../apps/app/src/session.ts";
import { contractChecked } from "./contract-fetch.ts";

const seen = vi.hoisted(() => ({
  session: null as ReturnType<typeof useSession> | null,
  /** Each Home drawn, as it took the last one's place. */
  drawn: [] as { name: string; key: string | null }[],
  keys: [] as (string | null)[],
}));
vi.mock("../../apps/app/src/home/HomeScreen.tsx", () => ({
  HomeScreen: () => {
    seen.session = useSession();
    const { name, person_key: key } = seen.session.me;
    if (seen.drawn.at(-1)?.name !== name) seen.drawn.push({ name, key });
    return createElement("h1", null, name);
  },
}));
vi.mock("../../apps/app/src/login/Login.tsx", () => ({
  Login: ({ onSignedIn }: { onSignedIn: () => void }) => createElement("button", { onClick: onSignedIn }, "Sign in"),
}));
vi.mock("../../apps/app/src/lib/usage.ts", () => ({
  usage: vi.fn(),
  useUsage: (now: { kind: string; key?: string | null } | null) => {
    if (now?.kind === "in" && seen.keys.at(-1) !== now.key) seen.keys.push(now.key ?? null);
  },
}));
const { App } = await import("../../apps/app/src/App.tsx");
const { api } = await import("../../apps/app/src/api.ts");

/** The page's own, which the worker reads as each request comes. */
const ORIGIN = window.location.origin;
const VISIT = "11111111-1111-4111-8111-111111111111";

/** What the API holds: a word that says which Home is which, and whether use is measured. */
let held: { word: string; measured: boolean };
/** A read answered at once whose body comes this much later, as on a signal that stalls. */
interface Stalls {
  readonly body: number;
  /** The signal goes then, with the body still on its way. */
  readonly breaks?: true;
}
/** How long each read of Home from now on takes, the last one for all after it; null never answers. */
let readsTake: (number | Stalls | null)[];
let writeTakes: number;
/** What a write answers: taken, refused, or taken with its answer lost. */
let write: "taken" | "refused" | "lost";
let workers = 0;
/** What the worker has asked the browser to wait for: it is not stopped till then. */
let out = 0;
let worker: Listener;
let homesKept: Map<string, Response>;
/** Each Home kept since there was none, by how long its word is. */
let copies: number[];
/** The phone has no room to keep anything. */
let isFull: boolean;
/** How long the phone takes to keep the next one. */
let keepTakes: () => number;
let root: Root;

const after = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
const KEY = "a".repeat(32);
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
  person_key: held.measured ? KEY : null,
});

/** A read as the API answers it: what stood when it was asked, however late it comes. */
async function readHome(): Promise<Response> {
  const body = JSON.stringify(me());
  const takes = readsTake.length > 1 ? readsTake.shift() : readsTake[0];
  if (takes === null || takes === undefined) throw new TypeError("no network");
  const isLate = typeof takes === "object";
  const whole = after(isLate ? takes.body : takes);
  if (!isLate) await whole;
  const stream = new ReadableStream({
    start: async (sent) => {
      await whole;
      if (isLate && takes.breaks === true) {
        sent.error(new TypeError("no network"));
        return;
      }
      sent.enqueue(new TextEncoder().encode(body));
      sent.close();
    },
  });
  // Of no type yet, so the contract's check hands it to the worker as it comes, its body still on its way.
  return new Response(stream);
}

/** The worker's answer as the page is given it, its body held to the contract. */
function forPage(answer: Response): Response {
  const headers = new Headers(answer.headers);
  headers.set("Content-Type", "application/json");
  return new Response(answer.body, { status: answer.status, headers });
}

/** A write is done as it is sent, and answered later. */
async function answerWrite(url: string, init: RequestInit): Promise<Response> {
  const isKept = write !== "refused";
  const now = write;
  if (isKept && url.endsWith("usage-measurement")) {
    held.measured = (JSON.parse(init.body as string) as { measured: boolean }).measured;
  }
  if (isKept) held.word = `${held.word}+`;
  await after(writeTakes);
  if (now === "lost") throw new TypeError("no network");
  if (now === "refused")
    return Response.json({ error: { code: "invalid_request", request_id: "r-1" } }, { status: 400 });
  if (!url.endsWith("usage-measurement")) return new Response(null, { status: 204 });
  return Response.json({ measured: held.measured, since: "2026-12-01T06:00:00.000Z" });
}

type Listener = (event: {
  request: Request;
  respondWith: (answer: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
}) => void;

/** The worker, in charge of the page, over what the phone keeps: started anew, it remembers nothing else. */
async function startWorker(): Promise<Listener> {
  let answers: Listener | undefined;
  const cache = {
    match: (path: string) => Promise.resolve(homesKept.get(path)?.clone()),
    // As a browser's, it ends once the body has come whole.
    put: async (path: string, kept: Response) => {
      const text = await kept.text();
      const takes = keepTakes();
      if (takes > 0) await after(takes);
      if (isFull) throw new DOMException("no room", "QuotaExceededError");
      copies.push((JSON.parse(text) as Me).name.length);
      homesKept.set(path, new Response(text, kept));
    },
  };
  vi.stubGlobal("caches", {
    open: () => Promise.resolve(cache),
    match: cache.match,
    delete: () => Promise.resolve(homesKept.delete("/api/me")),
  });
  vi.stubGlobal("MM_PRECACHE", []);
  vi.stubGlobal("MM_VERSION", "test");
  const real = window.self;
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (name: string, listener: Listener) => {
      if (name === "fetch") answers = listener;
    },
  };
  vi.stubGlobal("self", scope);
  // Named in a variable, as the worker is typed as a worker's code and the page's is not; and each time anew.
  workers += 1;
  const at = `../../apps/app/sw/sw.ts?${String(workers)}`;
  await import(/* @vite-ignore */ at);
  vi.stubGlobal("self", real);
  if (answers === undefined) throw new Error("the worker answers nothing");
  return answers;
}

/** Lets `ms` go by, a tenth of a second at a time, with a turn of the real loop after each for the answers to be read. */
const pass = (ms: number) =>
  act(async () => {
    for (let gone = 0; gone <= ms; gone += 100) {
      await vi.advanceTimersByTimeAsync(gone === 0 ? 0 : 100);
      await new Promise((resolve) => setImmediate(resolve));
    }
  });
const shown = () => document.querySelector("h1")?.textContent ?? null;
function session() {
  if (seen.session === null) throw new Error("not signed in");
  return seen.session;
}
/** A press: sent, answered, and Home read again after it. */
const press = async () => {
  await api.removeFitCode(VISIT);
  session().refresh();
};
/** The choice in "Help improve the app". */
const choose = async (on: boolean) => {
  const answered = session().choosing();
  await api.measureUsage(on);
  answered();
};

beforeEach(async () => {
  vi.useFakeTimers({
    now: new Date("2026-12-10T06:00:00Z"),
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  held = { word: "Home", measured: true };
  readsTake = [100];
  writeTakes = 100;
  write = "taken";
  Object.assign(seen, { session: null, keys: [], drawn: [] });
  homesKept = new Map();
  [copies, isFull, keepTakes] = [[], false, () => 0];
  worker = await startWorker();
  // The page asks by an address, and the worker passes on the request it was given, read by its address here.
  const requestOf = (path: string, { headers }: RequestInit) => {
    const url = `${ORIGIN}${path}`;
    return Object.assign(new Request(url, headers === undefined ? {} : { headers }), { toString: () => url });
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (asked: unknown, init) => {
      if (typeof asked !== "string") return readHome();
      if ((init.method ?? "GET") !== "GET") return answerWrite(asked, init);
      return new Promise<Response>((resolve, reject) => {
        worker({
          request: requestOf(asked, init),
          respondWith: (answer) =>
            void answer.then((given) => {
              resolve(forPage(given));
            }, reject),
          waitUntil: (work) => {
            out += 1;
            void work.then(() => {
              out -= 1;
            });
          },
        });
      });
    }),
  );
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  // The app's tries at a slow network end first: a read still out would be shared with the next test's.
  await pass(60_000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(word = "Home", within = 500): Promise<void> {
  act(() => {
    root.render(createElement(App, { linked: null as never }));
  });
  await pass(within);
  expect(shown()).toBe(word);
}

it("draws no answer asked for before a press, though it comes after the press’s own", async () => {
  await open();
  readsTake = [2_500, 100];
  session().follow();
  void press();
  await pass(300);
  expect(shown()).toBe("Home+");
  await pass(5_000);
  expect(shown()).toBe("Home+");
});

it("draws no kept copy from before a press, says there is no connection, and draws the press once it is read", async () => {
  await open();
  readsTake = [5_000];
  void press();
  await pass(3_200);
  expect([shown(), session().offline]).toEqual(["Home", true]);
  // The press’s own read has reached the phone by now, and the next try is given it.
  await pass(3_500);
  expect(shown()).toBe("Home+");
});

it("shows each of two presses on a slow network, with no timer to read Home again", async () => {
  await open();
  readsTake = [5_000];
  void press();
  await pass(1_000);
  void press();
  await pass(12_000);
  expect(shown()).toBe("Home++");
});

it("draws a newer kept copy, and never an older answer over it", async () => {
  await open();
  readsTake = [9_000, 5_000, 4_000];
  held.word = "First";
  session().follow();
  await pass(3_100);
  held.word = "Second";
  session().follow();
  await pass(3_100);
  held.word = "Third";
  session().follow();
  await pass(3_100);
  // The second read’s answer is kept by now, and the first’s has not taken its place.
  expect(shown()).toBe("Second");
  await pass(3_100);
  session().follow();
  await pass(3_100);
  expect(shown()).toBe("Third");
});

it("draws two timers’ reads in the order asked for, whichever answers first", async () => {
  await open();
  readsTake = [2_500, 100];
  session().follow();
  // A write lands between them, so the second read is not given the first one’s answer.
  void api.removeFitCode(VISIT);
  await pass(200);
  session().follow();
  await pass(300);
  expect(shown()).toBe("Home+");
  await pass(3_000);
  expect(shown()).toBe("Home+");
});

it("says nothing of the connection for a copy that a later read has overtaken", async () => {
  await open();
  readsTake = [5_000, 100];
  session().follow();
  await pass(2_000);
  void press();
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Home+", false]);
  await pass(1_000);
  expect([shown(), session().offline]).toEqual(["Home+", false]);
});

it("comes back on a connection where every answer takes five seconds", async () => {
  await open();
  readsTake = [5_000];
  held.word = "Since";
  act(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await pass(12_000);
  expect(shown()).toBe("Since");
});

it("draws whatever comes first once signed in again, however old, and nothing the last session asked for", async () => {
  await open();
  void press();
  await pass(300);
  readsTake = [4_000, 5_000];
  session().follow();
  void session().logOut();
  await pass(200);
  expect(shown()).toBeNull();
  held.word = "Next";
  homesKept.set("/api/me", Response.json({ ...me(), name: "Kept" }));
  act(() => {
    document.querySelector("button")?.click();
  });
  await pass(3_200);
  expect([shown(), session().offline]).toEqual(["Kept", true]);
  await pass(8_000);
  expect(shown()).toBe("Next");
});

function closeApp(): void {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  root = createRoot(document.body.appendChild(document.createElement("div")));
}

/** Home kept while the phone's clock ran two days fast, which is then put right, and the app opened again. */
async function keptByAFastClock(): Promise<void> {
  const now = Date.now();
  vi.setSystemTime(now + 2 * 24 * 60 * 60_000);
  await open();
  closeApp();
  vi.setSystemTime(now + 60_000);
}

it("replaces a Home kept by a clock that ran fast, and never draws it over a newer one", async () => {
  await keptByAFastClock();
  held.word = "Moved";
  await open("Moved");
  void choose(false);
  await pass(500);
  expect([shown(), seen.keys.at(-1)]).toEqual(["Moved+", null]);
  readsTake = [null];
  session().follow();
  await pass(500);
  expect([shown(), seen.keys.at(-1)]).toEqual(["Moved+", null]);
  closeApp();
  await open("Moved+");
});

it("comes back from a Home kept by a clock that ran fast, opened on a slow network", async () => {
  await keptByAFastClock();
  held.word = "Moved";
  readsTake = [5_000, 100];
  await open("Home", 3_000);
  await pass(1_000);
  expect([shown(), session().offline]).toEqual(["Moved", false]);
});

it("draws a press though a read before it has stalled half way", async () => {
  await open();
  readsTake = [{ body: 55_000 }, 100];
  session().follow();
  await pass(500);
  void press();
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Home+", false]);
  await pass(4_000);
  void choose(false);
  await pass(500);
  expect([shown(), session().offline, session().me.person_key]).toEqual(["Home++", false, null]);
  // The stalled one comes last, and is neither drawn nor kept.
  await pass(60_000);
  readsTake = [null];
  session().follow();
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Home++", true]);
});

it("opens again on a good network after a first read that stalled half way, with nothing kept", async () => {
  readsTake = [{ body: 55_000 }, 100];
  act(() => {
    root.render(createElement(App, { linked: null as never }));
  });
  await pass(5_000);
  expect(shown()).toBeNull();
  closeApp();
  await open();
});

it("gives the kept Home where its own answer stalls half way", async () => {
  await open();
  held.word = "Since";
  readsTake = [{ body: 5_000 }];
  session().follow();
  await pass(3_200);
  expect([shown(), session().offline]).toEqual(["Home", true]);
  await pass(2_000);
  readsTake = [null];
  session().follow();
  await pass(500);
  expect(shown()).toBe("Since");
});

const DAY = 24 * 60 * 60_000;
const jump = (ms: number) => vi.setSystemTime(Date.now() + ms);
const PUT_RIGHT = [
  { was: "ahead", by: -2 * DAY },
  { was: "behind", by: 2 * DAY },
];

it.each(PUT_RIGHT)(
  "keeps “off” and a press on a slow network, the clock $was and put right in the open app",
  async ({ by }) => {
    await open();
    void choose(false);
    await pass(500);
    expect([shown(), seen.keys.at(-1)]).toEqual(["Home+", null]);
    jump(by);
    readsTake = [5_000];
    void press();
    await pass(3_200);
    expect([shown(), session().offline]).toEqual(["Home+", true]);
    // The press’s own answer is on the phone by now, and the next try is given it.
    await pass(3_500);
    expect(shown()).toBe("Home++");
    readsTake = [null];
    session().follow();
    await pass(500);
    expect([shown(), session().offline]).toEqual(["Home++", true]);
    readsTake = [100];
    session().follow();
    await pass(500);
    expect([shown(), session().offline]).toEqual(["Home++", false]);
    expect(seen.keys).toEqual([KEY, null]);
  },
);

it.each(PUT_RIGHT)("opens on “off” with no signal, the clock $was and put right while closed", async ({ by }) => {
  await open();
  void choose(false);
  await pass(500);
  closeApp();
  jump(by);
  worker = await startWorker();
  readsTake = [null];
  await open("Home+");
  expect([session().offline, seen.keys.at(-1)]).toEqual([true, null]);
  held.word = "Since";
  readsTake = [100];
  session().follow();
  await pass(500);
  expect([shown(), session().offline]).toEqual(["Since", false]);
  closeApp();
  readsTake = [null];
  await open("Since");
});

const randomOf = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

/** Forty things that happen to an open app, in an order of the seed's, then a network that answers and room to keep it. */
async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  /** How many writes the page has the answer to: no Home from before one takes the place of the Home drawn. */
  let known = 0;
  let isOut = false;
  const once = async (write_: () => Promise<void>) => {
    if (isOut) return;
    isOut = true;
    const at = held.word.length + 1;
    await write_();
    known = at;
    isOut = false;
  };
  keepTakes = () => pick([0, 0, 200, 1_000]);
  const steps: Readonly<Record<string, () => unknown>> = {
    timer: () => {
      session().follow();
    },
    press: () => void once(press),
    off: () => void once(() => choose(false)),
    on: () => void once(() => choose(true)),
    clock: () => jump(pick([-2 * DAY, -7_200_000, -60_000, 60_000, 7_200_000, 2 * DAY])),
    network: () => {
      readsTake = pick([
        [100],
        [1_000],
        [5_000],
        [5_000, 100],
        [null],
        [{ body: 5_000 }],
        [{ body: 20_000 }, 100],
        [{ body: 500, breaks: true }],
        [{ body: 5_000, breaks: true }, 100],
      ]);
    },
    room: () => {
      isFull = !isFull;
    },
    emptied: () => {
      homesKept.clear();
      copies = [];
    },
    stopped: async () => {
      if (out === 0) worker = await startWorker();
    },
    reopened: async () => {
      // With nothing kept and no network there is no Home to open on.
      if (isOut || homesKept.size === 0) return;
      closeApp();
      seen.drawn = [];
      known = 0;
      act(() => {
        root.render(createElement(App, { linked: null as never }));
      });
      await pass(3_500);
    },
    wait: () => pass(pick([200, 1_000, 4_000])),
  };
  const names: string[] = [];
  const checked = () => {
    const at = `seed ${String(seed)}: ${names.join(" ")}`;
    const lengths = seen.drawn.map(({ name }) => name.length);
    expect(lengths, `${at}: went back`).toEqual(lengths.toSorted((a, b) => a - b));
    expect(copies, `${at}: kept an older one`).toEqual(copies.toSorted((a, b) => a - b));
    return at;
  };
  for (let step = 0; step < 40; step += 1) {
    const name = pick(Object.keys(steps));
    names.push(name);
    const [before, bar] = [seen.drawn.length, known];
    await steps[name]?.();
    await pass(pick([0, 100, 500]));
    checked();
    if (name === "reopened") continue;
    const since = seen.drawn.slice(before).map(({ name: drawn }) => drawn.length);
    expect(Math.min(...since, Infinity), `${checked()}: from before a press`).toBeGreaterThanOrEqual(bar);
  }
  [readsTake, isFull] = [[100], false];
  await pass(6_000);
  session().follow();
  await pass(500);
  expect([shown(), session().offline, session().me.person_key], `${checked()}: then a network`).toEqual([
    ...[held.word, false],
    held.measured ? KEY : null,
  ]);
  // Every answer still on its way has come by then, and the newest is the one kept.
  await pass(30_000);
  expect(copies.at(-1), `${checked()}: kept`).toBe(held.word.length);
}

it.each(Array.from({ length: 60 }, (_, at) => at + 1))(
  "draws what the API holds and never goes back, whatever the clock, the network and the phone do: order %i",
  { timeout: 60_000 },
  async (seed) => {
    await open();
    await live(seed);
  },
);

it("never measures again from a Home read before the choice, nor draws one while it is sent", async () => {
  await open();
  readsTake = [1_000, 5_000];
  writeTakes = 2_000;
  session().follow();
  void choose(false);
  await pass(1_500);
  expect(shown()).toBe("Home");
  await pass(12_000);
  expect([shown(), session().me.person_key]).toEqual(["Home+", null]);
  expect(seen.keys).toEqual([KEY, null]);
});

it("holds Home through a second choice whose answer is lost, then reads what was kept", async () => {
  await open();
  readsTake = [1_000, 100];
  void choose(false);
  await pass(150);
  writeTakes = 3_000;
  write = "lost";
  void choose(true);
  await pass(2_000);
  // The first choice’s own read came while the second was out.
  expect(shown()).toBe("Home");
  await pass(2_000);
  expect([shown(), session().me.person_key]).toEqual(["Home++", KEY]);
  expect(seen.keys).toEqual([KEY]);
});

it("reads Home again after a choice that was refused", async () => {
  await open();
  held.word = "Since";
  write = "refused";
  void choose(false);
  await pass(300);
  expect(shown()).toBe("Since");
});
