// Where a second press would cost most, signing off a fit (apps/app/src/home/SignOffPanel.tsx), ruling on a disputed
// charge (apps/ops/src/payments/Disputes.tsx), tasks chosen together (apps/ops/src/tasks/BulkActions.tsx), deciding free visits (apps/ops/src/care/Remedies.tsx), signing a phone out
// (apps/app/src/profile/SessionsCard.tsx) and a code at login (apps/app/src/login/CodeScreen.tsx): while the first is on its way its button is busy, not off, so it keeps the
// keyboard, and another press, by the keyboard too, sends nothing. Of two together only the one pressed is busy.

import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DISPUTES } from "../../e2e/ops/fixtures/queues.ts";
import type { Me, VisitSummary } from "../../apps/app/src/api.ts";
import { live, login, profile } from "../../apps/app/src/content.ts";
import type { Task } from "../../apps/ops/src/api.ts";
import { SignOffPanel } from "../../apps/app/src/home/SignOffPanel.tsx";
import { CodeScreen } from "../../apps/app/src/login/CodeScreen.tsx";
import { SessionsCard } from "../../apps/app/src/profile/SessionsCard.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { RemediesPanel } from "../../apps/ops/src/care/Remedies.tsx";
import { care } from "../../apps/ops/src/content/care.ts";
import { noShows, tasks } from "../../apps/ops/src/content.ts";
import { staffName } from "../../apps/ops/src/lib/who.ts";
import { Disputes } from "../../apps/ops/src/payments/Disputes.tsx";
import { BulkActions } from "../../apps/ops/src/tasks/BulkActions.tsx";
import { closeWords } from "../../apps/ops/src/tasks/task-closing.ts";
import type { Acting } from "../../apps/ops/src/tasks/TaskDetail.tsx";

import { askRefund, decidesVisits } from "../../apps/ops/src/content/common.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

openDialogsAsJsdomCan();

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
  const found = [...document.querySelectorAll("button")].find((each) => each.textContent.includes(words));
  if (found === undefined) throw new Error(`no button says ${words}`);
  return found;
}

/** Pressed by a finger, or by the keyboard, whose Enter or Space a browser turns into a click that counts none. */
async function press(each: HTMLElement, by: "finger" | "keyboard" = "finger") {
  act(() => {
    each.focus();
    each.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: by === "finger" ? 1 : 0 }));
  });
  await answered();
}

/** Pressed once and again both ways while it is on its way: one thing sent, and the button still under the keyboard. */
async function sendsOnce(each: HTMLButtonElement, first: "finger" | "keyboard" = "finger") {
  await press(each, first);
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
        logOut: () => undefined,
      },
    },
    createElement(SignOffPanel, { visit, technician: "Imran" }),
  );

  it("is sent once however often it is pressed", async () => {
    await show("client", panel, () => undefined);
    for (const tick of page.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) await press(tick);
    expect(page.querySelectorAll("input:checked")).toHaveLength(Object.values(copy.checks).length);
    await sendsOnce(button(copy.happy));
  });
});

/** The same of the act of a question that stands: it is read before a finger may answer it (./dialogs.ts). */
async function sendsOnceAsked(words: string) {
  expect(sent).toEqual([]);
  const answer = [...page.querySelectorAll<HTMLButtonElement>("dialog button")].find(
    (each) => each.textContent === words,
  );
  if (answer === undefined) throw new Error(`no question says ${words}`);
  await sendsOnce(answer, "keyboard");
}

/** What is typed in a box of the page. */
function typed(words: string) {
  const box = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type="checkbox"]), textarea');
  if (box === null) throw new Error("no box to type in");
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box) as object, "value")?.set?.call(box, words);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Beside the one pressed: it waits, neither busy nor off. */
function waitsBeside(other: HTMLButtonElement): void {
  expect(other.getAttribute("aria-busy")).toBeNull();
  expect(other.disabled).toBe(false);
  expect(other.dataset.settling).toBe("true");
}

describe("ruling on a disputed charge", () => {
  const copy = noShows.dispute;

  const [first] = DISPUTES.disputes;
  it.each([copy.refund, copy.uphold])("%s is sent once", async (pressed) => {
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
    if (pressed === copy.uphold) {
      await sendsOnce(button(pressed));
      waitsBeside(button(copy.refund));
      return;
    }
    await press(button(pressed));
    const { yes } = askRefund(rupees(first?.kept ?? 0), null);
    // Red, as every refund's last press is.
    expect(button(yes).className).toMatch(/destructive/);
    await sendsOnceAsked(yes);
  });
});

describe("tasks chosen together", () => {
  const copy = tasks.bulk;
  const task = {
    id: "98000000-0000-4000-8000-000000000001",
    person: { id: "22000000-0000-4000-8000-000000000011", name: "Manish Tandon" },
    facts: { group: "partial_visit", kind: "service", reason_code: "client_unwell", reason: "Client unwell" },
  } as unknown as Task;
  const nothing = () => undefined;
  const acting = {
    me: "ops@localhost",
    staff: ["ops@localhost", "anil@maneman.in"],
    mayOwn: true,
    closable: true,
    owner: null,
    onOwner: nothing,
    onClosed: nothing,
  } as unknown as Acting;
  const barOf = (one: Task) =>
    createElement(BulkActions, {
      rows: [{ group: "partial_visit", task: one, owner: null }],
      actingOn: () => acting,
      onClear: nothing,
      onKeep: nothing,
    });
  const bar = barOf(task);
  const close = closeWords("partial_visit").open;
  const three = [copy.take(1), copy.assignTo, close];

  it.each([
    [copy.take(1), () => press(button(copy.take(1)))],
    [
      copy.assignTo,
      async () => {
        await press(button(copy.assignTo));
        await press(button(staffName("anil@maneman.in")));
      },
    ],
    [
      close,
      async () => {
        await press(button(close));
        typed("Seen to by phone.");
        await press(button(copy.close(1)));
      },
    ],
  ])("%s turns only its own button busy, and the others wait", async (words, choose) => {
    await show("ops", bar, nothing);
    await choose();
    expect(sent).toHaveLength(1);
    expect(button(words).getAttribute("aria-busy")).toBe("true");
    for (const other of three.filter((each) => each !== words)) waitsBeside(button(other));
  });

  it("Close's drawer, open as they are taken, waits with its reason", async () => {
    await show("ops", bar, nothing);
    await press(button(close));
    typed("Seen to by phone.");
    await press(button(copy.take(1)), "keyboard");
    waitsBeside(button(copy.close(1)));
    act(() => {
      document.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await answered();
    expect(sent).toHaveLength(1);
    expect(button(copy.take(1)).getAttribute("aria-busy")).toBe("true");
    expect(button(close).getAttribute("aria-busy")).toBeNull();
    expect(document.querySelector<HTMLTextAreaElement>("form textarea")?.value).toBe("Seen to by phone.");
  });

  it("the names to assign to, open as they are taken, wait too", async () => {
    // A task of its own: the same write again would only join the one before, which is never answered.
    await show("ops", barOf({ ...task, id: "98000000-0000-4000-8000-000000000002" }), nothing);
    await press(button(copy.assignTo));
    await press(button(copy.take(1)), "keyboard");
    waitsBeside(button(staffName("anil@maneman.in")));
    await press(button(staffName("anil@maneman.in")));
    expect(sent).toHaveLength(1);
    expect(button(copy.take(1)).getAttribute("aria-busy")).toBe("true");
    expect(button(staffName("anil@maneman.in"))).toBeDefined();
  });
});

describe("deciding free visits", () => {
  const copy = care.remedy;
  const REMEDIES = {
    remedies: [
      {
        id: "a4000000-0000-4000-8000-000000000001",
        person: { id: "b4000000-0000-4000-8000-000000000001", name: "Arjun Nair", mobile: "+919810000011" },
        visits: 2,
        reason: "fit_problem",
        note: null,
        given_by: "care@example.com",
        given_at: "2026-09-20T08:00:00.000Z",
        state: "awaiting",
      },
    ],
    more: false,
  };

  it.each([
    [copy.approve, true],
    [copy.decline, false],
  ])("%s is sent once, from its question", async (pressed, approve) => {
    await show("ops", createElement(RemediesPanel), (path) => (path === "/api/remedies" ? REMEDIES : undefined));
    await press(button(pressed));
    await sendsOnceAsked(decidesVisits(approve, 2));
  });
});

describe("signing a phone out", () => {
  const copy = profile.sessions;
  const device = (at: number) => ({
    id: `d4000000-0000-4000-8000-00000000000${String(at)}`,
    device: `Phone ${String(at)}`,
    signed_in_at: "2026-09-10T08:00:00.000Z",
    last_used_at: "2026-09-20T08:00:00.000Z",
    this_device: at === 1,
  });

  it("is sent once, and the way to sign out the rest waits", async () => {
    const sessions = { sessions: [device(1), device(2), device(3)] };
    await show("client", createElement(SessionsCard), (path) => (path === "/api/sessions" ? sessions : undefined));
    const row = page.querySelector<HTMLButtonElement>(`[aria-label="${copy.signOutOf("Phone 2")}"]`);
    if (row === null) throw new Error("no way to sign the phone out");
    await sendsOnce(row);
    expect(button(copy.signOutOthers).disabled).toBe(true);
  });
});

describe("a code at login", () => {
  const copy = login.code;
  const nothing = () => undefined;

  /** The screen, busy from its first press on, as while the API is asked. */
  function Asking() {
    const [busy, setBusy] = useState(false);
    const send = (what: string) => () => {
      sent.push(what);
      setBusy(true);
    };
    return createElement(CodeScreen, {
      mobile: "9810000011",
      challenge: {
        challenge_id: "c4000000-0000-4000-8000-000000000001",
        channel: "whatsapp",
        expires_in_s: 600,
        resend_in_s: 0,
        sms_in_s: 0,
      },
      sentAt: 0,
      busy,
      problem: null,
      turnstileBox: nothing,
      onVerify: send("verify"),
      onResend: send("resend"),
      onSms: send("sms"),
      onFresh: send("fresh"),
      onBack: nothing,
      onHelp: nothing,
    });
  }

  /** Six digits in the code's box, by hand or pasted. */
  const type = () => {
    const box = page.querySelector("input");
    if (box === null) throw new Error("no box for the code");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "123456");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  it("pasted while another is sent leaves Continue waiting", async () => {
    await show("client", createElement(Asking), nothing);
    await sendsOnce(button(copy.resend));
    type();
    waitsBeside(button(copy.submit));
    expect(sent).toEqual(["resend"]);
  });

  it("sent again turns only its own button busy, never Continue", async () => {
    await show("client", createElement(Asking), nothing);
    await sendsOnce(button(copy.resend));
    waitsBeside(button(copy.sms));
    expect(button(copy.submit).getAttribute("aria-busy")).toBeNull();
  });

  it("typed turns only Continue busy", async () => {
    await show("client", createElement(Asking), nothing);
    type();
    expect(sent).toEqual(["verify"]);
    expect(button(copy.submit).getAttribute("aria-busy")).toBe("true");
    waitsBeside(button(copy.resend));
    waitsBeside(button(copy.sms));
  });
});
