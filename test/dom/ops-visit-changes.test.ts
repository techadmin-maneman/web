// The console's panels for cancelling a client's visit and closing one by hand (apps/ops/src/clients). A cancel shows
// what it gives back before anything changes, free to the client unless ops tick the client's late terms, and goes
// only with a reason; a close by hand sends its times on the visit's own day in India, and, at a consultation and fit in
// one visit whose phone never said, what the client chose.

import { act, createElement } from "react";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { CLOSE, WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CancelVisit } from "../../apps/ops/src/clients/CancelVisit.tsx";
import { CloseVisit } from "../../apps/ops/src/clients/CloseVisit.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered, twoFrames } from "./render-hook.ts";
import { timesOffered } from "./pickers.ts";
import { contractChecked } from "./contract-fetch.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const VISIT = "22222222-2222-4222-8222-222222222222";

/** A service visit paid Rs. 2,000 by UPI, inside the 24 hours: free to the client gives it all back. */
const LATE_TERMS = {
  visit_id: VISIT,
  type: "service",
  notice: "late",
  notice_hours: 24,
  paid: 200000,
  destination: "upi",
  free: { refund: 200000, kept: 0, credit: null },
  client_terms: { refund: 0, kept: 200000, credit: null },
  cancelled: false,
};

interface Sent {
  readonly path: string;
  readonly body: Record<string, unknown>;
}

drawMessages();
openDialogsAsJsdomCan();

let page: HTMLElement;
let root: Root;
let sent: Sent[];
let answers: ((sent: Sent) => Response)[];
let closedWith: boolean[];
/** What a close asks, as its read answers: nothing, for any visit but a one visit still undecided. */
let asks: () => Response;

const asking = (fit: object | null) => () => Response.json({ visit_id: VISIT, fit });
const HAIR_PATCHES = [
  { tier: "essential", name: "Mane Man Essential" },
  { tier: "luxe", name: "Mane Man Luxe" },
];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  sent = [];
  answers = [];
  closedWith = [];
  asks = asking(null);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init: { method: string; body?: string }) => {
      const call = {
        path: new URL(url, "https://ops.maneman.test").pathname,
        body: JSON.parse(init.body ?? "{}") as Sent["body"],
      };
      // What a close asks is read as its panel opens, and is no change.
      if (init.method === "GET") return Promise.resolve(asks());
      sent.push(call);
      const reply = answers.shift();
      if (reply === undefined) throw new Error(`Nothing answers ${call.path}`);
      return Promise.resolve(reply(call));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const refusal = (status: number, code: string, fields: string[] = []) =>
  Response.json({ error: { code, request_id: "request-1", fields } }, { status });

async function settle() {
  await answered();
}

/** A panel in the console, whose questions stand in the drawer already open. */
async function show(panel: React.ReactElement) {
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, panel));
  });
  await settle();
}

/** The whole page: what opens stands in its body, over the screen. */
const text = () => document.body.textContent;

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (each) =>
      (each.textContent.trim() === name || each.getAttribute("aria-label") === name) &&
      each.closest("[hidden]") === null,
  );
  if (found === undefined) throw new Error(`No button "${name}" in: ${text()}`);
  return found;
}

/** The control a label names, as a screen reader finds it. */
function field(label: string): HTMLElement {
  const found = [...document.querySelectorAll("label")].find((each) => each.textContent.trim() === label);
  const control = found?.control ?? null;
  if (control === null) throw new Error(`No field "${label}" in: ${text()}`);
  return control;
}

/** As a keystroke does: React hears a change only through the control's own value setter. */
function fill(label: string, value: string) {
  const control = field(label);
  const prototype = control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Reflect.set(prototype, "value", value, control);
    control.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // The box is left for the next, which writes a time out in full.
  act(() => {
    control.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

function tick(label: string) {
  act(() => {
    field(label).click();
  });
}

async function press(name: string) {
  act(() => {
    button(name).click();
  });
  await settle();
}

const cancel = clients.visits.cancel;
const close = clients.visits.handClose;

/** The form's button, which asks, then the question's own, which does it. */
async function cancelVisit() {
  await press(cancel.confirm);
  await press(cancel.yes);
}
async function closeVisit() {
  await press(close.confirm);
  expect(text()).toContain(close.ask);
  await press(close.confirm);
}

/** Escape, as the browser tells a dialog of it. */
function escape() {
  act(() => {
    document.querySelector("dialog")?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
}

const cancelPanel = () =>
  createElement(CancelVisit, {
    visitId: VISIT,
    name: "Rohit Malhotra",
    onClose: (cancelled: boolean) => closedWith.push(cancelled),
  });

describe("cancelling a client’s visit from the console", () => {
  it("shows what goes back free to the client before anything changes", async () => {
    answers.push(() => Response.json(LATE_TERMS));
    await show(cancelPanel());

    expect(sent).toEqual([{ path: `/api/visits/${VISIT}/cancel`, body: { confirm: false } }]);
    expect(plain(text())).toContain("Paid Rs. 2,000 by UPI.");
    expect(plain(text())).toContain("Free cancellation: Rs. 2,000 goes back to their UPI.");
  });

  it("asks for a reason, then cancels free to the client and says what went back", async () => {
    answers.push(() => Response.json(LATE_TERMS));
    await show(cancelPanel());
    await press(cancel.confirm);
    expect(sent).toHaveLength(1);
    expect(text()).toContain(WAITING_FOR.reason);

    fill("Reason", "Client phoned: their father is unwell");
    answers.push(() => Response.json({ ...LATE_TERMS, cancelled: true }));
    await press(cancel.confirm);
    expect(text()).toContain(cancel.ask);
    await press(DISMISS.keep);
    expect(sent).toHaveLength(1);
    await cancelVisit();

    expect(sent[1]).toEqual({
      path: `/api/visits/${VISIT}/cancel`,
      body: { confirm: true, notice: "late", reason: "Client phoned: their father is unwell" },
    });
    expect(plain(text())).toContain("Cancelled. Rs. 2,000 goes back to their UPI.");
    expect(closedWith).toEqual([true]);
  });

  it("cannot be left by the cross or Escape while the cancel is on its way", async () => {
    answers.push(() => Response.json(LATE_TERMS));
    await show(cancelPanel());
    fill("Reason", "Client phoned: their father is unwell");
    answers.push(() => Response.json({ ...LATE_TERMS, cancelled: true }));
    await press(cancel.confirm);
    const confirm = button(cancel.yes);
    act(() => {
      confirm.click();
    });

    expect(() => button(CLOSE)).toThrow("No button");
    escape();
    expect(closedWith).toEqual([]);

    await settle();
    expect(plain(text())).toContain("Cancelled.");
    expect(closedWith).toEqual([true]);
  });

  it("applies the client’s late terms only when ops tick them, and says what is kept", async () => {
    answers.push(() => Response.json(LATE_TERMS));
    await show(cancelPanel());

    tick("Apply late terms");
    expect(plain(text())).toContain("Late terms: Rs. 2,000 kept.");
    fill("Reason", "Cancelled an hour before; no reason given");
    answers.push(() => Response.json({ ...LATE_TERMS, cancelled: true }));
    await cancelVisit();

    expect(sent[1]?.body).toEqual({
      confirm: true,
      notice: "late",
      on_client_terms: true,
      reason: "Cancelled an hour before; no reason given",
    });
  });

  it("offers no late terms where the client’s own would give the same back", async () => {
    const inTime = { ...LATE_TERMS, notice: "free", client_terms: LATE_TERMS.free };
    answers.push(() => Response.json(inTime));
    await show(cancelPanel());

    expect(text()).not.toContain("late terms");
  });

  it("says a visit paid with a credit gets its credit back", async () => {
    const credit = { refund: 0, kept: 0 };
    const terms = {
      ...LATE_TERMS,
      paid: 0,
      destination: null,
      free: { ...credit, credit: "restored" },
      client_terms: { ...credit, credit: "lost" },
    };
    answers.push(() => Response.json(terms));
    await show(cancelPanel());

    expect(text()).toContain("Paid with a free service visit.");
    expect(text()).toContain("Free cancellation: free service visit returned.");
    tick("Apply late terms");
    expect(text()).toContain("Late terms: free service visit used.");
  });

  it("says why a visit cannot be cancelled, and changes nothing", async () => {
    answers.push(() => refusal(409, "not_changeable"));
    await show(cancelPanel());

    expect(text()).toContain("Started, passed or already cancelled.");
    expect(() => button(cancel.confirm)).toThrow();
  });

  it("reads the terms again when the notice changed while the panel was open", async () => {
    answers.push(() => Response.json({ ...LATE_TERMS, notice: "free", client_terms: LATE_TERMS.free }));
    await show(cancelPanel());
    fill("Reason", "Client phoned");
    answers.push(() => refusal(409, "terms_changed"));
    answers.push(() => Response.json(LATE_TERMS));
    await cancelVisit();
    await settle();

    expect(sent.map((each) => each.body.confirm)).toEqual([false, true, false]);
    expect(text()).toContain("The free-change period has ended.");
    expect(text()).toContain("Apply late terms");
    // The reason typed is kept, so confirming again asks for nothing twice.
    expect(document.querySelector("textarea")?.value).toBe("Client phoned");
    // The button pressed went as they were read, so the panel has the focus, and is read by its name.
    await twoFrames();
    expect(document.activeElement?.tagName).toBe("DIALOG");
  });
});

const closePanel = () =>
  createElement(CloseVisit, {
    visitId: VISIT,
    name: "Rohit Malhotra",
    date: "2026-09-21",
    onClose: (closed: boolean) => closedWith.push(closed),
  });

describe("closing a visit by hand from the console", () => {
  it("sends the times on the visit’s own day in India, the outcome and the reason", async () => {
    await show(closePanel());
    await press(close.confirm);
    expect(sent).toEqual([]);

    fill("Started", "09:20");
    fill("Finished", "10:50");
    fill("What happened", "Imran’s phone was stolen; the client confirmed the visit");
    answers.push(() => Response.json({ visit_id: VISIT, status: "completed", duration_minutes: 90 }));
    await closeVisit();

    expect(sent).toEqual([
      {
        path: `/api/visits/${VISIT}/close`,
        body: {
          outcome: "done",
          started_at: "2026-09-21T03:50:00.000Z",
          ended_at: "2026-09-21T05:20:00.000Z",
          reason: "Imran’s phone was stolen; the client confirmed the visit",
        },
      },
    ]);
    expect(text()).toContain("Closed as done.");
    expect(closedWith).toEqual([true]);
  });

  it("asks when the work began and ended in one picker each, Now offered", async () => {
    await show(closePanel());
    const times = [...document.querySelectorAll<HTMLInputElement>('input[role="combobox"]')];
    expect(times.map((box) => box.labels?.[0]?.textContent)).toEqual(["Started", "Finished"]);
    const [started] = times;
    if (started === undefined) throw new Error("no times");
    expect(await timesOffered(started)).toHaveLength(56);
    expect([...document.querySelectorAll("button")].some((each) => each.textContent.startsWith("Now "))).toBe(true);
  });

  it("closes a visit as partly done, whose follow-up waits on Tasks", async () => {
    await show(closePanel());
    tick("Partly done");
    fill("Started", "09:20");
    fill("Finished", "10:00");
    fill("What happened", "Phone lost mid-visit; the client had to leave");
    answers.push(() => Response.json({ visit_id: VISIT, status: "terminated", duration_minutes: 40 }));
    await closeVisit();

    expect(sent[0]?.body.outcome).toBe("partial");
    expect(text()).toContain("Closed as partly done. A follow-up is on Tasks.");
  });

  it("closes a no-show with why alone, asking neither the times nor a choice", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    tick(clients.visits.handClose.outcomes.no_show);
    expect(document.querySelectorAll('input[role="combobox"]')).toHaveLength(0);
    expect(text()).not.toContain("The client’s choice");
    fill("What happened", "Nobody answered the door");
    answers.push(() => Response.json({ visit_id: VISIT, status: "terminated", duration_minutes: null }));
    await closeVisit();
    expect(sent.map((each) => each.body)).toEqual([{ outcome: "no_show", reason: "Nobody answered the door" }]);
    expect(text()).toContain(clients.visits.handClose.done.no_show);
  });

  /** The times and why, as every close by hand needs. */
  const told = () => {
    fill("Started", "09:20");
    fill("Finished", "11:50");
    fill("What happened", "Phone lost after the fit");
  };
  const closedDone = () => Response.json({ visit_id: VISIT, status: "completed", duration_minutes: 150 });

  it("asks nothing of what was fitted at any other visit", async () => {
    await show(closePanel());
    expect(text()).not.toContain("The client’s choice");
  });

  it("closes a one visit as done only once the client's choice is said, and says what closing does", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    told();
    await press(close.confirm);
    expect(sent).toEqual([]);

    tick("Mane Man Luxe");
    expect(plain(text())).toContain("Closing asks them to pay for Mane Man Luxe.");
    tick("Book the first fit");
    expect(text()).toContain(clients.visits.handClose.choice.ends.later);
    // Another hair patch keeps when it is to be fitted.
    tick("Mane Man Essential");
    answers.push(closedDone);
    await closeVisit();
    expect(sent[0]?.body).toMatchObject({ outcome: "done", choice: { product: "essential", fit_later: true } });
  });

  it("sends a client who decided against it, and no choice for a visit partly done", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    told();
    tick("Mane Man Luxe");
    tick("Decided against it");
    expect(text()).not.toContain("Book the first fit");
    expect(text()).toContain(clients.visits.handClose.choice.ends.declined);
    answers.push(() => refusal(503, "unavailable"));
    await closeVisit();
    expect(sent[0]?.body.choice).toEqual({ declined: true });
    await press(DISMISS.cancel);

    tick("Partly done");
    expect(text()).not.toContain("The client’s choice");
    answers.push(() => Response.json({ visit_id: VISIT, status: "terminated", duration_minutes: 150 }));
    await closeVisit();
    expect(sent[1]?.body).not.toHaveProperty("choice");
  });

  it("marks what Close visit waits for, by box, and sends nothing: the choice, the times, why", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    expect(text()).not.toContain(clients.visits.handClose.waits.choice);
    await press(close.confirm);
    expect(text()).toContain(clients.visits.handClose.waits.choice);
    expect(text().split(clients.visits.handClose.waits.times)).toHaveLength(2);
    expect(text()).toContain(WAITING_FOR.reason);
    tick("Mane Man Luxe");
    expect(text()).not.toContain(clients.visits.handClose.waits.choice);
    fill("Started", "09:20");
    expect(field("Finished").getAttribute("aria-invalid")).toBe("true");
    expect(text()).toContain(clients.visits.handClose.waits.times);
    fill("Finished", "11:50");
    expect(text()).not.toContain(clients.visits.handClose.waits.times);
    fill("What happened", "Phone lost after the fit");
    expect(text()).not.toContain(WAITING_FOR.reason);
    expect(sent).toEqual([]);
  });

  it("asks the choice again where the visit has changed, the times and why kept", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    told();
    tick("Mane Man Luxe");
    // They pay for the other one while the panel is open.
    asks = asking({ hair_patches: [HAIR_PATCHES[0]], paid: true });
    answers.push(() => refusal(400, "invalid_request", ["choice"]));
    await closeVisit();

    expect(text()).toContain("This visit has changed. Choose again.");
    expect(text()).not.toContain("Mane Man Luxe");
    expect((field("Mane Man Essential") as HTMLInputElement).checked).toBe(false);
    expect((field("Started") as HTMLInputElement).value).toBe("9:20 am");
    expect((field("Finished") as HTMLInputElement).value).toBe("11:50 am");
    expect((field("What happened") as HTMLTextAreaElement).value).toBe("Phone lost after the fit");

    tick("Mane Man Essential");
    expect(text()).not.toContain("This visit has changed.");
    expect(plain(text())).toContain("Already paid for Mane Man Essential.");
    answers.push(closedDone);
    await closeVisit();
    expect(sent[1]?.body).toMatchObject({ choice: { product: "essential" } });
    expect(text()).toContain("Closed as done.");
  });

  it("asks nothing more once the technician's own record has come in, and closes on a second press", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    told();
    tick("Mane Man Luxe");
    asks = asking(null);
    answers.push(() => refusal(400, "invalid_request", ["choice"]));
    await closeVisit();

    expect(text()).toContain("The technician’s record has come in. Close it again.");
    expect(text()).not.toContain("The client’s choice");
    answers.push(closedDone);
    await closeVisit();
    expect(sent[1]?.body).not.toHaveProperty("choice");
    expect(text()).toContain("Closed as done.");
  });

  it("keeps what was filled in where the visit could not be read again", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    told();
    tick("Mane Man Luxe");
    asks = () => refusal(404, "not_found");
    answers.push(() => refusal(400, "invalid_request", ["choice"]));
    await closeVisit();
    expect(text()).toContain("This visit no longer exists.");
    expect((field("Mane Man Luxe") as HTMLInputElement).checked).toBe(true);
    expect((field("Started") as HTMLInputElement).value).toBe("9:20 am");
  });

  it("lets nothing be changed while it closes, nor the panel be left, and takes one press", async () => {
    asks = asking({ hair_patches: HAIR_PATCHES, paid: false });
    await show(closePanel());
    told();
    tick("Mane Man Luxe");
    answers.push(closedDone);
    await press(close.confirm);
    const yes = button(close.confirm);
    act(() => {
      yes.click();
    });
    for (const label of [
      "Done",
      "Partly done",
      "Mane Man Essential",
      "Fitted at this visit",
      "Started",
      "What happened",
    ]) {
      expect(field(label).closest("[inert]") === null, label).toBe(false);
    }
    expect(() => button(CLOSE)).toThrow("No button");
    escape();
    expect(closedWith).toEqual([]);
    act(() => {
      yes.click();
    });
    await settle();
    expect(sent).toHaveLength(1);
    expect(text()).toContain("Closed as done.");
    expect(closedWith).toEqual([true]);
  });

  it("offers the hair patch the client has paid for, and says their payment goes back if it was not fitted", async () => {
    asks = asking({ hair_patches: [HAIR_PATCHES[0]], paid: true });
    await show(closePanel());
    expect(text()).not.toContain("Mane Man Luxe");
    tick("Mane Man Essential");
    expect(plain(text())).toContain("Already paid for Mane Man Essential.");
    tick("Book the first fit");
    expect(text()).toContain(clients.visits.handClose.choice.ends.laterPaid);
    tick("Decided against it");
    expect(text()).toContain("Closing refunds their payment.");
  });

  it("says where the visit could not be checked, and checks it again", async () => {
    asks = () => refusal(503, "unavailable");
    await show(closePanel());
    expect(text()).toContain("Couldn’t check the visit.");
    expect(text()).not.toContain("What happened");
    asks = asking(null);
    await press("Try again");
    expect(text()).toContain("What happened");

    asks = () => refusal(404, "not_found");
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    await show(closePanel());
    expect(text()).toContain("This visit no longer exists.");
    expect(text()).not.toContain("Try again");
  });
});
