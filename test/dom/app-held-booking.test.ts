// A visit ops booked that waits on the payment link they sent, on the client's Home (apps/app/src/home/
// HeldBookingCard.tsx): the visit, until when it is held, and the link to pay it, so it can be paid whether or not the
// text reached them; and, where it cannot be read, Try again in its place while a visit is held.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetKept } from "@maneman/ui/useLoad";
import { states } from "@maneman/ui/words";
import { HeldBookingCard } from "../../apps/app/src/home/HeldBookingCard.tsx";
import { errors, home } from "../../apps/app/src/content.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-20T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const copy = home.heldBooking;

const HELD = {
  type: "first_fit",
  date: "2026-11-22",
  starts_at: "2026-11-22T04:30:00.000Z",
  amount: 2150000,
  advance: null,
  pay_url: "https://rzp.io/i/held",
  open_until: "2026-11-22T01:30:00.000Z",
};

let page: HTMLDivElement;
let root: Root;

async function show(answer: Response, held = false) {
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => Promise.resolve(answer)),
  );
  act(() => {
    root.render(createElement(HeldBookingCard, { fitHeld: false, held, offline: false }));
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

describe("a booking held on its link, on Home", () => {
  it("names the visit, until when it is held, and the link to pay it", async () => {
    await show(Response.json({ held: [HELD] }));
    expect(page.textContent).toContain(copy.line("first fit", "Sun 22 Nov, 10:00 am", copy.thatDay("7:00 am")));
    expect(page.querySelector("a")?.getAttribute("href")).toBe("https://rzp.io/i/held");
    expect(page.textContent).toContain(copy.pay("Rs. 21,500"));
  });

  // Held for a visit booked days ahead, it ends on an earlier day, which is named.
  it("names the day a hold ends on, where it ends before its visit's day", async () => {
    await show(
      Response.json({
        held: [
          {
            type: "service",
            date: "2026-11-24",
            starts_at: "2026-11-24T06:30:00.000Z",
            amount: 200000,
            advance: null,
            pay_url: "https://rzp.io/i/ahead",
            open_until: "2026-11-21T13:30:00.000Z",
          },
        ],
      }),
    );
    expect(page.textContent).toContain(copy.line("service visit", "Tue 24 Nov, 12:00 pm", "Sat 21 Nov, 7:00 pm"));
  });

  it("offers Try again where the held first fit cannot be read, and shows it once it is", async () => {
    const answers = [
      Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }),
      Response.json({ held: [] }),
    ];
    vi.stubGlobal(
      "fetch",
      contractChecked("client", () => Promise.resolve(answers.shift() ?? Response.error())),
    );
    act(() => {
      root.render(createElement(HeldBookingCard, { fitHeld: true, held: true, offline: false }));
    });
    expect(page.textContent).toBe(states.loading);
    await answered();
    const again = page.querySelector("button");
    expect([page.querySelector("p")?.textContent, again?.textContent]).toEqual([copy.failed, errors.retry]);
    act(() => {
      again?.click();
    });
    expect([again?.textContent, again?.ariaBusy]).toEqual([errors.retry, "true"]);
    await answered();
    expect(page.textContent).toBe("");
  });

  /** Try again shown on Home beside another button, and the read it asks for giving a booking to pay. */
  async function failedBeside() {
    const answers = [Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 })];
    vi.stubGlobal(
      "fetch",
      contractChecked("client", () => Promise.resolve(answers.shift() ?? Response.json({ held: [HELD] }))),
    );
    const render = (fitHeld: boolean) => {
      act(() => {
        root.render([
          createElement(HeldBookingCard, { key: "held", fitHeld, held: fitHeld, offline: false }),
          createElement("button", { key: "other", id: "other" }),
        ]);
      });
    };
    render(true);
    await answered();
    const [again, other] = page.querySelectorAll("button");
    if (again === undefined || other === undefined) throw new Error("Try again is not beside the other button");
    const press = () => {
      act(() => {
        again.click();
      });
    };
    return { render, again, other, press };
  }

  // Safari gives a button tapped no focus.
  it("takes no focus once it has read where Try again never held it", async () => {
    const { press } = await failedBeside();
    press();
    await answered();
    expect(page.querySelector("a")).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    ["while Try again reads", true],
    ["once the fit is held no more and Try again has gone", false],
  ])("leaves the focus where the person has moved it %s", async (_when, fitHeld) => {
    const { render, again, other, press } = await failedBeside();
    again.focus();
    press();
    render(fitHeld);
    other.focus();
    await answered();
    expect(page.querySelector("a")).not.toBeNull();
    expect(document.activeElement).toBe(other);
  });

  it("says a held visit that is not a first fit did not load", async () => {
    await show(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }), true);
    expect(page.querySelector("p")?.textContent).toBe(copy.failedVisit);
    expect(page.querySelector("button")?.textContent).toBe(errors.retry);
  });

  it("shows nothing where its bookings cannot be read and no visit is held", async () => {
    await show(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    expect(page.textContent).toBe("");
  });
});
