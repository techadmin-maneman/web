// Every console form whose boxes are held once an answer is lost (apps/ops/src/lib/ask.ts, `useUnsure`): it says so
// itself, whatever becomes of its question, and sends the same again under the same key. A form that holds its boxes and
// has no row here fails. And money written by hand or sent back, whose answer was cut off on its way.

import { globSync, readFileSync } from "node:fs";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Stock } from "../../apps/ops/src/api.ts";
import { RemedyForm } from "../../apps/ops/src/care/Remedies.tsx";
import { clientsApi } from "../../apps/ops/src/clients/clients-api.ts";
import { HandForm } from "../../apps/ops/src/clients/CustomOrderByHand.tsx";
import { Payments } from "../../apps/ops/src/clients/Payments.tsx";
import { clients } from "../../apps/ops/src/content.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { customOrders as copy } from "../../apps/ops/src/content/custom-orders.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { counts } from "../../apps/ops/src/content/counts.ts";
import { CountTaskPanel } from "../../apps/ops/src/counts/CountTask.tsx";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { ReceivingDrawer } from "../../apps/ops/src/stock/ReceivingDrawer.tsx";
import { StockForm } from "../../apps/ops/src/stock/StockForm.tsx";
import { STOCK } from "../../e2e/ops/fixtures/stock.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { contractChecked, notTheApi, spoiltOnItsWay } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({
  useAccess: () => ({ mayCall: () => true }),
  whoami: () => Promise.resolve({ ok: false, code: "offline" }),
}));
openDialogsAsJsdomCan();

const ID = "96000000-0000-4000-8000-000000000072";
const nothing = () => undefined;
/** Five sachets on their way, of which two arrive. */
const TRANSFER: Stock["in_transit"][number] = {
  id: ID,
  ...{ consumable_code: "shampoo_sachet", quantity: 5, from: "central", to: "central" },
  ...{ sent_at: "2026-09-20T06:00:00.000Z", sent_by: "asha.menon@example.test" },
};
/** A count of one item, not counted yet. */
const COUNT = {
  task: {
    ...{ id: "ct-1", place_id: "kit-1", place: "Imran Qureshi", item: null, count_class: "weekly" },
    ...{ due_on: "2026-09-21", state: "open" },
  },
  items: [
    {
      ...{ consumable_code: "tape", name: "Tape strips", unit: "strip", sku: "strip", sku_size: 1 },
      ...{ labelled: false, unknown_labels: [], state: "to_count" },
    },
  ],
} as const;
const NONE_SENT = { given_back: 0, sent: 0, failed: 0, asked: 0 };

let page: HTMLElement;
let root: Root;
let sent: { path: string; key: string | null; body: unknown }[];
/** What each write is answered, in order; null for an answer lost on its way back. */
let answers: (Response | null)[];

const buttons = () => [...document.querySelectorAll("button")].filter((at) => at.closest("[hidden]") === null);
const press = async (at: HTMLElement | null | undefined) => {
  if (at === null || at === undefined) throw new Error("nothing to press");
  await act(async () => {
    at.click();
    await answered();
  });
};
const named = (name: string) => buttons().find((at) => at.textContent === name);
const control = (label: string) =>
  [...document.querySelectorAll("label")].find((each) => each.textContent.startsWith(label))?.control;
const type = (label: string, words: string) => {
  const at = control(label);
  if (at === null || at === undefined) throw new Error(`no ${label}`);
  act(() => {
    Reflect.set(Object.getPrototypeOf(at) as object, "value", words, at);
    at.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const answersOf = () => [...document.querySelectorAll<HTMLButtonElement>(`[role="group"] button`)];
const question = () => document.querySelector("[data-question]");

const WAYS_OUT: Readonly<Record<string, () => Promise<void>>> = {
  No: () => press(answersOf()[0]),
  Escape: () =>
    act(async () => {
      question()
        ?.closest("dialog")
        ?.dispatchEvent(new Event("cancel", { cancelable: true }));
      await answered();
    }),
  "the cross": () => press(question()?.closest("dialog")?.querySelector<HTMLElement>("[data-panel-head] button")),
};

interface Form {
  readonly draws: ReactElement;
  /** Opened, where it is behind a button, and filled. */
  readonly fill: () => Promise<void>;
  readonly asks: string;
  readonly box: string;
  readonly says: string;
  /** The box its last refusal is of, where one of none may still be the first's doing. */
  readonly settledAt?: string;
}

const FORMS: Readonly<Record<string, Form>> = {
  "clients/Payments.tsx": {
    draws: createElement(Payments, {
      ...{ clientId: ID, payments: [], links: [], invoices: [], advance: null, onCredits: nothing },
      credits: null,
    }),
    fill: async () => {
      await press(named(clients.credits.adjust));
      type(clients.credits.change, "2");
      await press(control("Goodwill"));
    },
    asks: clients.credits.save,
    box: clients.credits.change,
    says: clients.credits.errors.unconfirmed,
  },
  "clients/CustomOrderByHand.tsx": {
    draws: createElement(Drawer, {
      title: copy.pay.open,
      onClose: nothing,
      children: createElement(HandForm, {
        ...{ title: copy.pay.open, act: "custom-order.record-payment", sum: "Rs. 45,000", way: "from", lines: [] },
        ...{ errors: { unconfirmed: UNCONFIRMED, amount: copy.pay.onlyPrice("Rs. 45,000") }, boxes: ["amount"] },
        ...{ onRefused: nothing, onDone: nothing, onCancel: nothing },
        press: (go) => (event) => {
          event.preventDefault();
          go();
        },
        send: () =>
          clientsApi.recordCustomOrderPayment(ID, {
            ...{ amount: 4_500_000, method: "upi", reference: "UTIB0004411", paid_on: "2026-09-21" },
          }),
        children: createElement("label", null, copy.pay.amount, createElement("input")),
      }),
    }),
    fill: () => {
      type(copy.pay.amount, "45000");
      return Promise.resolve();
    },
    asks: copy.pay.review,
    box: copy.pay.amount,
    says: UNCONFIRMED,
    settledAt: "amount",
  },
  "care/Remedies.tsx": {
    draws: createElement(RemedyForm, { personId: ID }),
    fill: async () => {
      await press(named(care.remedy.open));
      type(care.remedy.note, "The technician came an hour late");
    },
    asks: care.remedy.give,
    box: care.remedy.note,
    says: care.remedy.errors.unconfirmed,
  },
  "counts/CountTask.tsx": {
    draws: createElement(CountTaskPanel, {
      ...{ id: "ct-1", heading: "Imran Qureshi", panelId: "count", onChanged: nothing, onClose: nothing },
    }),
    fill: async () => {
      await act(answered);
      type(counts.inSkus(COUNT.items[0]), "2");
    },
    asks: counts.saveCount,
    box: counts.inSkus(COUNT.items[0]),
    says: counts.errors.unconfirmed,
  },
  "stock/ReceivingDrawer.tsx": {
    draws: createElement(ReceivingDrawer, { stock: STOCK as unknown as Stock, transfer: TRANSFER, onDone: nothing }),
    fill: () => {
      type(stockTransit.arrived, "2");
      return Promise.resolve();
    },
    asks: stockTransit.confirm,
    box: stockTransit.arrived,
    says: stockTransit.errors.unconfirmed,
  },
  "stock/StockForm.tsx": {
    draws: createElement(Drawer, {
      title: stock.record.title,
      onClose: nothing,
      children: createElement(StockForm, {
        ...{ stock: STOCK as unknown as Stock, kinds: ["delivery"], onRecorded: nothing },
      }),
    }),
    fill: () => {
      type(stock.record.quantity, "3");
      return Promise.resolve();
    },
    asks: stock.record.check,
    box: stock.record.quantity,
    says: stock.errors.unconfirmed,
  },
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  sent = [];
  answers = [];
  const fake = (url: string, init: RequestInit) => {
    const { pathname } = new URL(url, "https://ops.maneman.test");
    if (pathname === "/api/count-tasks/ct-1") return Response.json(COUNT);
    if ((init.method ?? "GET") === "GET") return notTheApi();
    const key = new Headers(init.headers).get("Idempotency-Key");
    sent.push({ path: pathname, key, body: JSON.parse(init.body as string) });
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
  vi.unstubAllGlobals();
});

/**
 * Those that hold none: a row's button has no box, a sending of items or of a tool goes under its own ID, however often,
 * and a tool is lost or retired once.
 */
const NO_BOXES = ["kit-templates/SendItems.tsx", "stock/ToSend.tsx", "tools/ToolDrawer.tsx"];

it("has a row for every form that holds its boxes", () => {
  const holds = globSync("apps/ops/src/**/*.tsx").filter((file) => readFileSync(file, "utf8").includes("= useUnsure("));
  expect(holds.map((file) => file.replaceAll("\\", "/").replace("apps/ops/src/", "")).sort()).toEqual(
    [...Object.keys(FORMS), ...NO_BOXES].sort(),
  );
});

it.each(Object.entries(FORMS))("%s says why it is held, whatever becomes of its question", async (_file, form) => {
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, form.draws));
  });
  await form.fill();
  const drawer = control(form.box)?.closest("dialog");
  /** Said once, by the question that heard it while it stands, else by the form. */
  const saysSo = () => {
    const said = [...(drawer?.querySelectorAll('[role="alert"]') ?? [])].filter((at) => at.textContent === form.says);
    expect(said.length).toBeLessThanOrEqual(1);
    return said.length === 1;
  };
  const isHeld = () => control(form.box)?.matches(":disabled");
  expect([saysSo(), isHeld()]).toEqual([false, false]);

  await press(named(form.asks));
  answers = [null];
  await press(answersOf()[1]);
  expect([saysSo(), isHeld()], "lost").toEqual([true, true]);
  for (const [way, leave] of Object.entries(WAYS_OUT)) {
    if (question() === null) await press(named(form.asks));
    expect([question() === null, saysSo(), isHeld()], `asked again before ${way}`).toEqual([false, true, true]);
    await leave();
    expect([question() === null, saysSo(), isHeld()], way).toEqual([true, true, true]);
  }
  expect(sent).toHaveLength(1);

  // Refused before its key is read, then for what it holds: only the second says what became of the first.
  await press(named(form.asks));
  answers = [Response.json({ error: { code: "not_permitted", request_id: "r" } }, { status: 403 })];
  await press(answersOf()[1]);
  expect([saysSo(), isHeld()], "stopped").toEqual([true, true]);
  if (question() === null) await press(named(form.asks));
  const fields = form.settledAt === undefined ? {} : { fields: [form.settledAt] };
  answers = [Response.json({ error: { code: "invalid_request", request_id: "r", ...fields } }, { status: 400 })];
  await press(answersOf()[1]);
  expect([saysSo(), isHeld()], "refused").toEqual([false, false]);
  expect(sent[0]?.key).toEqual(expect.any(String));
  expect(sent).toEqual([sent[0], sent[0], sent[0]]);
});

it.each([
  ["free visits given", () => clientsApi.adjustCredits(ID, { visits: 2, reason: "goodwill" })],
  [
    "a payment recorded by hand",
    () =>
      clientsApi.recordCustomOrderPayment(ID, {
        ...{ amount: 2_000_000, method: "upi", reference: "UTIB0004411", paid_on: "2026-09-21" },
      }),
  ],
  ["a refund", () => clientsApi.refundPayment(ID, { reason: "Moved away", key: ID, seen: NONE_SENT })],
] as const)("sends %s again under its key once its answer is cut off", async (_what, send) => {
  answers = [spoiltOnItsWay(200, '{"visits":'), spoiltOnItsWay(503), spoiltOnItsWay(200, "{")];
  for (let time = 0; time < 3; time += 1) expect(await send()).toMatchObject({ ok: false, code: "unconfirmed" });
  expect(sent[0]?.key).toEqual(expect.any(String));
  expect(sent).toEqual([sent[0], sent[0], sent[0]]);
});
