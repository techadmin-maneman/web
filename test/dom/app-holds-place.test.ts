// The parts of the client's Home that Home says are coming (apps/app/src/home/HoldsPlace.tsx): each holds its place
// while it is read, gives it to what comes, and closes up in 160 ms where nothing does. One not foretold draws nothing.

import { act, createElement, Fragment, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetKept } from "@maneman/ui/useLoad";
import { states } from "@maneman/ui/words";
import { home } from "../../apps/app/src/content.ts";
import { CustomOrderCard } from "../../apps/app/src/home/CustomOrderCard.tsx";
import { HeldBookingCard } from "../../apps/app/src/home/HeldBookingCard.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

let page: HTMLElement;
let root: Root;
let closing: { onfinish: (() => void) | null; cancel: () => void };
const animate = vi.fn();
const lessMotion = { matches: false };

beforeEach(() => {
  closing = { onfinish: null, cancel: vi.fn() };
  animate.mockReset().mockImplementation(() => closing);
  Reflect.set(HTMLElement.prototype, "animate", animate);
  lessMotion.matches = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => lessMotion);
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  forgetKept();
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
  vi.unstubAllGlobals();
});

function draw(part: ReactElement, reply: unknown): void {
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => Response.json(reply)),
  );
  act(() => {
    root.render(part);
  });
}
const held = (isHeld: boolean) => createElement(HeldBookingCard, { fitHeld: false, held: isHeld, offline: false });
const order = (toPay: boolean) => createElement(CustomOrderCard, { fitBooked: false, toPay, offline: false });
const PAID = { number: 1, amount: 2500000, promised_on: null, status: "paid", pay_url: null, refundable_after: null };

it.each([
  ["a held visit", held(true), { held: [] }],
  ["a custom order", order(true), { orders: [] }],
])("holds the place of %s, and closes it up in 160 ms where nothing came", async (_, part, none) => {
  draw(part, none);
  expect(page.textContent).toBe(states.loading);
  await answered();
  expect(animate).toHaveBeenCalledOnce();
  expect(animate.mock.calls[0]?.[1]).toMatchObject({ duration: 160 });
  expect(page.textContent).toBe(states.loading);
  act(() => closing.onfinish?.());
  expect(page.innerHTML).toBe("");
});

it("closes as far as what is beneath will move, though its going brings two lists together", async () => {
  // Beneath it ends at 300, and at 219 once the place, 32 high, no longer stands between.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
  const list = vi.spyOn(HTMLUListElement.prototype, "getBoundingClientRect");
  list.mockImplementation(() => new DOMRect(0, 0, 0, page.children.length === 1 ? 219 : 300));
  draw(createElement(Fragment, null, held(true), createElement("ul")), { held: [] });
  await answered();
  expect(animate.mock.calls[0]?.[0]).toMatchObject([{ height: "32px" }, { height: "0px", marginBottom: "-49px" }]);
  expect(page.lastElementChild?.tagName).toBe("UL");
  vi.restoreAllMocks();
});

it("gives the place to what came, with nothing closing", async () => {
  draw(order(true), { orders: [PAID] });
  expect(page.textContent).toBe(states.loading);
  await answered();
  expect(page.textContent).toBe(home.customOrder.paid);
});

it("goes at once where the phone asks for less motion", async () => {
  lessMotion.matches = true;
  draw(held(true), { held: [] });
  await answered();
  expect(page.innerHTML).toBe("");
  expect(animate).not.toHaveBeenCalled();
});

it.each([
  ["held visit", held(false), { held: [] }],
  ["custom order", order(false), { orders: [] }],
])("draws nothing for a %s Home says nothing of", async (_, part, none) => {
  draw(part, none);
  expect(page.innerHTML).toBe("");
  await answered();
  expect(page.innerHTML).toBe("");
});
