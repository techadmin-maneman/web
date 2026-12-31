// A page of the client app is one person's (apps/app/src/App.tsx, api.ts): once another window has signed them out, or
// somebody else in, it writes nothing more, whatever was pressed on it and at whichever wait, and is loaded afresh, once.
// The whole app here, with its real client; the browser's cookie is the next person's from the moment they sign in.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, leaveHome, putBack } from "../../apps/app/src/api.ts";
import { App } from "../../apps/app/src/App.tsx";
import { rememberOwed, rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { UsageLine } from "../../apps/app/src/profile/UsageLine.tsx";
import { useShareFlow, type ShareFlow } from "../../apps/app/src/refer/share-flow.ts";
import { during } from "../../packages/web-kit/mid-act.ts";
import { begin, locksOfTheBrowser, marksOfThePhone, me, randomOf } from "./app-home-network.ts";
import { contractChecked, olderApi } from "./contract-fetch.ts";

const ID = "c4000000-0000-4000-8000-000000000001";

/** How often the page asked to be loaded afresh. A browser then opens another; this one runs on, as if it never did. */
let loads: number;
vi.mock("../../apps/app/src/lib/load-afresh.ts", () => ({
  loadAfresh: () => {
    loads += 1;
  },
}));
/** The invite's sheet, by what it does. */
let flow: ShareFlow;
vi.mock("../../apps/app/src/home/HomeScreen.tsx", () => ({
  HomeScreen: () => {
    flow = useShareFlow();
    return createElement(
      "div",
      null,
      "Home",
      createElement(UsageLine, { measured: true, onSwitched: () => undefined }),
    );
  },
}));

/** Whose cookie the browser has, and what was written with it. */
let cookie: "theirs" | "the next one's";
let written: string[];
/** The answers since the press; the one that somebody else signs in at, or signs them out; and what becomes of it here. */
let answers: number;
let at: number | null;
let isTold: boolean;
let isLost: boolean;
let becomes: "somebody else" | "nobody";
let isSharing: "personal" | "house";
let asksCode: Promise<void> | null;
let root: Root;

const tell = (name: "storage" | "visibilitychange") => {
  (name === "storage" ? window : document).dispatchEvent(new Event(name));
};
function changes(): void {
  cookie = "the next one's";
  if (becomes === "nobody") rememberOwed();
  else rememberSignedIn();
  if (isTold) tell("storage");
}
const INVITE = () => ({
  ...{ code: "AB12CD34", link: "https://maneman.test/r/AB12CD34", named: false, invite_credits: null },
  ...{
    card: { state: isSharing, version: 3, consented: true },
    credits: { visits: 1, earliest_expiry: null, expiring_visits: 0 },
  },
  fitted: [],
});
const SINCE = "2027-03-01T08:00:00.000Z";
function answerTo(method: string, url: string): Response {
  if (url === "/api/me") return Response.json(me());
  if (url === "/api/refer") return Response.json(INVITE());
  if (url === "/api/photos") return Response.json({ visits: [], try_ons: [] });
  if (url.startsWith("/api/refer/card") && method === "GET") return new Response("a card");
  if (url === "/api/refer/card") {
    isSharing = method === "POST" ? "personal" : "house";
    return method === "POST" ? Response.json({ version: 4 }) : new Response(null, { status: 204 });
  }
  if (url.endsWith("/usage-measurement")) return Response.json({ measured: false, since: SINCE });
  if (url.startsWith("/api/consents/"))
    return Response.json({ purpose: url.split("/").at(-1), granted: true, since: SINCE });
  if (url.endsWith("/deletion-request"))
    return Response.json({ state: "requested", requested_at: SINCE }, { status: 202 });
  return new Response(null, { status: 204 });
}

async function answered(url: string, init: RequestInit): Promise<Response> {
  // The app's own file, the example's picture.
  if (!url.startsWith("/api/")) return olderApi(new Response("a picture"));
  const method = init.method ?? "GET";
  if (url.endsWith("/verify")) {
    await asksCode;
    return Response.json({ verified: false, attempts_left: 2 });
  }
  if (method !== "GET") written.push(`${cookie}: ${method} ${url}`);
  await turn();
  const isIt = answers === at;
  answers += 1;
  if (isIt) changes();
  if (isLost && method !== "GET") throw new TypeError("no network");
  return answerTo(method, url);
}

/** The app opened with them in, on Home. */
async function opens(): Promise<void> {
  [loads, cookie, written, at] = [0, "theirs", [], null];
  rememberSignedIn();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(createElement(App, { linked: { mobile: "", signIn: null } }));
  });
  await settled();
  expect(document.body.textContent).toContain("Home");
  answers = 0;
}
async function closes(): Promise<void> {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  await leaveHome();
}

beforeEach(async () => {
  begin();
  [isTold, isLost, becomes, isSharing, asksCode] = [true, false, "somebody else", "house", null];
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("localStorage", marksOfThePhone());
  Reflect.defineProperty(navigator, "locks", { configurable: true, value: locksOfTheBrowser() });
  vi.stubGlobal("fetch", contractChecked("client", answered));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:card");
  window.history.replaceState(null, "", "/");
  await opens();
});
afterEach(async () => {
  await closes();
  Reflect.deleteProperty(navigator, "locks");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const turn = () => new Promise((done) => setTimeout(done, 0));
async function settled(): Promise<void> {
  for (let each = 0; each < 25; each += 1) await act(turn);
}
const button = (words: string) => [...document.querySelectorAll("button")].find((each) => each.textContent === words);
const flick = () => document.querySelector<HTMLElement>("[role=switch]")?.click();

/** What is pressed, and what it sends where nobody else comes. */
const ACTS: Readonly<Record<string, { press: () => unknown; sends: number }>> = {
  "their own card": { press: () => flow.makeTheirOwn(false), sends: 1 },
  "a yes to their own card": { press: () => flow.makeTheirOwn(true), sends: 2 },
  "the example": { press: () => flow.takeTheExample(), sends: 1 },
  "the usage switch, and its Undo": {
    press: async () => {
      flick();
      for (let each = 0; each < 12; each += 1) await turn();
      button("Undo")?.click();
    },
    sends: 2,
  },
  "a write behind an Undo": {
    press: () => {
      void putBack(() => api.requestDeletion());
      void api.signOutOthers();
    },
    sends: 2,
  },
  "three writes that ask nobody whose press it is": {
    press: async () => {
      await api.switchConsent("whatsapp_visits", true, "app_profile");
      await api.requestDeletion();
      await api.signOutOthers();
    },
    sends: 3,
  },
};
const isTheirs = (each: string) => each.startsWith("theirs: ");

it.each(Object.entries(ACTS))("%s goes through, with nobody else in", async (_, { press, sends }) => {
  act(() => void press());
  await settled();
  expect([written.length, written.every(isTheirs), loads]).toEqual([sends, true, 0]);
});

const WAITS = Object.keys(ACTS).flatMap((name) =>
  (["somebody else", "nobody"] as const).flatMap((who) => [0, 1, 2].map((nth) => ({ name, who, nth }))),
);
it.each(WAITS)(
  "$name: nothing more is written with $who in from wait $nth, and one load",
  async ({ name, who, nth }) => {
    for (isTold of [true, false]) {
      [becomes, at] = [who, nth];
      act(() => void ACTS[name]?.press());
      await settled();
      // An act of fewer waits: they come once it is done.
      if (cookie === "theirs") changes();
      act(() => {
        tell("visibilitychange");
        tell("storage");
      });
      void api.requestDeletion();
      await settled();
      expect(
        written.filter((each) => !isTheirs(each)),
        isTold ? "told" : "not told",
      ).toEqual([]);
      expect([loads, document.body.textContent.includes("Home")]).toEqual([1, false]);
      await closes();
      await opens();
    }
  },
);

it.each(Array.from({ length: 80 }, (_, seed) => seed + 1))(
  "writes nothing as the next one, whatever is pressed and whenever they come: order %i",
  { timeout: 30_000 },
  async (seed) => {
    const random = randomOf(seed);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
    const did: string[] = [];
    [at, isTold, isLost] = [Math.floor(random() * 8), pick([true, false]), pick([true, false, false])];
    [becomes, isSharing] = [pick(["somebody else", "nobody"]), pick(["personal", "house"])];
    for (let step = 0; step < 10; step += 1) {
      const name = pick([...Object.keys(ACTS), "front", "waits", "waits"]);
      did.push(name);
      act(() => {
        if (name === "front") tell("visibilitychange");
        else void ACTS[name]?.press();
      });
      for (let each = random() * 6; each > 0; each -= 1) await act(turn);
    }
    if (cookie === "theirs") changes();
    act(() => {
      tell("storage");
    });
    await settled();
    expect(
      written.filter((each) => !isTheirs(each)),
      did.join(", "),
    ).toEqual([]);
    expect(loads, did.join(", ")).toBe(1);
  },
);

it("waits to load for a payment under way, and writes nothing meanwhile", async () => {
  let paid: () => void = () => undefined;
  const paying = during("paying", () => new Promise<void>((done) => (paid = done)));
  act(changes);
  await settled();
  void api.requestDeletion();
  expect([loads, written]).toEqual([0, []]);
  paid();
  await paying;
  await vi.waitFor(() => {
    expect(loads).toBe(1);
  }, 2_000);
});

it("waits to load for a code sent from it, whose answer marks the phone", async () => {
  let answered: () => void = () => undefined;
  asksCode = new Promise((done) => (answered = done));
  const code = api.verify(ID, "246810");
  await settled();
  expect([loads, document.body.textContent.includes("Home")]).toEqual([0, false]);
  answered();
  await act(() => code);
  await settled();
  expect(loads).toBe(1);
});
