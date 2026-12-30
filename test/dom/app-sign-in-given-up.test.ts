// A log out the API never heard, and a sign in given up half way on the login after it (apps/app/src/App.tsx, with its
// real login): only a code that was right stands for a log out, so the next opening still sends it.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../apps/app/src/App.tsx";
import { login } from "../../apps/app/src/content/login.ts";
import { rememberOwed, signedOutHere } from "../../apps/app/src/lib/signed-out.ts";
import { marksOfThePhone } from "./app-home-network.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

vi.mock("@maneman/ui/useTurnstile", () => ({
  appSiteKey: () => "",
  useTurnstile: () => ({ box: () => undefined, token: () => Promise.resolve("t"), renew: () => undefined }),
}));

const CODE = { challenge_id: "c4000000-0000-4000-8000-000000000001", expires_in_s: 600, resend_in_s: 0 };

let root: Root;
/** Each path asked of the API, in order. */
let asked: string[];
/** Whether the log out finds the API. */
let isHeard: boolean;

function answer(path: string): Response {
  asked.push(path);
  if (path === "/api/auth/otp") return Response.json({ ...CODE, channel: "whatsapp", sms_in_s: 0 }, { status: 202 });
  if (path === "/api/auth/verify") return Response.json({ verified: false, attempts_left: 2 });
  if (path === "/api/auth/logout" && isHeard) return new Response(null, { status: 204 });
  throw new TypeError("no network");
}

async function open(): Promise<void> {
  asked = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(createElement(App, { linked: { mobile: "", signIn: null } }));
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
