// What the console's message-alert tests share (ops-message-banner.test.ts, ops-phone-alerts.test.ts, ops-alerts-choice.test.ts): the API's
// answers, a browser whose push parts are stand-ins, and the page they draw on. The push address, its keys and every
// name and number are made up.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import { focusWas } from "../../packages/ui/hold-open.ts";
import type { MessageAlerts } from "../../apps/ops/src/api.ts";
import { MessageAlertsRead } from "../../apps/ops/src/lib/message-alerts.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

export const KEY = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
export const ENDPOINT = "https://fcm.googleapis.com/fcm/send/care-phone";
const KEYS = { p256dh: "made-up-public-key", auth: "made-up-secret" };
/** What the API is given of the device. */
export const SUBSCRIBED = { endpoint: ENDPOINT, ...KEYS };

export const NOTHING_WAITING: MessageAlerts = { rings: true, priority: [], waiting: 0, urgent: false, push_key: KEY };

export interface Console {
  /** What the API answers of the messages waiting; changed by a test before it draws. */
  alerts: MessageAlerts;
  /** Whether the API takes a device's subscription, or lets one go. */
  takes: boolean;
  /** Whether it never answers one let go. */
  hangs: boolean;
  /** The subscriptions given to the API, and the addresses it was told ring no more. */
  readonly given: unknown[];
  readonly dropped: unknown[];
  /** Whether giving one was a write on its way, which would hold an open drawer until it was answered. */
  readonly held: boolean[];
  /** The cities the alerts were read for, in order; "" for every one. */
  readonly asked: string[];
  readonly page: HTMLDivElement;
  draw(of: ReactNode): Promise<void>;
  leave(): void;
}

export function openConsole(): Console {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const page = document.createElement("div");
  document.body.append(page);
  const root: Root = createRoot(page);
  const opened: Console = {
    alerts: NOTHING_WAITING,
    takes: true,
    hangs: false,
    given: [],
    dropped: [],
    held: [],
    asked: [],
    page,
    draw: async (of) => {
      act(() => {
        root.render(createElement(MessageAlertsRead, null, of));
      });
      await answered();
    },
    leave: () => {
      act(() => {
        root.unmount();
      });
      page.remove();
      localStorage.clear();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    },
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(url, "https://fake.maneman.test");
      const refused = (status: number, code: string) =>
        Promise.resolve(Response.json({ error: { code, request_id: "r" } }, { status }));
      // Who is signed in is nobody, here, so the API decides.
      if (pathname === "/api/whoami") return refused(500, "internal_error");
      if (pathname === "/api/message-alerts") {
        opened.asked.push(searchParams.get("city") ?? "");
        return Promise.resolve(Response.json(opened.alerts));
      }
      if (pathname === "/api/message-alerts/phone/off") {
        opened.dropped.push(typeof init?.body === "string" ? JSON.parse(init.body) : null);
        if (opened.hangs) return new Promise<Response>(() => undefined);
        return opened.takes ? Promise.resolve(new Response(null, { status: 204 })) : refused(500, "internal_error");
      }
      if (pathname === "/api/message-alerts/phone") {
        opened.held.push(focusWas() !== null);
        opened.given.push(typeof init?.body === "string" ? JSON.parse(init.body) : null);
        return opened.takes ? Promise.resolve(new Response(null, { status: 204 })) : refused(500, "internal_error");
      }
      return undefined;
    }),
  );
  return opened;
}

/**
 * A browser that can take pushes, with what its owner has said of notifications; the workers it was asked to keep. One
 * that takes them already holds its subscription, until it lets it go.
 */
export function browser(
  said: NotificationPermission,
  answers: NotificationPermission = said,
  { subscribed = false } = {},
): string[] {
  const registered: string[] = [];
  let holds = subscribed;
  vi.stubEnv("PROD", true);
  vi.stubGlobal("Notification", { permission: said, requestPermission: () => Promise.resolve(answers) });
  // Only its presence is read: whether this browser can take pushes at all.
  vi.stubGlobal("PushManager", {});
  const subscription = {
    endpoint: ENDPOINT,
    options: { applicationServerKey: null },
    toJSON: () => ({ endpoint: ENDPOINT, keys: KEYS }),
    unsubscribe: () => {
      holds = false;
      return Promise.resolve(true);
    },
  };
  const registration = {
    pushManager: {
      getSubscription: () => Promise.resolve(holds ? subscription : null),
      subscribe: () => {
        holds = true;
        return Promise.resolve(subscription);
      },
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(subscribed || registered.length > 0 ? registration : undefined),
      register: (url: string) => {
        registered.push(url);
        return Promise.resolve(registration);
      },
    },
  });
  return registered;
}

/** Presses the button of that name on the page, and waits for what comes of it. */
export async function press(page: HTMLElement, name: string): Promise<void> {
  await act(async () => {
    buttonOf(page, name)?.click();
    await answered();
  });
}

export const buttonOf = (page: HTMLElement, name: string): HTMLButtonElement | undefined =>
  [...page.querySelectorAll("button")].find((each) =>
    (each.getAttribute("aria-label") ?? each.textContent).includes(name),
  );
