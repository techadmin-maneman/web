// A custom order's payment and refund recorded by hand (apps/ops/src/clients/CustomOrderByHand.tsx's HandForm, held by
// apps/ops/src/lib/ask.ts), in seeded runs: each write carried out or not, its answer kept, lost, or a failure after the
// money was written, a box refused, the service away, and a box typed in, Review, Yes or No pressed in between. Nothing is
// sent but by the question's own button, whole, and as the question says it; once it may be recorded, only the same goes
// again, its box is held, and it is said to be unconfirmed and nothing else; and ops are never sent to Razorpay. A
// failure names its seed.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { client } from "../../apps/ops/src/api.ts";
import { CustomOrders } from "../../apps/ops/src/clients/CustomOrders.tsx";
import { askRecorded, FAILED, UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { customOrders as copy } from "../../apps/ops/src/content/custom-orders.ts";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", async (original) => ({
  ...(await original<object>()),
  useAccess: () => ({ mayCall: () => true, reaches: () => true }),
}));
openDialogsAsJsdomCan();

const SEEDS = 80;
const STEPS = 12;
const ORDER = {
  ...{ id: "co-1", number: 7, product: "essential", base_width_in: 7.5, base_length_in: 9, colour: "1B" },
  ...{ grey_percent: 30, density_percent: 120, note: null, supplier_id: "sup-1", supplier_price: 15000 },
  ...{ currency: "USD", amount: 4500000, promised_on: "2026-10-20", status: "awaiting_payment", short_url: null },
  ...{ link_sent_at: null, paid_at: null, paid_by: null, po_number: null, po_id: null, piece_at: null },
  ...{ refund_reason: null, raised_at: "2026-09-21T05:12:00.000Z", may_cancel: true },
};
const PAID = { ...ORDER, status: "paid", paid_by: "upi", paid_at: "2026-09-22T06:30:00.000Z" };
const KINDS = [
  {
    ...{ order: ORDER, open: copy.pay.open, reference: copy.pay.reference, day: copy.pay.paidOn },
    ...{ path: "payment", dayField: "paid_on", moved: "order_state" as const },
  },
  {
    ...{ order: PAID, open: copy.refundOpen, reference: copy.handRefund.reference, day: copy.handRefund.paidBackOn },
    ...{ path: "refund-by-hand", dayField: "refunded_on", moved: "refund_not_due" as const },
  },
] as const;
const RECORD = askRecorded("Rs. 45,000", "from", "").yes;
const reached = {
  ...{ done: 0, "lost, recorded": 0, "lost, never came": 0, "failed once recorded": 0, "failed, not recorded": 0 },
  ...{
    away: 0,
    "a box refused": 0,
    "refused for the first's doing": 0,
    "typed behind the question": 0,
    "held, and said": 0,
  },
};

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.useFakeTimers({ now: new Date("2026-09-25T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  // One client serves every run: a key still kept is this run's own.
  client.letGo("/api/custom-orders/co-1");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const button = (words: string) =>
  [...document.querySelectorAll("button")].find((at) => at.textContent.trim() === words && !at.closest("[hidden]"));
const boxOf = (label: string) =>
  [...document.querySelectorAll("label")].find((each) => each.textContent.trim() === label)?.control as
    HTMLInputElement | HTMLSelectElement | undefined;
const press = async (at: HTMLElement | undefined) => {
  await act(async () => {
    at?.click();
    await answered();
  });
};
/** Typed as a person can: a box held takes nothing. */
const type = async (label: string, words: string) => {
  const at = boxOf(label);
  if (at === undefined || at.matches(":disabled")) return;
  await act(async () => {
    const kind = at instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
    at.focus();
    Reflect.set(kind.prototype, "value", words, at);
    at.dispatchEvent(new Event(at instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    at.blur();
    await answered();
  });
};

/** The API: whether the money is recorded, and every write that reached it. */
function world(next: () => number, { order, dayField, moved }: (typeof KINDS)[number]) {
  const sent: { readonly reference: string }[] = [];
  let isRecorded = false;
  /** Whether the last answer leaves it unknown, and whether it was a box's refusal. */
  const last: Record<"isUnknown" | "isOfABox" | "isDone", boolean> = {
    isUnknown: false,
    isOfABox: false,
    isDone: false,
  };
  const book = () => ({
    orders: [order],
    suppliers: [{ id: "sup-1", name: "Lumina Hair Co", currency: "USD" }],
    ...{ profile_ready: true, first_fit_paid_at: null },
  });
  const refusal = (status: number, code: string, fields?: string[]) =>
    Response.json({ error: { code, request_id: "r", ...(fields && { fields }) } }, { status });
  const write = (): Response | null => {
    Object.assign(last, { isUnknown: false, isOfABox: false, isDone: false });
    const roll = next();
    if (roll < 0.15) {
      reached.away += 1;
      return refusal(503, "unavailable");
    }
    if (isRecorded) {
      reached["refused for the first's doing"] += 1;
      return refusal(409, moved);
    }
    if (roll < 0.35) {
      reached["a box refused"] += 1;
      last.isOfABox = true;
      return roll < 0.25 ? refusal(409, "reference_used") : refusal(400, "invalid_request", [dayField]);
    }
    if (roll < 0.45) {
      reached["failed, not recorded"] += 1;
      last.isUnknown = true;
      return refusal(500, "internal_error");
    }
    if (roll < 0.55) {
      reached["lost, never came"] += 1;
      last.isUnknown = true;
      return null;
    }
    isRecorded = true;
    if (roll < 0.7) {
      reached["failed once recorded"] += 1;
      last.isUnknown = true;
      return refusal(500, "internal_error");
    }
    if (roll < 0.88) {
      reached["lost, recorded"] += 1;
      last.isUnknown = true;
      return null;
    }
    reached.done += 1;
    last.isDone = true;
    return Response.json(book());
  };
  const fake = (_url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") return Promise.resolve(Response.json(book()));
    sent.push(JSON.parse(init?.body as string) as { reference: string });
    const answer = write();
    return answer === null ? Promise.reject(new TypeError("lost")) : Promise.resolve(answer);
  };
  return { fake, sent, last };
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))("says only what is known, seed %i", async (seed) => {
  const next = numbers(seed);
  const kind = KINDS[seed % 2] ?? KINDS[0];
  const api = world(next, kind);
  vi.stubGlobal("fetch", contractChecked("ops", api.fake));
  const orders = createElement(CustomOrders, { clientId: "11111111-1111-4111-8111-111111111111" });
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, orders));
  });
  await act(() => answered());
  await press(button(kind.open));
  if (kind.path === "payment") await type(copy.pay.how, "upi");
  await type(kind.day, "2026-09-24");
  const did: string[] = [];
  /** The write that may be in. */
  let waits: { readonly reference: string } | null = null;

  for (let step = 0; step < STEPS && !api.last.isDone; step += 1) {
    const sends = api.sent.length;
    const yes = button(RECORD);
    const roll = next();
    if (yes === undefined || roll < 0.25) {
      if (roll < 0.25) {
        const words = next() < 0.3 ? "" : `UPI43521890776${String(Math.floor(next() * 10))}`;
        if (yes !== undefined) reached["typed behind the question"] += 1;
        await type(kind.reference, words);
        did.push(`typed "${words}"`);
      } else {
        await press(button(copy.pay.review));
        did.push("Review");
      }
      expect(api.sent, did.join("; ")).toHaveLength(sends);
    } else if (roll < 0.4) {
      await press(button(DISMISS.cancel));
      did.push("No");
      expect(button(RECORD), did.join("; ")).toBeUndefined();
      expect(api.sent, did.join("; ")).toHaveLength(sends);
    } else {
      const asked = document.body.textContent;
      await press(yes);
      did.push("Yes");
      expect(api.sent, did.join("; ")).toHaveLength(sends + 1);
      const write = api.sent.at(-1);
      if (write === undefined) continue;
      expect(write.reference, did.join("; ")).not.toBe("");
      expect(asked, did.join("; ")).toContain(write.reference);
      if (waits !== null) expect(write, did.join("; ")).toEqual(waits);
      if (api.last.isUnknown) waits = write;
      else if (api.last.isOfABox) waits = null;
    }
    const at = boxOf(kind.reference);
    // Recorded, the form has gone.
    if (at === undefined) continue;
    const text = document.body.textContent;
    expect(at.matches(":disabled"), did.join("; ")).toBe(waits !== null);
    expect(text.split(UNCONFIRMED).length - 1, did.join("; ")).toBe(waits === null ? 0 : 1);
    expect(text, did.join("; ")).not.toContain(copy.errors.unavailable);
    if (waits === null) continue;
    reached["held, and said"] += 1;
    expect(text, did.join("; ")).not.toContain(FAILED);
    expect(text, did.join("; ")).not.toContain(copy.errors[kind.moved]);
  }
});

it("reaches every answer the runs are for", () => {
  for (const [how, times] of Object.entries(reached)) expect(times, how).toBeGreaterThan(5);
});
