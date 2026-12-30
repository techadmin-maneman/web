// Money the console writes down or lets go of, each asked first: free visits put right (apps/ops/src/clients/Payments.tsx),
// whose boxes are held once an answer is lost (apps/ops/src/lib/ask.ts); a failed refund's task closed
// (apps/ops/src/tasks/CloseTask.tsx), where any other task closes at once; and a partner's payout
// (apps/ops/src/partner-commission/PayoutForm.tsx). Every name and amount is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ClosableGroup, PartnerStatement, Task } from "../../apps/ops/src/api.ts";
import { Payments } from "../../apps/ops/src/clients/Payments.tsx";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { askLink, askRecorded, askRefund } from "../../apps/ops/src/content/common.ts";
import { partnerCommission } from "../../apps/ops/src/content/partner-commission.ts";
import { PayoutForm } from "../../apps/ops/src/partner-commission/PayoutForm.tsx";
import { CloseTask } from "../../apps/ops/src/tasks/CloseTask.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { DISMISS, SAID } from "../../packages/ui/words.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
openDialogsAsJsdomCan();

const ID = "96000000-0000-4000-8000-000000000072";
const nothing = () => undefined;

let page: HTMLElement;
let root: Root;
let sent: { path: string; key: string | null; body: unknown }[];
/** What each write is answered, in order; null for an answer lost on its way back. */
let answers: (Response | null)[];

const show = async (what: ReactElement) => {
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, what));
  });
  await answered();
};
const seen = (name: string) =>
  [...document.querySelectorAll("button")].find((at) => at.textContent === name && at.closest("[hidden]") === null);
const press = async (name: string) => {
  const at = seen(name);
  if (at === undefined) throw new Error(`no ${name}`);
  await act(async () => {
    at.click();
    await answered();
  });
};
const control = (label: string) => {
  const at = [...document.querySelectorAll("label")].find((each) => each.textContent === label)?.control;
  if (at === null || at === undefined) throw new Error(`no ${label}`);
  return at as HTMLInputElement;
};
const type = (label: string, words: string) => {
  const at = control(label);
  act(() => {
    Reflect.set(Object.getPrototypeOf(at) as object, "value", words, at);
    at.dispatchEvent(new Event(at instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
};
const asked = () => document.querySelector("[data-question] h3")?.textContent ?? null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  hearSaid();
  sent = [];
  answers = [];
  const fake = (url: string, init: RequestInit) => {
    if ((init.method ?? "GET") === "GET") return notTheApi();
    const { pathname } = new URL(url, "https://ops.maneman.test");
    const key = new Headers(init.headers).get("Idempotency-Key");
    sent.push({ path: pathname, key, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
    const answer = answers.shift();
    return answer === null ? Promise.reject(new TypeError("Failed to fetch")) : answer;
  };
  vi.stubGlobal("fetch", contractChecked("ops", fake));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  forgetSaid();
  vi.unstubAllGlobals();
});

it("holds the boxes of free visits whose answer was lost, sends the same again, and lets go on a refusal", async () => {
  const copy = clients.credits;
  await show(
    createElement(Payments, {
      ...{ clientId: ID, payments: [], links: [], invoices: [], advance: null, onCredits: nothing },
      credits: null,
    }),
  );
  await press(copy.adjust);
  type(copy.change, "2");
  act(() => {
    control("Goodwill").click();
  });
  await press(copy.save);
  expect(asked()).toBe(`${copy.adjusts(2)}?`);
  expect(sent).toEqual([]);

  answers = [null, Response.json({ error: { code: "invalid_request", request_id: "r" } }, { status: 400 })];
  await press(copy.adjusts(2));
  expect(control(copy.change).disabled).toBe(true);
  await press(copy.adjusts(2));
  expect(sent).toHaveLength(2);
  expect(sent[0]?.key).toEqual(expect.any(String));
  expect(sent[1]).toEqual(sent[0]);
  expect(control(copy.change).disabled).toBe(false);
});

it("says free visits put right were saved where what they hold could not be read after", async () => {
  const copy = clients.credits;
  await show(
    createElement(Payments, {
      ...{ clientId: ID, payments: [], links: [], invoices: [], advance: null, onCredits: nothing },
      credits: null,
    }),
  );
  await press(copy.adjust);
  type(copy.change, "2");
  act(() => {
    control("Goodwill").click();
  });
  await press(copy.save);
  answers = [new Response(null, { status: 204 })];
  await press(copy.adjusts(2));
  expect(document.querySelector("dialog")).toBeNull();
  expect(saidNow()?.words).toBe(SAID.saved);
});

it("sends a lost advance link again under its key until the record shows it landed, then a new one", async () => {
  const offer = {
    ...{ state: "ready" as const, hair_system: "Natural hair patch", price: 4_500_000 },
    ...{ share_percent: 20, amount: 900_000, hours: 24 },
  };
  const tab = (advance: typeof offer | null) =>
    show(
      createElement(Payments, {
        ...{ clientId: ID, payments: [], links: [], invoices: [], credits: null, onCredits: nothing },
        advance,
      }),
    );
  const send = async () => {
    answers = [null];
    await press(clients.advance.open);
    await press(clients.advance.send);
    await press(askLink(rupees(offer.amount)).yes);
    await press(DISMISS.cancel);
    await press(DISMISS.cancel);
  };
  await tab(offer);
  await send();
  // Read again, and nothing landed yet.
  await tab({ ...offer });
  await send();
  await tab(null);
  await tab(offer);
  await send();
  const [lost, again, anew] = sent.map(({ key }) => key);
  expect(sent.map(({ path }) => path)).toEqual(Array(3).fill(`/api/clients/${ID}/advance-link`));
  expect([again === lost, anew === lost]).toEqual([true, false]);
});

it("names nobody in a refund's question where the name kept is blank", () => {
  const nobody = askRefund("Rs. 2,000", null);
  for (const blank of ["", "  "]) expect(askRefund("Rs. 2,000", blank)).toEqual(nobody);
  expect(askRefund("Rs. 2,000", "Manoj Iyer").title).not.toBe(nobody.title);
});

const closing = (as: ClosableGroup, facts: object) =>
  createElement(CloseTask, {
    ...{ as, subject: "Manoj Iyer", onClosed: nothing, onClose: nothing },
    task: { id: ID, person: null, facts: { group: as, ...facts } } as unknown as Task,
  });

it("asks before a failed refund's task is closed", async () => {
  const { refundLeft, confirm } = tasks.close;
  await show(closing("payment_to_refund", { why: "refund_failed", amount: 80_000 }));
  await press(confirm);
  expect(asked()).toBeNull();
  type(refundLeft.label, refundLeft.agreed);
  await press(confirm);
  expect(asked()).toBe(`${refundLeft.yes}?`);
  await press(DISMISS.cancel);
  expect(control(refundLeft.label).value).toBe(refundLeft.agreed);
  expect(sent).toEqual([]);

  await press(confirm);
  answers = [Response.json({ error: { code: "terms_changed", request_id: "r" } }, { status: 409 })];
  await press(refundLeft.yes);
  expect(sent.map(({ body }) => body)).toEqual([{ reason: refundLeft.agreed, left: 80_000 }]);
  expect(document.querySelector("[data-question] [role=alert]")?.textContent).toContain(
    refundLeft.errors.terms_changed,
  );
});

it("closes any other task at once", async () => {
  await show(closing("partial_visit", {}));
  type(tasks.close.label, "Agreed with the client");
  answers = [new Response(null, { status: 204 })];
  await press(tasks.close.confirm);
  expect(asked()).toBeNull();
  expect(sent).toHaveLength(1);
});

it("asks before a partner's payout is recorded, once every box is filled", async () => {
  const { form } = partnerCommission;
  const statement = { channel_id: ID, name: "Looks Salon", due: 450_000 } as unknown as PartnerStatement;
  await show(
    createElement(Drawer, {
      title: "Looks Salon",
      onClose: nothing,
      children: createElement(PayoutForm, {
        ...{ statement, month: "2026-08", monthName: "August 2026", today: "2026-09-21" },
        ...{ maxAmount: 10_000_000, onDone: nothing, onCancel: nothing },
      }),
    }),
  );
  await press(form.add);
  expect(asked()).toBeNull();
  expect(control(form.reference).getAttribute("aria-invalid")).toBe("true");
  type(form.reference, "UTIB0004411");
  await press(form.add);
  const question = askRecorded(rupees(450_000), "to", "Looks Salon");
  expect(asked()).toBe(question.title);
  expect(sent).toEqual([]);
  answers = [Response.json({ error: { code: "taken", request_id: "r" } }, { status: 409 })];
  await press(question.yes);
  expect(sent.map(({ body }) => body)).toEqual([
    { month: "2026-08", amount: 450_000, paid_on: "2026-09-21", reference: "UTIB0004411" },
  ]);
  expect(document.querySelector("[data-question] [role=alert]")?.textContent).toContain(partnerCommission.errors.taken);
});
