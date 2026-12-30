// A custom order on the client's Home (apps/app/src/home/CustomOrderCard.tsx;
// docs/decisions/0177-custom-orders-in-the-app.md): ready to order with a way to pay, paid, being made by the day
// promised, or arrived; and, where it cannot be read, Try again in its place while one waits on payment.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetKept } from "@maneman/ui/useLoad";
import { states } from "@maneman/ui/words";
import { CustomOrderCard } from "../../apps/app/src/home/CustomOrderCard.tsx";
import { errors, home } from "../../apps/app/src/content.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";

const copy = home.customOrder;

let page: HTMLDivElement;
let root: Root;

const order = (over: Record<string, unknown>) => ({
  number: 1,
  status: "awaiting_payment",
  promised_on: "2026-10-20",
  amount: 4500000,
  pay_url: null,
  refundable_after: null,
  ...over,
});

const NOT_READ = { error: { code: "unavailable", request_id: "r-1" } };

async function show(answer: Response, { fitBooked = false, toPay = false } = {}) {
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => Promise.resolve(answer)),
  );
  act(() => {
    root.render(createElement(CustomOrderCard, { fitBooked, toPay, offline: false }));
  });
  await answered();
}

beforeEach(() => {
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

describe("a custom order on Home", () => {
  it("says where each stands, with the way to pay while it waits for payment", async () => {
    await show(
      Response.json({
        orders: [
          order({ number: 1, pay_url: "https://rzp.io/i/abc" }),
          order({ number: 2, status: "paid" }),
          order({ number: 3, status: "ordered" }),
          order({ number: 4, status: "ordered", promised_on: null }),
          order({ number: 5, status: "arrived" }),
        ],
      }),
    );
    expect(page.textContent).toContain(copy.awaitingPayment);
    expect(page.querySelector("a")?.getAttribute("href")).toBe("https://rzp.io/i/abc");
    expect(page.querySelector("a")?.textContent).toBe(`${copy.pay("Rs. 45,000")}, ${copy.newTab}`);
    expect(page.textContent).toContain(copy.paid);
    expect(page.textContent).toContain("Your hair patch is being made, due by");
    expect(page.textContent).toContain(copy.ordered(null));
    expect(page.textContent).toContain(`${copy.arrived} ${copy.toBook}`);
  });

  it("does not say we’ll message to book the fitting once it is booked", async () => {
    await show(Response.json({ orders: [order({ status: "arrived" })] }), { fitBooked: true });
    expect(page.textContent).toBe(copy.arrived);
  });

  it("shows nothing where its orders cannot be read and none waits on payment", async () => {
    await show(Response.json(NOT_READ, { status: 503 }));
    expect(page.textContent).toBe("");
  });

  it("says one to pay for did not load, and Try again hands its focus to the link to pay", async () => {
    const answers = [Response.json(NOT_READ, { status: 503 })];
    const orders = [order({ number: 2, status: "paid" }), order({ pay_url: "https://rzp.io/i/abc" })];
    vi.stubGlobal(
      "fetch",
      contractChecked("client", () => Promise.resolve(answers.shift() ?? Response.json({ orders }))),
    );
    act(() => {
      root.render(createElement(CustomOrderCard, { fitBooked: false, toPay: true, offline: false }));
    });
    expect(page.textContent).toBe(states.loading);
    await answered();
    const again = page.querySelector("button");
    expect([page.querySelector("p")?.textContent, again?.textContent]).toEqual([copy.failed, errors.retry]);
    again?.focus();
    act(() => {
      again?.click();
    });
    await answered();
    expect(page.textContent).not.toContain(copy.failed);
    expect(document.activeElement).toBe(page.querySelector("a"));
  });
});
