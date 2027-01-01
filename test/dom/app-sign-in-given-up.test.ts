// A log out the API never heard, and a sign in given up half way on the login after it (apps/app/src/App.tsx, with its
// real login): only a code that was right stands for a log out, so the next opening still sends it. And a sign in the
// site handed over, which is for a login that is the first thing the app draws, and for no other.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../apps/app/src/App.tsx";
import { states } from "../../apps/app/src/content.ts";
import { login } from "../../apps/app/src/content/login.ts";
import { rememberOwed, signedOutHere } from "../../apps/app/src/lib/signed-out.ts";
import { useSession } from "../../apps/app/src/session.ts";
import { begin, marksOfThePhone, me } from "./app-home-network.ts";
import type { LinkedLogin } from "../../apps/app/src/login/linked-mobile.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

vi.mock("@maneman/ui/useTurnstile", () => ({
  appSiteKey: () => "",
  useTurnstile: () => ({ box: () => undefined, token: () => Promise.resolve("t"), renew: () => undefined }),
}));

vi.mock("../../apps/app/src/home/HomeScreen.tsx", () => ({
  HomeScreen: () => createElement("button", { id: "log-out", onClick: useSession().logOut }, "Home"),
}));

/** Loaded afresh, as another window changed who is in, the app is opened anew. */
vi.mock("../../apps/app/src/lib/load-afresh.ts", () => ({
  loadAfresh: () => {
    root.render(createElement(App, { key: crypto.randomUUID(), linked: NO_LINK }));
  },
}));

const CODE = { challenge_id: "c4000000-0000-4000-8000-000000000001", expires_in_s: 600, resend_in_s: 0 };

let root: Root;
/** Each path asked of the API, in order. */
let asked: string[];
/** Whether the log out finds the API. */
let isHeard: boolean;
/** What a read of Home finds: them in, their session over, or no network. */
let home: "in" | "over" | "lost";

function answer(path: string): Response {
  asked.push(path);
  if (path === "/api/auth/otp") return Response.json({ ...CODE, channel: "whatsapp", sms_in_s: 0 }, { status: 202 });
  if (path === "/api/auth/verify") return Response.json({ verified: false, attempts_left: 2 });
  if (path === "/api/me" && home === "in") return Response.json(me());
  if (path === "/api/me" && home === "over")
    return Response.json({ error: { code: "session_required", request_id: "r-1" } }, { status: 401 });
  if (path === "/api/auth/logout" && isHeard) return new Response(null, { status: 204 });
  throw new TypeError("no network");
}

const NO_LINK: LinkedLogin = { mobile: "", signIn: null };
async function open(linked = NO_LINK): Promise<void> {
  asked = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(createElement(App, { linked }));
  });
  await answered();
  await answered();
}
function close(): void {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
}

beforeEach(() => {
  begin();
  [home, isHeard] = ["lost", true];
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url) => Promise.resolve().then(() => answer(url))),
  );
  vi.stubGlobal("localStorage", marksOfThePhone());
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

async function type(value: string): Promise<void> {
  const box = document.querySelector("input");
  if (box === null) throw new Error(`no box to type in: ${document.body.textContent}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await answered();
}
async function submit(): Promise<void> {
  act(() => {
    document.querySelector<HTMLElement>("button[type=submit]")?.click();
  });
  await answered();
}

it.each([
  { left: "once the code was sent", isTried: false },
  { left: "after a wrong code", isTried: true },
])("still owes the log out where the next sign in is given up $left", async ({ isTried }) => {
  rememberOwed();
  isHeard = false;
  await open();
  await type("9800000001");
  await submit();
  expect(document.body.textContent).toContain(login.code.title);
  if (isTried) {
    await type("123456");
    if (!asked.includes("/api/auth/verify")) await submit();
    expect(asked).toContain("/api/auth/verify");
    await answered();
    expect(document.body.textContent).toContain(login.code.title);
  }
  expect(signedOutHere()).toBe(true);
  close();
  isHeard = true;
  await open();
  expect(asked).toEqual(["/api/auth/logout"]);
  expect(document.body.textContent).toContain(login.mobile.title);
});

describe("a sign in the site handed over", () => {
  const HANDED: LinkedLogin = { mobile: "9800000001", signIn: { challengeId: CODE.challenge_id, code: "246810" } };
  const verified = () => asked.filter((path) => path === "/api/auth/verify").length;
  /** Log out pressed in another window. */
  const elsewhere = () => {
    rememberOwed();
    act(() => {
      window.dispatchEvent(new Event("storage"));
    });
  };
  const here = () => {
    act(() => {
      document.querySelector<HTMLElement>("#log-out")?.click();
    });
  };

  it.each([
    { on: "a phone signed out", isMarked: true, finds: "lost" },
    { on: "a session that is over", isMarked: false, finds: "over" },
  ] as const)("is used by the login the app opens on, on $on", async ({ isMarked, finds }) => {
    if (isMarked) rememberOwed();
    home = finds;
    await open(HANDED);
    await vi.waitFor(() => {
      expect(verified()).toBe(1);
    });
  });

  it.each([
    { pressed: "here", finds: "in", press: here },
    { pressed: "in another window", finds: "in", press: elsewhere },
    { pressed: "in another window, over the error state", finds: "lost", press: elsewhere },
  ] as const)("signs nobody in again once Log out is pressed $pressed", async ({ finds, press }) => {
    home = finds;
    await open(HANDED);
    expect([document.querySelector("#log-out") !== null, verified()]).toEqual([finds === "in", 0]);
    press();
    for (let turn = 0; turn < 5; turn += 1) await answered();
    expect(document.body.textContent).toContain(login.mobile.title);
    expect([verified(), signedOutHere(), document.querySelector("input")?.value]).toEqual([0, true, ""]);
  });

  it("signs nobody in where Log out is pressed in another window just before the error state is drawn", async () => {
    let found: (kept: undefined) => void = () => undefined;
    vi.stubGlobal("caches", {
      match: () => new Promise((resolve) => (found = resolve)),
      delete: () => Promise.resolve(true),
    });
    await open(HANDED);
    elsewhere();
    found(undefined);
    await answered();
    const again = [...document.querySelectorAll("button")].find((each) => each.textContent === states.error.retry);
    act(() => again?.click());
    for (let turn = 0; turn < 5; turn += 1) await answered();
    expect(document.body.textContent).toContain(login.mobile.title);
    expect([verified(), signedOutHere(), document.querySelector("input")?.value]).toEqual([0, true, ""]);
  });

  it("is not used once the error state was drawn first: “Try again” finds the session over, and the login is plain", async () => {
    await open(HANDED);
    home = "over";
    const again = [...document.querySelectorAll("button")].find((each) => each.textContent === states.error.retry);
    expect(again).toBeDefined();
    act(() => again?.click());
    for (let turn = 0; turn < 5; turn += 1) await answered();
    expect(document.body.textContent).toContain(login.mobile.title);
    expect([verified(), document.querySelector("input")?.value]).toEqual([0, ""]);
  });

  it("signs nobody in where Log out is pressed in another window as the app opens", async () => {
    home = "in";
    const opening = open(HANDED);
    rememberOwed();
    await opening;
    for (let turn = 0; turn < 5; turn += 1) await answered();
    expect([verified(), signedOutHere()]).toEqual([0, true]);
  });
});
