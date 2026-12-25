// Where a second press would cost most, signing off a fit (apps/app/src/home/SignOffPanel.tsx) and ruling on a disputed
// charge (apps/ops/src/payments/Disputes.tsx): while the first is on its way its button is busy, not off, so it keeps the
// keyboard, and another press, by the keyboard too, sends nothing. Of the two rulings only the one pressed is busy.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DISPUTES } from "../../e2e/ops/fixtures/queues.ts";
import type { Me, VisitSummary } from "../../apps/app/src/api.ts";
import { live } from "../../apps/app/src/content.ts";
import { SignOffPanel } from "../../apps/app/src/home/SignOffPanel.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { noShows } from "../../apps/ops/src/content.ts";
import { Disputes } from "../../apps/ops/src/payments/Disputes.tsx";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

let page: HTMLDivElement;
let root: Root;
let sent: string[];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  sent = [];
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  forgetKept();
  vi.unstubAllGlobals();
});

/** The screen drawn, its reads answered and its writes counted and never answered. */
async function show(surface: "client" | "ops", element: ReactElement, reads: (path: string) => unknown) {
  vi.stubGlobal(
    "fetch",
    contractChecked(surface, (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://fake.maneman.test").pathname;
      if ((init?.method ?? "GET") !== "GET") {
        sent.push(path);
        return new Promise<Response>(() => undefined);
      }
      const body = reads(path);
      return Promise.resolve(body === undefined ? notTheApi() : Response.json(body));
    }),
  );
  act(() => {
    root.render(element);
  });
  await answered();
}

function button(words: string): HTMLButtonElement {
  const found = [...page.querySelectorAll("button")].find((each) => each.textContent.includes(words));
  if (found === undefined) throw new Error(`no button says ${words}`);
  return found;
}

/** Pressed by a finger, or by the keyboard, whose Enter or Space a browser turns into a click that counts none. */
async function press(each: HTMLButtonElement, by: "finger" | "keyboard" = "finger") {
  act(() => {
    each.focus();
    each.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: by === "finger" ? 1 : 0 }));
  });
  await answered();
}

/** Pressed once and again both ways while it is on its way: one thing sent, and the button still under the keyboard. */
async function sendsOnce(each: HTMLButtonElement) {
  await press(each);
  expect(sent).toHaveLength(1);
  await press(each);
  await press(each, "keyboard");
  expect(sent).toHaveLength(1);
  expect(each.disabled).toBe(false);
  expect(each.getAttribute("aria-busy")).toBe("true");
  expect(document.activeElement).toBe(each);
}

describe("signing off a fit", () => {
  const copy = live.signOff;
  const visit = {
    id: "11111111-1111-4111-8111-111111111111",
    type: "replacement",
    sign_off: { state: "asked", checks: null, flag_text: null, asks: 1, signed_at: null },
  } as unknown as VisitSummary;
  const panel = createElement(
    SessionContext,
    {
      value: {
        me: { guarantee_days: 14 } as unknown as Me,
        offline: false,
        refresh: () => undefined,
        reread: () => Promise.resolve(true),
        logOut: () => Promise.resolve(true),
      },
    },
    createElement(SignOffPanel, { visit, technician: "Imran" }),
  );

  it("is sent once however often it is pressed", async () => {
    await show("client", panel, () => undefined);
    for (const check of Object.values(copy.checks)) await press(button(check));
    await sendsOnce(button(copy.happy));
  });
});

describe("ruling on a disputed charge", () => {
  const copy = noShows.dispute;

  it.each([
    [copy.refund, copy.uphold],
    [copy.uphold, copy.refund],
  ])("%s is sent once, and %s is off meanwhile", async (pressed, other) => {
    const read = (path: string) => (path === "/api/no-shows/disputes" ? DISPUTES : undefined);
    await show("ops", createElement(Disputes, { onRuled: () => undefined, onCount: () => undefined }), read);
    const box = page.querySelector("textarea");
    if (box === null) throw new Error("no box for the reason");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        box,
        "The photograph is dark.",
      );
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await sendsOnce(button(pressed));
    const waits = button(other);
    expect(waits.disabled || waits.getAttribute("aria-disabled") === "true").toBe(true);
    expect(waits.getAttribute("aria-busy")).toBeNull();
  });
});
