// What another window does while the client app waits, before it draws a state (apps/app/src/App.tsx, api.ts, with its
// real login): each wait is held, the phone's mark changed during it, and the wait let go. No state is drawn by what
// the mark was before the wait, and the sign in the site handed over is used by the login the app opens on alone.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveHome } from "../../apps/app/src/api.ts";
import { App } from "../../apps/app/src/App.tsx";
import { states } from "../../apps/app/src/content.ts";
import { login } from "../../apps/app/src/content/login.ts";
import { rememberOwed, rememberSignedIn, signedOutHere } from "../../apps/app/src/lib/signed-out.ts";
import type { LinkedLogin } from "../../apps/app/src/login/linked-mobile.ts";
import { useSession } from "../../apps/app/src/session.ts";
import { begin, marksOfThePhone, me, randomOf } from "./app-home-network.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

vi.mock("@maneman/ui/useTurnstile", () => ({
  appSiteKey: () => "",
  useTurnstile: () => ({ box: () => undefined, token: () => Promise.resolve("t"), renew: () => undefined }),
}));
/** Whether Home was drawn since this was last put back. */
let isHomeDrawn = false;
vi.mock("../../apps/app/src/home/HomeScreen.tsx", () => ({
  HomeScreen: () => {
    isHomeDrawn = true;
    return createElement("button", { id: "log-out", onClick: useSession().logOut }, "Home");
  },
}));
/** Done once, as the app draws a state and listens to no other window yet. */
let asDrawn: { state: "in" | "out" | "failed"; does: () => void } | null = null;
vi.mock("../../apps/app/src/lib/usage.ts", async (actual) => ({
  ...(await actual<typeof import("../../apps/app/src/lib/usage.ts")>()),
  // The app tells it of each state it draws: of none while it asks, or could not.
  useUsage: (told: { kind: "in" | "out" } | null) => {
    if (asDrawn?.state !== (told?.kind ?? (homesAsked > 0 ? "failed" : "checking"))) return;
    const { does } = asDrawn;
    asDrawn = null;
    does();
  },
}));

const CHALLENGE = "c4000000-0000-4000-8000-000000000001";
const HANDED: LinkedLogin = { mobile: "9800000001", signIn: { challengeId: CHALLENGE, code: "246810" } };

/** Where the app waits: Home's answer, the copy the phone kept, its body, the phone emptied, a code's answer, its lock let go. */
const WAITS = ["home", "kept", "body", "emptied", "code", "let go"] as const;
type Wait = (typeof WAITS)[number];
let held: Wait | null;
let isWaiting: boolean;
/** What lets each wait held go on. */
let letGo: (() => void)[];
/** What a read of Home finds: them in, their session over, or no network. */
let home: "in" | "over" | "lost";
let isCodeRight: boolean;
let isVisitKept: boolean;
/** How many codes were sent, and how many of them once the phone's session had been another's or ended. */
let codes: { all: number; late: number };
/** Whether somebody has been in, or another window has changed the mark, since the app opened. */
let isChanged: boolean;
let homesAsked: number;
let root: Root;

async function waits(at: Wait): Promise<void> {
  if (at !== held) return;
  isWaiting = true;
  await new Promise<void>((resolve) => {
    letGo.push(resolve);
  });
}

async function answer(path: string): Promise<Response> {
  if (path === "/api/auth/logout") return new Response(null, { status: 204 });
  if (path === "/api/auth/verify") {
    await waits("code");
    return Response.json(isCodeRight ? { verified: true, first_name: "Kabir" } : { verified: false, attempts_left: 2 });
  }
  homesAsked += 1;
  const finds = home;
  await waits("home");
  if (finds === "in") return Response.json(me());
  if (finds === "over")
    return Response.json({ error: { code: "session_required", request_id: "r-1" } }, { status: 401 });
  throw new TypeError("no network");
}

const phoneCaches = {
  match: async () => {
    const isKept = isVisitKept;
    await waits("kept");
    if (!isKept) return undefined;
    return {
      json: async () => {
        await waits("body");
        return { ...me(), consultation: {} };
      },
    };
  },
  delete: async () => {
    await waits("emptied");
    isVisitKept = false;
    return true;
  },
};
const phoneLocks = {
  request: async (_name: string, asked: { ifAvailable?: boolean }, work: (lock: object) => Promise<unknown>) => {
    if (asked.ifAvailable === true) return work({});
    codes.all += 1;
    if (isChanged) codes.late += 1;
    const done = await work({});
    await waits("let go");
    return done;
  },
};

beforeEach(() => {
  begin();
  [held, isWaiting, letGo, asDrawn] = [null, false, [], null];
  [home, isCodeRight, isVisitKept, isHomeDrawn, isChanged] = ["lost", true, true, false, false];
  [codes, homesAsked] = [{ all: 0, late: 0 }, 0];
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url) => Promise.resolve().then(() => answer(url))),
  );
  vi.stubGlobal("localStorage", marksOfThePhone());
  vi.stubGlobal("caches", phoneCaches);
  Reflect.defineProperty(navigator, "locks", { configurable: true, value: phoneLocks });
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  // A try still waiting as the page goes stops there, and is not the next case's.
  void leaveHome();
  Reflect.deleteProperty(navigator, "locks");
  vi.unstubAllGlobals();
});

async function turns(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await answered();
}
async function open(linked = HANDED): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(createElement(App, { linked }));
  });
  await turns();
}
async function release(): Promise<void> {
  [held, isWaiting] = [null, false];
  for (const go of letGo.splice(0)) go();
  await turns();
}
/** Another window's press, or the next person's sign in there, with no word of it here yet. */
function elsewhere(does: "log out" | "sign in"): void {
  isChanged = true;
  if (does === "log out") rememberOwed();
  else {
    rememberSignedIn();
    isVisitKept = false;
  }
}
const says =
  (name: string, by: EventTarget = window) =>
  () => {
    act(() => {
      by.dispatchEvent(new Event(name));
    });
  };
const told = says("storage");
const button = (words: string) => [...document.querySelectorAll("button")].find((each) => each.textContent === words);
async function press(found: HTMLElement | null | undefined): Promise<void> {
  if (found === null || found === undefined) throw new Error(`no such button: ${document.body.textContent}`);
  act(() => {
    found.click();
  });
  await turns();
}
const isAt = (title: string) => document.body.textContent.includes(title);
/** What watches the page, until the next takes its place. */
let watch: MutationObserver | null = null;
/** Each title the page has drawn, one replaced at once too. */
function titlesDrawn(): Set<string> {
  const drawn = new Set<string>();
  watch?.disconnect();
  watch = new MutationObserver(() => {
    for (const title of [states.error.title, states.error.booked]) if (isAt(title)) drawn.add(title);
  });
  watch.observe(document.body, { childList: true, subtree: true });
  return drawn;
}
/** The plain login: nothing of the site's in it, and no code sent by itself. */
const expectPlainLogin = () => {
  expect(isAt(login.mobile.title), document.body.textContent).toBe(true);
  expect([codes.all, signedOutHere(), document.querySelector("input")?.value]).toEqual([0, true, ""]);
};

describe("a wait as the app opens", () => {
  const HOLDS = [
    { at: "home", finds: "in" },
    { at: "home", finds: "over" },
    { at: "home", finds: "lost" },
    { at: "kept", finds: "lost" },
    { at: "body", finds: "lost" },
  ] as const;

  it.each(HOLDS)("draws the plain login alone where Log out is pressed during it: $at, $finds", async (hold) => {
    [held, home] = [hold.at, hold.finds];
    const drawn = titlesDrawn();
    await open();
    expect(isWaiting).toBe(true);
    elsewhere("log out");
    await release();
    expectPlainLogin();
    expect([isHomeDrawn, [...drawn]]).toEqual([false, []]);
  });

  it.each(HOLDS)("draws the next person’s own where they sign in during it: $at, $finds", async (hold) => {
    [held, home] = [hold.at, hold.finds];
    const drawn = titlesDrawn();
    await open();
    expect(isWaiting).toBe(true);
    elsewhere("sign in");
    home = "lost";
    await release();
    // Theirs could not be read either, and no visit of the last person's is spoken of.
    expect([...drawn]).toEqual([states.error.title]);
    home = "over";
    await press(button(states.error.retry));
    expectPlainLogin();
  });
});

it("draws the plain login at “Try again” though no word of the other window’s Log out has come", async () => {
  await open();
  expect(isAt(states.error.booked)).toBe(true);
  elsewhere("log out");
  await press(button(states.error.retry));
  expectPlainLogin();
});

it.each([
  { state: "in", finds: "in" },
  { state: "failed", finds: "lost" },
] as const)(
  "draws the plain login where Log out is pressed just as this is drawn: $state",
  async ({ state, finds }) => {
    home = finds;
    asDrawn = {
      state,
      does: () => {
        elsewhere("log out");
      },
    };
    await open();
    expect(asDrawn).toBeNull();
    expectPlainLogin();
  },
);

it("opens on the next person’s Home where they sign in just as the login is drawn", async () => {
  rememberOwed();
  home = "in";
  asDrawn = {
    state: "out",
    does: () => {
      elsewhere("sign in");
    },
  };
  await open({ mobile: "", signIn: null });
  expect([asDrawn, document.querySelector("#log-out") !== null, signedOutHere()]).toEqual([null, true, false]);
});

it("asks for no Home where Log out is pressed while the phone is emptied for the next person", async () => {
  rememberOwed();
  await open({ mobile: "", signIn: null });
  held = "emptied";
  elsewhere("sign in");
  told();
  await turns();
  expect(isWaiting).toBe(true);
  elsewhere("log out");
  home = "in";
  await release();
  expectPlainLogin();
  expect([homesAsked, isHomeDrawn]).toEqual([0, false]);
});

it("uses the site’s sign in once, where Log out is pressed in another window as it goes through", async () => {
  rememberOwed();
  held = "let go";
  await open();
  expect([isWaiting, codes.all]).toEqual([true, 1]);
  elsewhere("log out");
  await release();
  expect([codes.all, signedOutHere(), document.querySelector("input")?.value]).toEqual([1, true, ""]);
});

it("does not stay on Loading where a login gone since is told its code was right as the app finds out who is in", async () => {
  rememberOwed();
  held = "let go";
  await open();
  held = "home";
  told();
  await turns();
  const [fromLogin, fromHome] = letGo.splice(0);
  held = null;
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  // Both before the page draws again.
  await act(async () => {
    fromHome?.();
    await turn();
    await turn();
    fromLogin?.();
    await turn();
  });
  expect([isAt(states.error.title), codes.all]).toEqual([true, 1]);
});

/**
 * Forty things that happen to an app the site opened with a sign in, in an order of the seed's: whatever its states listen
 * for, each press they have, and what another window does. With the signal back, one who is in has Home read again, which
 * may find their session over.
 */
async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;
  /** The kept copy is looked at only where the answer did not come. */
  const hold = () => {
    held = pick(WAITS);
    if (held === "kept" || held === "body") home = "lost";
  };
  const steps: Readonly<Record<string, () => unknown>> = {
    finds: () => {
      home = pick(["in", "over", "lost"]);
    },
    code: () => {
      isCodeRight = pick([true, false]);
    },
    hold: () => {
      if (!isWaiting) hold();
    },
    "log out elsewhere": () => {
      elsewhere("log out");
    },
    "sign in elsewhere": () => {
      elsewhere("sign in");
    },
    told,
    front: says("visibilitychange", document),
    offline: says("offline"),
    online: says("online"),
    "try again": () => button(states.error.retry)?.click(),
    "log out": () => {
      const pressed = document.querySelector<HTMLElement>("#log-out");
      if (pressed === null) return;
      isChanged = true;
      pressed.click();
      expect(signedOutHere(), `${at()}: not signed out by the press`).toBe(true);
    },
    release: async () => {
      const isOpening = document.querySelector("h1") === null && document.querySelector("#log-out") === null;
      const drawn = titlesDrawn();
      isHomeDrawn = false;
      await release();
      if (isOpening && signedOutHere())
        expect([isHomeDrawn, [...drawn]], `${at()}: drawn by a mark from before the wait`).toEqual([false, []]);
    },
  };
  home = pick(["in", "over", "lost"]);
  hold();
  if (pick([true, false, false])) rememberOwed();
  await open();
  for (let step = 0; step < 40; step += 1) {
    const name = pick(Object.keys(steps));
    names.push(name);
    await act(async () => {
      await steps[name]?.();
    });
    await turns();
    isChanged ||= isHomeDrawn;
    expect(codes.late, `${at()}: the site's sign in used late`).toBe(0);
    expect(codes.all, `${at()}: the site's sign in used twice`).toBeLessThan(2);
  }
  await release();
  told();
  await turns();
  expect(isAt(login.mobile.title), `${at()}: ${document.body.textContent}`).toBe(signedOutHere());
}

it.each(Array.from({ length: 60 }, (_, at) => at + 1))(
  "goes by the mark as it stands, whichever wait another window comes in: order %i",
  { timeout: 60_000 },
  live,
);
