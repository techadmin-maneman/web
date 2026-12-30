// The client app open on ./app-home-network.ts's phone, for ./app-home-drawn.test.ts: its real App and usage switch, a
// Home that says which was drawn, and what a person does to it.

// Loaded before any test's clock starts: the first load can outlast a test's limit, and a test cut off runs on under the next.
import "../../apps/app/src/App.tsx";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";
import type { useSession } from "../../apps/app/src/session.ts";
import {
  answerWrite,
  begin,
  marksOfThePhone,
  net,
  pass,
  readHome,
  startWorker,
  stopWithThePage,
  throughWorker,
  whileOpen,
} from "./app-home-network.ts";
import { contractChecked } from "./contract-fetch.ts";

export const seen = {
  session: null as ReturnType<typeof useSession> | null,
  /** Each Home drawn, as it took the last one's place. */
  drawn: [] as string[],
  /** Whether "No connection" stood at any time since this was last emptied. */
  cutOff: false,
  isMeasured: false,
};
/** The app's own code, new with each page opened, so what one page counted is not the next one's. */
export let api: typeof import("../../apps/app/src/api.ts");
let sessions: typeof import("../../apps/app/src/session.ts");
let switches: typeof import("../../apps/app/src/profile/UsageLine.tsx");
vi.mock("../../apps/app/src/home/HomeScreen.tsx", () => ({
  HomeScreen: () => {
    // Its own window's code, though another window has opened since.
    const [own] = useState(() => ({ sessions, switches }));
    const session = own.sessions.useSession();
    seen.session = session;
    if (seen.drawn.at(-1) !== session.me.name) seen.drawn.push(session.me.name);
    seen.cutOff ||= session.offline;
    return createElement(
      "div",
      null,
      createElement("h1", null, session.me.name),
      createElement(own.switches.UsageLine, { measured: session.me.usage_measured, onSwitched: session.refresh }),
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
          net.isIn = true;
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
export const VISIT = "11111111-1111-4111-8111-111111111111";
let root: Root;
/** A second window's, open beside the first. */
let beside: Root | null = null;

export const shown = () => document.querySelector("h1")?.textContent ?? null;
export function session() {
  if (seen.session === null) throw new Error("not signed in");
  return seen.session;
}
/** Home read again on a timer. */
export const look = () => {
  session().refresh();
};
/** A press: sent, answered, and Home read again after it. */
export const press = async () => {
  const { refresh } = session();
  if ((await api.api.removeFitCode(VISIT)).ok) refresh();
};
/** A press in a sheet still open over Home, which no page reads again. */
export const booked = () => api.api.removeFitCode(VISIT);
/** The switch "Help improve the app". */
export const flick = () => {
  act(() => {
    document.querySelector<HTMLElement>("[role=switch]")?.click();
  });
};

beforeEach(async () => {
  vi.useFakeTimers({
    now: new Date("2026-12-10T06:00:00Z"),
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("localStorage", marksOfThePhone());
  begin();
  Object.assign(seen, { session: null, drawn: [], cutOff: false, isMeasured: false });
  net.worker = await startWorker();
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
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The app's own code, anew. */
async function loaded() {
  vi.resetModules();
  [api, sessions, switches] = await Promise.all([
    import("../../apps/app/src/api.ts"),
    import("../../apps/app/src/session.ts"),
    import("../../apps/app/src/profile/UsageLine.tsx"),
  ]);
  const { App } = await import("../../apps/app/src/App.tsx");
  return createElement(App, { linked: null as never });
}
export async function open(within = 500): Promise<void> {
  const app = await loaded();
  stopWithThePage();
  act(() => {
    root.render(app);
  });
  await pass(within);
}
/** The app opened in a second window of the same phone, the first still open. Closing closes both. */
export async function openBeside(within = 500): Promise<void> {
  const app = await loaded();
  beside = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    beside?.render(app);
  });
  await pass(within);
}
export function close(): void {
  net.page += 1;
  act(() => {
    root.unmount();
    beside?.unmount();
  });
  beside = null;
  document.body.replaceChildren();
  Object.assign(seen, { session: null, drawn: [], cutOff: false, isMeasured: false });
  root = createRoot(document.body.appendChild(document.createElement("div")));
}
/** The app closed, and opened again with no signal. */
export async function openAgainOffline(): Promise<void> {
  close();
  [net.readsTake, net.write, net.writeTakes] = [[null], "unsent", 100];
  await open();
}
/** The next to use the phone signs in on the login. */
export const signIn = () => {
  act(() => {
    document.querySelector<HTMLElement>("#sign-in")?.click();
  });
};
