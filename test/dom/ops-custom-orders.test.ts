// A client's custom orders, on their Pieces tab in the console (apps/ops/src/clients/CustomOrders.tsx,
// RaiseCustomOrder.tsx, CustomOrderByHand.tsx, CustomOrderHandRefund.tsx; docs/decisions/0174-custom-orders.md,
// docs/decisions/0427-free-and-hand-recorded-custom-orders.md): each with its spec, price and where it stands, one raised
// to the profile with its prices typed in their units, or free for a client whose first fit is paid, one unpaid sent its
// link again, paid by hand or cancelled, and one paid by hand refunded from the bank. Every name and reference is made
// up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { CustomOrders } from "../../apps/ops/src/clients/CustomOrders.tsx";
import { customOrders as copy } from "../../apps/ops/src/content/custom-orders.ts";
import { askLink, askRecorded, askRefund, FAILED, UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { DISMISS, LEAVING } from "../../packages/ui/words.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { shortDate } from "../../packages/web-kit/dates.ts";
import { inCurrency, rupees } from "../../packages/web-kit/money.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";

const ORDER = {
  id: "co-1",
  number: 7,
  product: "essential",
  base_width_in: 7.5,
  base_length_in: 9,
  colour: "1B",
  grey_percent: 30,
  density_percent: 120,
  note: null,
  supplier_id: "sup-1",
  supplier_price: 15000,
  currency: "USD",
  amount: 4500000,
  promised_on: "2026-10-20",
  status: "awaiting_payment",
  short_url: null,
  link_sent_at: null,
  paid_at: null,
  paid_by: null,
  po_number: null,
  po_id: null,
  piece_at: null,
  refund_reason: null,
  raised_at: "2026-09-21T05:12:00.000Z",
  may_cancel: true,
};

const BOOK = {
  orders: [ORDER],
  suppliers: [{ id: "sup-1", name: "Lumina Hair Co", currency: "USD" }],
  profile_ready: true,
  first_fit_paid_at: null,
};

/** Who is signed in: unknown, so every action is shown and the API refuses what it must. */
const UNKNOWN_CALLER = () => Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 });

drawMessages();

let page: HTMLDivElement;
let root: Root;
let posted: { path: string; body: unknown }[];
/** The book as the last write left it, which every read answers: the page reads again once a write settles. */
let book: object;

/** A button by its words, on the page or in a drawer it opened, which is drawn at the document's foot. */
const button = (text: string) =>
  [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === text);

const settle = () => answered();
/** The question open now by its title, or null. */
const asked = (title: string) =>
  [...document.body.querySelectorAll("dialog")].find((each) => each.querySelector("h2")?.textContent === title) ?? null;
/** Past the read useLoad makes again 250 ms after a write settles, so what is asserted is what that read drew. */
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)));

/** A box by its label, on the page or in a drawer. */
const boxOf = (label: string) => {
  const field = [...document.body.querySelectorAll("label")].find((each) => each.textContent.trim() === label);
  if (field === undefined) return null;
  return document.body.querySelector<HTMLInputElement | HTMLSelectElement>(`#${CSS.escape(field.htmlFor)}`);
};

function type(label: string, value: string) {
  const input = boxOf(label);
  act(() => {
    if (input === null) return;
    input.focus();
    const kind = input instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(kind.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  // Whoever presses a button next leaves the box first.
  act(() => input?.blur());
}

/** Answers every read with the book `shown()` gives, and each write in turn with `answers`, the last kept. */
/** `shown` answers each read: the panel, or a Response for a read that fails. */
function serve(shown: () => object, answers: ((path: string) => Response)[]) {
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (address.pathname === "/api/whoami") return Promise.resolve(UNKNOWN_CALLER());
      if (init?.method !== "POST") {
        const read = shown();
        return Promise.resolve(read instanceof Response ? read : Response.json(read));
      }
      posted.push({ path: address.pathname, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
      const answer = answers[Math.min(posted.length, answers.length) - 1];
      return Promise.resolve(answer === undefined ? Response.json(shown()) : answer(address.pathname));
    }),
  );
}

async function press(text: string) {
  await act(async () => {
    button(text)?.click();
    await answered();
  });
}

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-09-25T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  // Refunding opens a drawer beside the page, as a modal dialog.
  openDialogsAsJsdomCan();
  posted = [];
  book = BOOK;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (init?.method === "POST") {
        posted.push({ path: address.pathname, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
        const status = address.pathname.endsWith("/cancel") ? "cancelled" : "awaiting_payment";
        const sent = {
          ...ORDER,
          status,
          may_cancel: status === "awaiting_payment",
          short_url: "https://rzp.io/i/abc",
          link_sent_at: "2026-09-21T05:20:00.000Z",
        };
        book = { ...BOOK, orders: [sent] };
        return Promise.resolve(Response.json(book));
      }
      if (address.pathname === "/api/whoami") return Promise.resolve(UNKNOWN_CALLER());
      return Promise.resolve(Response.json(book));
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
});

async function show() {
  act(() => {
    root.render(createElement(CustomOrders, { clientId: CLIENT }));
  });
  await settle();
}

describe("the client’s custom orders", () => {
  it("lists each with its spec, price and where it stands", async () => {
    await show();
    expect(page.textContent).toContain(copy.number(7));
    expect(page.textContent.replaceAll("\u00a0", " ")).toContain("9 × 7.5 in · #1B · 30% grey · 120% density");
    expect(page.textContent).toContain("Rs. 45,000");
    expect(page.textContent).toContain(copy.statuses.awaiting_payment);
  });

  it("raises one to the profile, its prices typed in their units, and shows its link while unpaid", async () => {
    await show();
    act(() => {
      button(copy.raise.open)?.click();
    });
    await press(copy.raise.send);
    expect(posted).toEqual([]);
    expect(boxOf(copy.raise.supplierPrice("USD"))?.getAttribute("aria-invalid")).toBe("true");
    type(copy.raise.supplierPrice("USD"), "150");
    type(copy.raise.amount, "45000");
    await press(copy.raise.send);
    expect(posted).toEqual([
      {
        path: `/api/clients/${CLIENT}/custom-orders`,
        body: {
          supplier_id: "sup-1",
          supplier_price: 15000,
          amount: 4500000,
          promised_on: null,
          note: null,
        },
      },
    ]);
    expect(document.body.textContent).toContain(copy.raise.raised);
    await settled();
    expect(page.querySelector("a")?.getAttribute("href")).toBe("https://rzp.io/i/abc");
  });

  it("says only that one is raised where its payment link did not go", async () => {
    serve(() => ({ ...BOOK, orders: [] }), [() => Response.json(BOOK)]);
    await show();
    act(() => {
      button(copy.raise.open)?.click();
    });
    type(copy.raise.supplierPrice("USD"), "150");
    type(copy.raise.amount, "45000");
    await press(copy.raise.send);
    expect(document.body.textContent).toContain(copy.raise.raisedAlone);
    expect(document.body.textContent).not.toContain(copy.raise.raised);
  });

  it("says only that a free one is raised where its purchase order was not drafted", async () => {
    const paid = { ...BOOK, first_fit_paid_at: "2026-09-12T06:30:00.000Z" };
    const free = { ...ORDER, status: "paid", amount: 0, paid_by: "free", paid_at: ORDER.raised_at };
    serve(() => ({ ...paid, orders: [] }), [() => Response.json({ ...paid, orders: [free] })]);
    await show();
    act(() => {
      button(copy.raise.open)?.click();
    });
    type(copy.raise.supplierPrice("USD"), "150");
    await press(copy.raise.sendFree);
    expect(document.body.textContent).toContain(copy.raise.raisedAlone);
    expect(document.body.textContent).not.toContain(copy.raise.raisedFree);
  });

  it("sends an unpaid order’s link again, or cancels it", async () => {
    await show();
    await press(copy.sendAgain);
    expect(posted).toEqual([]);
    await press(askLink(null).yes);
    expect(document.body.textContent).toContain(copy.sent);
    // A cancel is asked once more, as the order's link stops working.
    await press(copy.cancelOrder);
    expect(posted.map((each) => each.path)).toEqual(["/api/custom-orders/co-1/send-link"]);
    await press(copy.cancelYes);
    expect(posted.map((each) => each.path)).toEqual([
      "/api/custom-orders/co-1/send-link",
      "/api/custom-orders/co-1/cancel",
    ]);
    await settled();
    expect(page.textContent).toContain(copy.statuses.cancelled);
    // The ask went with the order's buttons: the focus is on the panel's heading, not lost.
    expect(document.activeElement).toBe(page.querySelector("#custom-orders"));
  });

  it("says a link was not sent where Razorpay would not make it, though the API answered", async () => {
    serve(() => BOOK, [() => Response.json(BOOK)]);
    await show();
    await press(copy.sendAgain);
    expect(posted).toEqual([]);
    await press(askLink(null).yes);
    expect(document.body.textContent).not.toContain(copy.sent);
    expect(document.querySelector("dialog [role=alert]")?.textContent).toContain(copy.errors.unknown);
  });

  it("says in the cancel's ask that the order has moved on, and gives the focus back from it", async () => {
    serve(() => BOOK, [() => Response.json({ error: { code: "order_state", request_id: "r-1" } }, { status: 409 })]);
    await show();
    button(copy.cancelOrder)?.focus();
    await press(copy.cancelOrder);
    await press(copy.cancelYes);
    expect(posted.map((each) => each.path)).toEqual(["/api/custom-orders/co-1/cancel"]);
    expect(asked(copy.cancelAsk)?.querySelector('[role="alert"]')?.textContent).toBe(copy.errors.order_state);
    await press(DISMISS.keep);
    expect(asked(copy.cancelAsk)).toBeNull();
    expect(document.activeElement).toBe(button(copy.cancelOrder));
  });

  it("asks a cancel on Keep, and Keep gives the focus back to Cancel order", async () => {
    await show();
    act(() => {
      button(copy.cancelOrder)?.focus();
      button(copy.cancelOrder)?.click();
    });
    expect(asked(copy.cancelAsk)).not.toBeNull();
    expect(document.activeElement).toBe(button(DISMISS.keep));
    act(() => {
      button(DISMISS.keep)?.click();
    });
    expect(document.activeElement).toBe(button(copy.cancelOrder));
    expect(posted).toEqual([]);
  });

  it("says a profile is needed before offering an order to a client whose profile is not complete", async () => {
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", (url: string) => {
        const address = new URL(url, "https://ops.maneman.test");
        if (address.pathname === "/api/whoami") return Promise.resolve(UNKNOWN_CALLER());
        return Promise.resolve(Response.json({ ...BOOK, orders: [], profile_ready: false }));
      }),
    );
    await show();
    expect(page.textContent).toContain(copy.errors.profile);
    expect(button(copy.raise.open)).toBeUndefined();
  });

  it("refunds a paid order in full for the reason chosen, and says when that reason does not hold", async () => {
    const paid = {
      ...ORDER,
      status: "ordered",
      paid_at: "2026-09-21T06:00:00.000Z",
      paid_by: "razorpay",
      po_number: 3,
      po_id: "po-3",
      may_cancel: false,
    };
    let shown: object = paid;
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", (url: string, init?: RequestInit) => {
        const address = new URL(url, "https://ops.maneman.test");
        if (address.pathname === "/api/whoami") return Promise.resolve(UNKNOWN_CALLER());
        // A read after the refund answers as the refund left it: the page reads again once a write settles.
        if (init?.method !== "POST") return Promise.resolve(Response.json({ ...BOOK, orders: [shown] }));
        posted.push({ path: address.pathname, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
        if (posted.length === 1) {
          return Promise.resolve(
            Response.json({ error: { code: "refund_not_due", request_id: "r-1" } }, { status: 409 }),
          );
        }
        shown = { ...paid, status: "refunded", refund_reason: "late" };
        return Promise.resolve(Response.json({ ...BOOK, orders: [shown] }));
      }),
    );
    await show();
    // Being ordered, it names its purchase order, which opens on Purchasing.
    const order = [...page.querySelectorAll("a")].find((link) => link.textContent === copy.purchaseOrder(3));
    expect(order?.getAttribute("href")).toBe("/purchasing#order-po-3");
    // Refunding opens a drawer from the row: the reason, then the question; refused, it stays and says why.
    await press(copy.refundOpen);
    await press(copy.refund);
    expect(posted).toEqual([]);
    const { yes } = askRefund(rupees(paid.amount), null);
    await press(yes);
    expect(document.querySelector("dialog [role=alert]")?.textContent).toContain(copy.errors.refund_not_due);
    await press(yes);
    expect(posted).toEqual([
      { path: "/api/custom-orders/co-1/refund", body: { reason: "late" } },
      { path: "/api/custom-orders/co-1/refund", body: { reason: "late" } },
    ]);
    expect(document.body.textContent).toContain(copy.refunded);
    await settled();
    expect(page.textContent).toContain(copy.statuses.refunded);
  });

  it("raises one free for a client whose first fit is paid: no price asked, its purchase order drafted", async () => {
    const free = {
      ...ORDER,
      status: "paid",
      amount: 0,
      paid_by: "free",
      paid_at: ORDER.raised_at,
      po_number: 43,
      po_id: "po-43",
    };
    let shown: object = { ...BOOK, orders: [], first_fit_paid_at: "2026-09-12T06:30:00.000Z" };
    serve(
      () => shown,
      [
        () => {
          shown = { ...shown, orders: [free] };
          return Response.json(shown);
        },
      ],
    );
    await show();
    act(() => {
      button(copy.raise.open)?.click();
    });
    // In the price's place, the day their first fit was paid.
    expect(boxOf(copy.raise.amount)).toBeNull();
    expect(document.body.textContent).toContain(copy.raise.freeWith(shortDate("2026-09-12")));
    type(copy.raise.supplierPrice("USD"), "150");
    await press(copy.raise.sendFree);
    expect(posted).toEqual([
      {
        path: `/api/clients/${CLIENT}/custom-orders`,
        body: { supplier_id: "sup-1", supplier_price: 15000, amount: 0, promised_on: null, note: null },
      },
    ]);
    expect(document.body.textContent).toContain(copy.raise.raisedFree);
    await settled();
    expect(page.textContent).toContain(copy.paidThus.free);
    expect(page.textContent).toContain(copy.free);
    // A free order has nothing to refund.
    expect(button(copy.refundOpen)).toBeUndefined();
  });

  it("says the order was raised free when the answer says so, though the panel was read before their fit was paid", async () => {
    let shown: object = { ...BOOK, orders: [] };
    serve(
      () => shown,
      [
        () => {
          const free = {
            ...ORDER,
            status: "paid",
            amount: 0,
            paid_by: "free",
            paid_at: ORDER.raised_at,
            po_number: 43,
          };
          shown = { ...shown, orders: [free], first_fit_paid_at: "2026-09-12T06:30:00.000Z" };
          return Response.json(shown);
        },
      ],
    );
    await show();
    act(() => {
      button(copy.raise.open)?.click();
    });
    type(copy.raise.supplierPrice("USD"), "150");
    type(copy.raise.amount, "45000");
    await press(copy.raise.send);
    expect(document.body.textContent).toContain(copy.raise.raisedFree);
  });

  it("cancels a free order while its purchase order is a draft, asked in a drawer, and not once it is sent", async () => {
    const free = {
      ...ORDER,
      status: "paid",
      amount: 0,
      paid_by: "free",
      paid_at: ORDER.raised_at,
      po_number: 43,
      po_id: "po-43",
    };
    let shown: object = { ...BOOK, orders: [free] };
    serve(
      () => shown,
      [
        () => {
          shown = { ...shown, orders: [{ ...free, status: "cancelled", paid_by: null, may_cancel: false }] };
          return Response.json(shown);
        },
      ],
    );
    await show();
    await press(copy.cancelOrder);
    expect(asked(copy.cancelFreeAsk)).not.toBeNull();
    await press(copy.cancelYes);
    expect(posted.map((each) => each.path)).toEqual(["/api/custom-orders/co-1/cancel"]);
    await settled();
    expect(page.textContent).toContain(copy.statuses.cancelled);
    expect(asked(copy.cancelFreeAsk)).toBeNull();

    shown = { ...BOOK, orders: [{ ...free, status: "ordered", may_cancel: false }] };
    await show();
    expect(button(copy.cancelOrder)).toBeUndefined();
  });

  it("offers no cancel for a free order whose draft purchase order was cancelled on Purchasing", async () => {
    // It still reads as paid, but the order may no longer be cancelled: the API says so.
    serve(
      () => ({ ...BOOK, orders: [{ ...ORDER, status: "paid", amount: 0, paid_by: "free", may_cancel: false }] }),
      [],
    );
    await show();
    expect(page.textContent).toContain(copy.paidThus.free);
    expect(button(copy.cancelOrder)).toBeUndefined();
  });

  it("says so when their first fit stopped counting as paid while the drawer was open, and asks the price again", async () => {
    let shown: object = { ...BOOK, orders: [], first_fit_paid_at: "2026-09-12T06:30:00.000Z" };
    serve(
      () => shown,
      [
        () => {
          shown = { ...shown, first_fit_paid_at: null };
          return Response.json(
            { error: { code: "invalid_request", fields: ["amount"], request_id: "r-1" } },
            { status: 400 },
          );
        },
      ],
    );
    await show();
    act(() => {
      button(copy.raise.open)?.click();
    });
    type(copy.raise.supplierPrice("USD"), "150");
    await press(copy.raise.sendFree);
    await settled();
    expect(document.body.textContent).toContain(copy.errors.fit_unpaid);
    expect(boxOf(copy.raise.amount)).not.toBeNull();
    expect(document.activeElement).toBe(boxOf(copy.raise.amount));
    const before = posted.length;
    await press(copy.raise.send);
    expect(posted).toHaveLength(before);
  });

  it("says the read's own refusal when the panel cannot be read again after a free raise is refused", async () => {
    let shown: object = { ...BOOK, orders: [], first_fit_paid_at: "2026-09-12T06:30:00.000Z" };
    serve(
      () => shown,
      [
        () => {
          shown = Response.json({ error: { code: "not_found", request_id: "r-2" } }, { status: 404 });
          return Response.json(
            { error: { code: "invalid_request", fields: ["amount"], request_id: "r-1" } },
            { status: 400 },
          );
        },
      ],
    );
    await show();
    act(() => {
      button(copy.raise.open)?.click();
    });
    type(copy.raise.supplierPrice("USD"), "150");
    await press(copy.raise.sendFree);
    await settled();
    expect(document.body.textContent).toContain(copy.errors.not_found);
    expect(document.body.textContent).not.toContain(copy.errors.fit_unpaid);
  });

  it("records a payment made outside Razorpay once reviewed, and says a reference used already on its box", async () => {
    const paid = {
      ...ORDER,
      status: "paid",
      paid_by: "upi",
      paid_at: "2026-09-22T06:30:00.000Z",
      po_number: 42,
      po_id: "po-42",
    };
    let shown: object = BOOK;
    serve(
      () => shown,
      [
        () => Response.json({ error: { code: "reference_used", request_id: "r-1" } }, { status: 409 }),
        () => {
          shown = { ...BOOK, orders: [paid] };
          return Response.json(shown);
        },
      ],
    );
    await show();
    await press(copy.pay.open);
    // The order's price to start with; nothing reviewed until how it came, its reference and its day are given.
    expect(boxOf(copy.pay.amount)?.value).toBe("45000");
    await press(copy.pay.review);
    expect(button(askRecorded("Rs. 45,000", "from", "").yes)).toBeUndefined();
    expect(boxOf(copy.pay.how)?.getAttribute("aria-invalid")).toBe("true");
    type(copy.pay.how, "upi");
    type(copy.pay.reference, "upi435218907761");
    type(copy.pay.paidOn, "2026-09-22");
    await press(copy.pay.review);
    const day = shortDate("2026-09-22");
    expect(document.body.textContent).toContain(copy.pay.paid("Rs. 45,000", "paid by UPI", day, "UPI435218907761"));
    expect(document.body.textContent).toContain(copy.pay.poDrafted("Lumina Hair Co", inCurrency(15000, "USD")));
    await press(askRecorded("Rs. 45,000", "from", "").yes);
    expect(document.body.textContent).toContain(copy.errors.reference_used);
    await press(copy.pay.review);
    await press(askRecorded("Rs. 45,000", "from", "").yes);
    const sent = { amount: 4500000, method: "upi", reference: "UPI435218907761", paid_on: "2026-09-22" };
    expect(posted).toEqual([
      { path: "/api/custom-orders/co-1/payment", body: sent },
      { path: "/api/custom-orders/co-1/payment", body: sent },
    ]);
    expect(document.body.textContent).toContain(copy.pay.recorded);
    await settled();
    expect(page.textContent).toContain(copy.paidThus.upi);
  });

  it("records the refund of an order paid by hand once reviewed, never through Razorpay", async () => {
    const paid = {
      ...ORDER,
      status: "paid",
      paid_by: "bank_transfer",
      paid_at: "2026-09-22T06:30:00.000Z",
      po_number: 42,
      po_id: "po-42",
    };
    let shown: object = { ...BOOK, orders: [paid] };
    serve(
      () => shown,
      [
        () => Response.json({ error: { code: "refund_not_due", request_id: "r-1" } }, { status: 409 }),
        () => {
          shown = { ...BOOK, orders: [{ ...paid, status: "refunded", refund_reason: "not_ordered" }] };
          return Response.json(shown);
        },
      ],
    );
    await show();
    expect(page.textContent).toContain(copy.paidThus.bank_transfer);
    await press(copy.refundOpen);
    expect(document.body.textContent).toContain(copy.handRefund.note("Paid by bank transfer", "Rs. 45,000"));
    expect(button(copy.refund)).toBeUndefined();
    type(copy.handRefund.reference, "hdfcn27092291553");
    type(copy.handRefund.paidBackOn, "2026-09-24");
    await press(copy.pay.review);
    const text = () => document.body.textContent;
    expect(text()).toContain(copy.handRefund.paidBack("Rs. 45,000", shortDate("2026-09-24"), "HDFCN27092291553"));
    expect(text()).toContain(copy.handRefund.poCancelled(copy.purchaseOrder(42), "Lumina Hair Co"));
    await press(askRecorded("Rs. 45,000", "from", "").yes);
    expect(text()).toContain(copy.errors.refund_not_due);
    await press(copy.pay.review);
    await press(askRecorded("Rs. 45,000", "from", "").yes);
    const sent = { reason: "not_ordered", reference: "HDFCN27092291553", refunded_on: "2026-09-24" };
    expect(posted).toEqual([
      { path: "/api/custom-orders/co-1/refund-by-hand", body: sent },
      { path: "/api/custom-orders/co-1/refund-by-hand", body: sent },
    ]);
    expect(text()).toContain(copy.handRefund.recorded);
    await settled();
    expect(page.textContent).toContain(copy.refundedByBank);
  });

  const refusal = (code: string, status: number) => () =>
    Response.json({ error: { code, request_id: "r-1" } }, { status });
  const RECORD = askRecorded("Rs. 45,000", "from", "").yes;
  const BY_HAND = { ...ORDER, status: "paid", paid_by: "upi", paid_at: "2026-09-22T06:30:00.000Z" };
  const KINDS = [
    {
      kind: "payment",
      order: ORDER,
      open: copy.pay.open,
      fill: () => {
        type(copy.pay.how, "upi");
        type(copy.pay.reference, "UPI435218907761");
        type(copy.pay.paidOn, "2026-09-22");
      },
      reference: copy.pay.reference,
      moved: "order_state",
    },
    {
      kind: "refund",
      order: BY_HAND,
      open: copy.refundOpen,
      fill: () => {
        type(copy.handRefund.reference, "HDFCN27092291553");
        type(copy.handRefund.paidBackOn, "2026-09-24");
      },
      reference: copy.handRefund.reference,
      moved: "refund_not_due",
    },
  ] as const;
  const text = () => document.body.textContent;

  it.each(KINDS)(
    "never says a $kind by hand failed once it may be recorded, holds its boxes, and says no more of the next refusal",
    async ({ order, open, fill, reference, moved }) => {
      serve(() => ({ ...BOOK, orders: [order] }), [refusal("internal_error", 500), refusal(moved, 409)]);
      await show();
      await press(open);
      fill();
      await press(copy.pay.review);
      await press(RECORD);
      expect(text()).toContain(UNCONFIRMED);
      expect(text()).not.toContain(FAILED);
      expect(boxOf(reference)?.matches(":disabled")).toBe(true);
      await press(RECORD);
      expect(text()).toContain(UNCONFIRMED);
      expect(text()).not.toContain(copy.errors[moved]);
      // No to the question, and the form still says so.
      await press(DISMISS.cancel);
      expect(button(RECORD)).toBeUndefined();
      expect(text()).toContain(UNCONFIRMED);
      expect(posted[1]).toEqual(posted[0]);
    },
  );

  it.each(KINDS)(
    "never sends ops to Razorpay for a $kind by hand that was not taken",
    async ({ order, open, fill }) => {
      serve(() => ({ ...BOOK, orders: [order] }), [refusal("unavailable", 503)]);
      await show();
      await press(open);
      fill();
      await press(copy.pay.review);
      await press(RECORD);
      expect(text()).toContain(FAILED);
      expect(text()).not.toContain(copy.errors.unavailable);
    },
  );

  it.each(KINDS)("asks before what is typed of a $kind by hand is lost", async ({ order, open, fill, reference }) => {
    serve(() => ({ ...BOOK, orders: [order] }), []);
    await show();
    await press(open);
    await press(DISMISS.cancel);
    expect(boxOf(reference)).toBeNull();
    await press(open);
    fill();
    await press(DISMISS.cancel);
    expect(text()).toContain(LEAVING.asks.changing);
    expect(boxOf(reference)).not.toBeNull();
    await press(LEAVING.yes);
    expect(boxOf(reference)).toBeNull();
    expect(posted).toEqual([]);
  });
});
