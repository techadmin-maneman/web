// This phone's alerts end as its client signs out (apps/app/src/alerts/kept-push.ts; packages/web-kit/web-push.ts), with
// a signal or without, and never the next person's.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useKeptPush } from "../../apps/app/src/alerts/kept-push.ts";
import { keepSubscription } from "../../apps/app/src/alerts/push.ts";
import { rememberOwed, rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { contractChecked } from "./contract-fetch.ts";

const KEY = "AAAA";
type Kind = Parameters<typeof useKeptPush>[0];

/** The one subscription the browser holds, by the order it was made in; null for none. */
let held: number | null;
let made: number;
/** What the push service waits for before it subscribes. */
let subscribes: Promise<void>;
/** The API's answers, each subscription given to it still waiting. */
let given: string[];
let root: Root;

const subscription = (nth: number) => ({
  endpoint: `https://push.test/${String(nth)}`,
  options: { applicationServerKey: new Uint8Array(3).buffer },
  unsubscribe: () => {
    if (held === nth) held = null;
    return Promise.resolve(true);
  },
});

/** A browser's locks: one holder of a name at a time, in the order asked. */
function locks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_: string, work: () => Promise<unknown>) => {
      const mine = last.then(work);
      last = mine.catch(() => undefined);
      return mine;
    },
  };
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("PROD", true);
  [held, made, given, subscribes] = [null, 0, [], Promise.resolve()];
  const pushManager = {
    getSubscription: () => Promise.resolve(held === null ? null : subscription(held)),
    subscribe: async () => {
      await subscribes;
      made += 1;
      held = made;
      return subscription(made);
    },
  };
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission: "granted" });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  });
  Object.defineProperty(navigator, "locks", { configurable: true, value: locks() });
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (input, init) => {
      const { url, method } = new Request(new URL(String(input), "https://maneman.test"), init);
      if (method === "GET") return Promise.resolve(Response.json({ alerts: [], push_key: KEY }));
      given.push(url);
      // No signal: it never answers.
      return new Promise<Response>(() => undefined);
    }),
  );
  rememberSignedIn();
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  for (const name of ["serviceWorker", "locks"]) Reflect.deleteProperty(navigator, name);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const settled = () => act(() => new Promise((done) => setTimeout(done, 20)));
const Probe = ({ kind }: { readonly kind: Kind }) => {
  useKeptPush(kind);
  return null;
};
async function draws(kind: Kind) {
  act(() => {
    root.render(createElement(Probe, { kind }));
  });
  await settled();
}

it("ends at the press, with the API still to answer the one it was given", async () => {
  await draws("in");
  expect([held, given]).toEqual([1, [expect.stringContaining("/push-subscriptions")]]);
  rememberOwed();
  await draws("out");
  expect(held).toBeNull();
});

it("ends one still being made as the press comes, and gives the API none after it", async () => {
  let comes = () => undefined as void;
  subscribes = new Promise((done) => (comes = done));
  await draws("in");
  rememberOwed();
  await draws("out");
  comes();
  await settled();
  expect([made, held]).toEqual([1, null]);
  await expect(keepSubscription(KEY)).resolves.toBe(false);
  expect([made, held]).toEqual([1, null]);
});

it("is the next person's, made anew, and a window that learns of the sign out late does not end it", async () => {
  await draws("in");
  rememberOwed();
  await draws("out");
  rememberSignedIn();
  await draws("in");
  expect(held).toBe(2);
  await draws("out");
  expect(held).toBe(2);
});

it("a phone that is only being looked up keeps its subscription", async () => {
  held = made = 1;
  await draws("checking");
  await draws("failed");
  expect(held).toBe(1);
});
