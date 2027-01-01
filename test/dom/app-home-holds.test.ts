// What another window does while the client app waits, before it draws a state (apps/app/src/App.tsx, api.ts, with its
// real login): each wait is held, the phone's mark changed during it, and the wait let go. No state is drawn by what
// the mark was before the wait, the sign in the site handed over is for a login that is the first thing drawn, and the
// Home drawn is that of the one whose code was right last.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { states } from "../../apps/app/src/content.ts";
import { login } from "../../apps/app/src/content/login.ts";
import {
  isLogOutOwed,
  rememberOwed,
  rememberSignedIn,
  rememberSignedOut,
  signedOutHere,
} from "../../apps/app/src/lib/signed-out.ts";
import type { LinkedLogin } from "../../apps/app/src/login/linked-mobile.ts";
import { appAnew } from "./app-anew.ts";
import { begin, locksOfTheBrowser, marksOfThePhone, me, net, randomOf } from "./app-home-network.ts";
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
    const { me: whose, logOut } = app.useSession();
    return createElement("button", { id: "log-out", onClick: logOut }, whose.name);
  },
}));
let app = await appAnew();
/** Loaded afresh, as another window changed who is in, the app is opened anew at "/". */
vi.mock("../../apps/app/src/lib/load-afresh.ts", () => ({
  loadAfresh: () => {
    window.history.replaceState(null, "", "/");
    root.render(createElement(app.App, { key: crypto.randomUUID(), linked: { mobile: "", signIn: null } }));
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

/**
 * Where the app waits: Home's answer, the copy the phone kept, its body, the phone emptied, a code's turn, its answer, that
 * answer read, as by a window asleep once the cookie has come, and its lock let go.
 */
const WAITS = ["home", "kept", "body", "emptied", "lock", "code", "read", "let go"] as const;
type Wait = (typeof WAITS)[number];
let held: Wait | null;
let isWaiting: boolean;
/** What lets each wait held go on. */
let letGo: (() => void)[];
/** What a read of Home finds: them in, a signal so slow that the copy the phone kept is given, their session over, or no network. */
let home: "in" | "slow" | "over" | "lost";
/** Whose Home the phone kept, if any. */
let keptOf: string | null;
let isCodeRight: boolean;
/** Its answer never comes; where the code is right, its cookie has. */
let isCodeLost: boolean;
/** Whose code is on its way, whose cookie comes with a right answer. */
let codeOf: string;
/** Holds the answer to a log out the API has heard, as by a window asleep. */
let logOutRead: Promise<void> | null;
let isVisitKept: boolean;
/** The site's sign in: how often it was sent, and how often once the phone's session had been another's or ended. */
let codes: { all: number; late: number };
/** Whether a code is being typed here, which is no code of the site's. */
let isTyping: boolean;
/** Whether somebody has been in, or another window has changed the mark, since the app opened. */
let isChanged: boolean;
/** Whether this window has had word of the last thing another did. */
let isTold: boolean;
let homesAsked: number;
/** The log outs the API heard, each of which ends whichever session stands. */
let logOutsHeard: number;
/** What has happened, by number, and which of it was the last Log out pressed, on any window. */
let clock: number;
let pressedAt: number;
/** Whether somebody may be in: a code begun since the last Log out was right, and none has been lost since. */
let mayBeIn: boolean;
/** Whether the API opens nothing by a code sent before the last session was opened here (docs/decisions/0029-sessions.md). */
let isOneToABrowser: boolean;
/** By number: the last code sent, the last sign in in another window, and the last answer lost or session run out. */
let sentAt: number;
let theirsAt: number;
let doubtedAt: number;
let browser: ReturnType<typeof locksOfTheBrowser>;
let root: Root;

/** Whose cookie the browser has once a log out was heard. */
const NOBODY = "";

async function waits(at: Wait): Promise<void> {
  if (at !== held) return;
  isWaiting = true;
  await new Promise<void>((resolve) => {
    letGo.push(resolve);
  });
}

async function answer(path: string): Promise<Response> {
  if (path === "/api/auth/logout") {
    logOutsHeard += 1;
    net.held.word = NOBODY;
    await logOutRead;
    return new Response(null, { status: 204 });
  }
  if (path === "/api/auth/otp") {
    sentAt = clock += 1;
    return Response.json(
      { challenge_id: CHALLENGE, expires_in_s: 600, resend_in_s: 0, channel: "whatsapp", sms_in_s: 0 },
      { status: 202 },
    );
  }
  if (path === "/api/auth/verify") {
    const begunAt = (clock += 1);
    const codeSentAt = sentAt;
    await waits("code");
    const isExpired = isOneToABrowser && isCodeRight && theirsAt > codeSentAt;
    // The cookie comes with the answer, whenever the page reads it.
    const [isRight, isLost] = [isCodeRight && !isExpired, isCodeLost];
    if (isRight) net.held.word = codeOf;
    await waits("read");
    if (isLost) [mayBeIn, doubtedAt] = [false, (clock += 1)];
    if (isLost) throw new TypeError("no network");
    if (isExpired) return Response.json({ error: { code: "code_expired", request_id: "r-1" } }, { status: 410 });
    if (isRight) mayBeIn ||= begunAt > pressedAt;
    return Response.json(isRight ? { verified: true, first_name: "Kabir" } : { verified: false, attempts_left: 2 });
  }
  homesAsked += 1;
  const finds = net.held.word === NOBODY && home !== "lost" ? "over" : home;
  await waits("home");
  if (finds === "slow" && keptOf !== null) return Response.json({ ...me(), name: keptOf });
  if (finds === "in" || finds === "slow") {
    keptOf = net.held.word;
    return Response.json(me());
  }
  if (home === "over") doubtedAt = clock += 1;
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
    [isVisitKept, keptOf] = [false, null];
    return true;
  },
};
const phoneLocks = {
  request: async (
    name: string,
    asked: { ifAvailable?: boolean; signal?: AbortSignal },
    work: (lock: object | null) => Promise<unknown>,
  ) => {
    if (asked.ifAvailable === true) return browser.request(name, asked, work);
    if (!isTyping) {
      codes.all += 1;
      if (isChanged) codes.late += 1;
    }
    await waits("lock");
    return browser.request(name, asked, async (lock) => {
      const done = await work(lock);
      await waits("let go");
      return done;
    });
  },
};

beforeEach(() => {
  begin();
  [held, isWaiting, letGo, asDrawn] = [null, false, [], null];
  [home, isCodeRight, isVisitKept, isHomeDrawn, isChanged] = ["lost", true, true, false, false];
  [keptOf, isTold] = [null, true];
  [codes, homesAsked, isCodeLost, isTyping] = [{ all: 0, late: 0 }, 0, false, false];
  [logOutsHeard, clock, pressedAt, mayBeIn, browser] = [0, 0, 0, true, locksOfTheBrowser()];
  [codeOf, logOutRead] = ["Mine", null];
  [isOneToABrowser, sentAt, theirsAt, doubtedAt] = [false, 0, 0, 0];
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
  void app.leaveHome();
  Reflect.deleteProperty(navigator, "locks");
  vi.unstubAllGlobals();
});

async function turns(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await answered();
}
async function open(linked = HANDED): Promise<void> {
  app = await appAnew();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(createElement(app.App, { linked }));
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
  [isChanged, isTold] = [true, false];
  clock += 1;
  if (does === "log out") {
    rememberOwed();
    [pressedAt, mayBeIn] = [clock, false];
  } else {
    [mayBeIn, theirsAt] = [true, clock];
    // A right code empties the phone, which every window shares, and then says that somebody is in.
    net.held.word = "Theirs";
    [isVisitKept, keptOf] = [false, null];
    rememberSignedIn();
  }
}
/** That window's log out goes, unless a window holds the lock. */
function heardElsewhere(): void {
  void browser.request("", { ifAvailable: true }, (lock) => {
    if (lock !== null && isLogOutOwed()) {
      net.held.word = NOBODY;
      rememberSignedOut();
    }
    return Promise.resolve();
  });
}
const says =
  (name: string, by: EventTarget = window) =>
  () => {
    isTold ||= name === "storage" || name === "visibilitychange";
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
/** Types it into the box on the page, and presses the button under it where the page has not gone on by itself. */
async function type(value: string): Promise<void> {
  const box = document.querySelector("input");
  if (box === null) throw new Error(`no box to type in: ${document.body.textContent}`);
  isTyping = true;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await turns();
  const next = document.querySelector<HTMLButtonElement>("button[type=submit]");
  if (document.querySelector("input") === box && next !== null && !next.disabled) await press(next);
  isTyping = false;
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

const homeDrawn = () => document.querySelector("#log-out")?.textContent ?? null;

describe.each(["lock", "code"] as const)(
  "the next person signs in in another window while a code of this one waits for its: %s",
  (wait) => {
    /** Theirs is drawn here, and kept on the phone. */
    const opensOnTheirs = async () => {
      rememberOwed();
      held = wait;
      await open();
      expect(isWaiting).toBe(true);
      home = "in";
      elsewhere("sign in");
      told();
      await turns();
      expect([homeDrawn(), keptOf]).toEqual(["Theirs", "Theirs"]);
    };

    it.each(["in", "slow"] as const)("draws the Home of the one whose code was right last: %s", async (finds) => {
      await opensOnTheirs();
      // A page of theirs, which this one has none of.
      window.history.replaceState(null, "", "/visits/theirs");
      home = finds;
      await release();
      expect([homeDrawn(), window.location.pathname]).toEqual(["Mine", "/"]);
    });

    it("leaves theirs up where this one’s was wrong, its turn come after theirs or before", async () => {
      await opensOnTheirs();
      isCodeRight = false;
      await release();
      expect([signedOutHere(), homeDrawn()]).toEqual([false, "Theirs"]);
    });
  },
);

it("says that somebody is in only once the phone is emptied, so the app closed before then opens on the login", async () => {
  rememberOwed();
  held = "code";
  await open();
  [home, held] = ["in", "emptied"];
  for (const go of letGo.splice(0)) go();
  isWaiting = false;
  await turns();
  expect([isWaiting, signedOutHere()]).toEqual([true, true]);
  await release();
  expect([homeDrawn(), signedOutHere()]).toEqual(["Mine", false]);
});

it("draws the Home of the one whose code was right last where the app is finding out who is in as it lands", async () => {
  rememberOwed();
  held = "code";
  await open();
  [home, held] = ["in", "home"];
  elsewhere("sign in");
  told();
  await turns();
  const [code, theirs] = letGo.splice(0);
  // Another window keeps theirs meanwhile, and the signal is slow from here.
  [held, home, keptOf] = [null, "slow", "Theirs"];
  await act(async () => {
    code?.();
    await turns();
    theirs?.();
  });
  await turns();
  expect(homeDrawn()).toBe("Mine");
});

it("draws the Home of the one whose code was right last where the other’s is found and not drawn yet", async () => {
  rememberOwed();
  held = "code";
  await open();
  [home, held] = ["in", "home"];
  elsewhere("sign in");
  told();
  await turns();
  const [code, theirs] = letGo.splice(0);
  held = null;
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  // Both before the page draws again.
  await act(async () => {
    theirs?.();
    await turn();
    await turn();
    code?.();
    await turn();
    await turn();
  });
  await turns();
  expect([homeDrawn(), signedOutHere()]).toEqual(["Mine", false]);
});

/** Opened by the site on a phone signed out, its code waiting; the log out owed as it opened is heard by then. */
async function opensWaiting(at: Wait): Promise<void> {
  rememberOwed();
  held = at;
  await open();
  expect(isWaiting).toBe(true);
  logOutsHeard = 0;
}
/** The login, the API told, and nobody's session left there. */
const expectSignedOut = () => {
  expect([homeDrawn(), isHomeDrawn, isAt(login.mobile.title)]).toEqual([null, false, true]);
  expect([signedOutHere(), isLogOutOwed(), logOutsHeard, net.held.word]).toEqual([true, false, 1, NOBODY]);
};

it.each(["lock", "code", "read"] as const)(
  "goes by a Log out pressed in another window since the code was sent, for one person alone: %s",
  async (wait) => {
    await opensWaiting(wait);
    elsewhere("log out");
    told();
    expect([signedOutHere(), isAt(login.mobile.title)]).toEqual([true, true]);
    home = "in";
    await release();
    // Its turn come after the press, the code is begun on that mark.
    if (wait === "lock") expect([homeDrawn(), signedOutHere()]).toEqual(["Mine", false]);
    else expectSignedOut();
    expect(codes.all).toBe(1);
  },
);

it.each([
  { wait: "read", whose: "whose cookie went over this one’s" },
  { wait: "code", whose: "over whose cookie this one’s comes" },
] as const)("ends at the login where the next person signed in and logged out there, $whose", async ({ wait }) => {
  await opensWaiting(wait);
  elsewhere("sign in");
  elsewhere("log out");
  // Not sent: the window that waits holds the lock.
  heardElsewhere();
  expect([isLogOutOwed(), net.held.word]).toEqual([true, "Theirs"]);
  home = "in";
  await release();
  expectSignedOut();
});

it("owes the log out anew where one was heard, on a browser with no locks, before a code’s cookie came", async () => {
  Reflect.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  await opensWaiting("code");
  elsewhere("log out");
  heardElsewhere();
  expect([isLogOutOwed(), net.held.word]).toEqual([false, NOBODY]);
  home = "in";
  await release();
  expect([homeDrawn(), signedOutHere(), isLogOutOwed(), net.held.word]).toEqual([null, true, false, NOBODY]);
});

it("ends at the login where Log out is pressed as the phone is emptied for a right code", async () => {
  await opensWaiting("code");
  [home, held, isWaiting] = ["in", "emptied", false];
  for (const go of letGo.splice(0)) go();
  await turns();
  expect(isWaiting).toBe(true);
  elsewhere("log out");
  await release();
  expectSignedOut();
});

it("ends at the login where a code’s answer is lost, its cookie come, once the next person is in", async () => {
  await opensWaiting("code");
  home = "in";
  elsewhere("sign in");
  told();
  await turns();
  expect(homeDrawn()).toBe("Theirs");
  isCodeLost = true;
  isHomeDrawn = false;
  await release();
  expectSignedOut();
});

it("opens on nobody’s Home where another’s code, sent beside this one with no lock, is cut off once its cookie came", async () => {
  Reflect.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  await opensWaiting("read");
  expect(net.held.word).toBe("Mine");
  [held, codeOf, isCodeLost, home] = [null, "Theirs", true, "in"];
  expect(await app.api.verify(CHALLENGE, "135790")).toMatchObject({ ok: false, status: 0 });
  expect(net.held.word).toBe("Theirs");
  isCodeLost = false;
  await release();
  expect([homeDrawn(), isHomeDrawn, signedOutHere(), net.held.word]).toEqual([null, false, true, NOBODY]);
});

it("leaves in whoever signed in while a code waited its turn, where that code is then refused", async () => {
  await opensWaiting("lock");
  elsewhere("sign in");
  [isCodeRight, home] = [false, "in"];
  await release();
  expect([homeDrawn(), signedOutHere(), logOutsHeard, net.held.word]).toEqual(["Theirs", false, 0, "Theirs"]);
});

it("still owes the log out where one was heard, its window asleep, before a code was cut off once its cookie came", async () => {
  Reflect.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  let wakes: () => void = () => undefined;
  logOutRead = new Promise((resolve) => {
    wakes = resolve;
  });
  await opensWaiting("code");
  isCodeLost = true;
  await release();
  expect(net.held.word).toBe("Mine");
  logOutRead = null;
  wakes();
  await turns();
  expect([isLogOutOwed(), signedOutHere()]).toEqual([true, true]);
  says("online")();
  await turns();
  expect([isLogOutOwed(), net.held.word]).toEqual([false, NOBODY]);
});

it("uses the site’s sign in no second time, its first lost, once a code typed was right and Log out was heard", async () => {
  rememberSignedOut();
  isCodeLost = true;
  await open();
  expect(codes.all).toBe(1);
  isCodeLost = false;
  await type("9800000001");
  held = "home";
  await type("246810");
  expect([codes.all, isWaiting]).toEqual([1, true]);
  // Pressed in another window, and heard: the phone's mark is what it was as the app opened.
  elsewhere("log out");
  heardElsewhere();
  await release();
  expect([codes.all, signedOutHere(), document.querySelector("input")?.value]).toEqual([1, true, ""]);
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
      home = pick(["in", "slow", "over", "lost"]);
    },
    "waits a code": () => {
      if (!isWaiting) held = pick(["lock", "code", "read", "let go"]);
    },
    types: async () => {
      if (isAt(login.mobile.title)) await type("9800000001");
      if (isAt(login.code.title)) await type("246810");
    },
    // A code of this one waits, the next person signs in there, and this window is told: their Home, or its read.
    "two codes": async () => {
      if (isWaiting) return;
      held = pick(["lock", "code", "read"]);
      await steps.types?.();
      if (letGo.length === 0) return;
      [held, home] = [pick([null, null, "home"]), pick(["in", "slow"])];
      elsewhere("sign in");
      told();
      await turns();
    },
    // One's turn comes once the next person is in there: it is wrong, or was sent before.
    "a code too late": async () => {
      if (isWaiting) return;
      [held, isCodeRight, isCodeLost] = ["lock", pick([true, false]), false];
      await steps.types?.();
      if (letGo.length === 0) return;
      elsewhere("sign in");
      await steps.release?.();
    },
    code: () => {
      [isCodeRight, isCodeLost] = [pick([true, true, false]), pick([true, false, false])];
    },
    hold: () => {
      if (!isWaiting) hold();
    },
    "log out elsewhere": () => {
      elsewhere("log out");
    },
    "log out heard elsewhere": () => {
      elsewhere("log out");
      heardElsewhere();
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
      [isChanged, clock] = [true, clock + 1];
      [pressedAt, mayBeIn] = [clock, false];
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
  isOneToABrowser = true;
  const expectTheirsIn = () => {
    if (theirsAt > Math.max(pressedAt, doubtedAt) && !isWaiting)
      expect(signedOutHere(), `${at()}: logged out by a code refused`).toBe(false);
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
    if (!mayBeIn && !isWaiting) expect(signedOutHere(), `${at()}: in by a code from before the Log out`).toBe(true);
    expectTheirsIn();
    expect(codes.late, `${at()}: the site's sign in used late`).toBe(0);
    expect(codes.all, `${at()}: the site's sign in used twice`).toBeLessThan(2);
    // Before any more word of it: what is drawn is right by itself.
    if (!isTold || isWaiting) continue;
    expect([null, net.held.word], `${at()}: another person's Home`).toContain(homeDrawn());
    if (homeDrawn() !== null) expect(signedOutHere(), `${at()}: a Home on a phone signed out`).toBe(false);
  }
  await release();
  expectTheirsIn();
  told();
  await turns();
  const isAtLogin = [login.mobile.title, login.code.title, login.help.title].some(isAt);
  expect(isAtLogin, `${at()}: ${document.body.textContent}`).toBe(signedOutHere());
  expect([null, net.held.word], `${at()}: another person's Home`).toContain(homeDrawn());
}

it.each(Array.from({ length: 60 }, (_, at) => at + 1))(
  "goes by the mark as it stands, whichever wait another window comes in: order %i",
  { timeout: 60_000 },
  live,
);
