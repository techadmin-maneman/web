// Paying for a hold from the booking sheet (apps/app/src/booking/usePay.ts), each way it can go, against a fake of the
// API held to the contract: paid at once, through Checkout, Checkout closed, Checkout failing, the hold run out, the
// credit it counted on gone, and the booking refused. Razorpay's Checkout is faked.

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { Paid } from "../../apps/app/src/booking/checkout.ts";
import type { BookingEvent, Step } from "../../apps/app/src/booking/flow.ts";
import { paysNothing } from "../../apps/app/src/booking/pay.ts";
import { usePay } from "../../apps/app/src/booking/usePay.ts";
import { booking } from "../../apps/app/src/content.ts";
import { holdOf, minutesFromNow } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";
import { isPaying } from "../../packages/web-kit/mid-act.ts";

const checkout = vi.hoisted((): { outcome: Paid; held: boolean[] } => ({ outcome: "paid", held: [] }));

vi.mock("../../apps/app/src/booking/checkout.ts", () => ({
  loadCheckout: () => Promise.resolve(),
  pay: () => {
    checkout.held.push(isPaying());
    return Promise.resolve(checkout.outcome);
  },
}));

/** What the app tells PostHog (apps/app/src/lib/usage.ts). */
const counted = vi.hoisted(() => vi.fn());
vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: counted }));

const ORDER = {
  key_id: "rzp_test_key",
  order_id: "order_test_1",
  amount: 200000,
  currency: "INR",
  name: "Mane Man",
  description: "Service visit",
  prefill: { name: "Rohit Malhotra", contact: "+919810000001" },
};

const error = (code: string, status: number) => Response.json({ error: { code, request_id: "r-1" } }, { status });

/** The API as each test has it: what starting the booking answers, and the hold as it stands now. */
let answers: { booked: () => Response; hold: () => Response };

/** How many times Home was read, for the phone to keep. */
let homes: number;
let events: BookingEvent[];
let problems: (string | null)[];

beforeEach(somebodyIn);

beforeEach(() => {
  checkout.outcome = "paid";
  checkout.held = [];
  counted.mockClear();
  [events, problems, homes] = [[], [], 0];
  answers = {
    booked: () => Response.json({ hold_id: holdOf().id, checkout: ORDER }, { status: 201 }),
    hold: () => Response.json(holdOf()),
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, "https://app.maneman.test");
      if (pathname === "/api/bookings" && init?.method === "POST") return answers.booked();
      if (pathname === "/api/me") {
        homes += 1;
        return error("unavailable", 503);
      }
      if (pathname.startsWith("/api/holds/") && (init?.method ?? "GET") === "GET") return answers.hold();
      return undefined;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The hook on the pay step, and a tap on Pay for `hold` as the sheet last had it. */
async function pay(hold: Hold): Promise<ReturnType<typeof usePay>> {
  // The step's own hold has time left, so its countdown stays out of each test.
  const step = { kind: "pay", hold: holdOf() } as Step;
  const rendered = renderHook(() =>
    usePay(step, {
      dialog: { current: null },
      dispatch: (event) => events.push(event),
      movingId: undefined,
      once: (work) => work(),
      setProblem: (problem) => problems.push(problem),
    }),
  );
  await act(async () => {
    await rendered.current().payFor(hold);
  });
  await answered();
  const paying = rendered.current();
  rendered.unmount();
  return paying;
}

describe("the page while the client pays", () => {
  it.each(["paid", "failed", "dismissed"] as const)(
    "is held from the press on Pay until Checkout says %s",
    async (how) => {
      checkout.outcome = how;
      let whileBooking = false;
      const booked = answers.booked;
      answers.booked = () => {
        whileBooking = isPaying();
        return booked();
      };
      await pay(holdOf());
      expect([whileBooking, ...checkout.held, isPaying()]).toEqual([true, true, false]);
    },
  );

  it("is let go where the booking is refused", async () => {
    answers.booked = () => error("hold_expired", 409);
    await pay(holdOf());
    expect(isPaying()).toBe(false);
  });
});

describe("a visit moved", () => {
  /** The hook as the sheet runs it, from the pay step on: a visit moved when `movingId` names one, else a new visit. */
  function sheet(movingId: string | undefined) {
    const hold = holdOf();
    const context = {
      dialog: { current: null },
      dispatch: (event: BookingEvent) => events.push(event),
      movingId,
      once: (work: () => Promise<void>) => work(),
      setProblem: (problem: string | null) => problems.push(problem),
    };
    const rendered = renderHook((step: Step) => usePay(step, context), { kind: "pay", hold });
    return {
      /** The sheet on to the next step, rendered afresh as each dispatch renders it. */
      to: (kind: "confirming" | "confirmed") => {
        rendered.rerender({ kind, hold });
      },
      unmount: rendered.unmount,
    };
  }

  it("is counted once the API has booked its new time, and only once", () => {
    const moving = sheet("visit-1");
    moving.to("confirming");
    expect(counted).not.toHaveBeenCalled();
    moving.to("confirmed");
    moving.to("confirmed");
    expect(counted.mock.calls).toEqual([[{ name: "visit_rescheduled" }]]);
    moving.unmount();
  });

  it("is kept in the phone’s Home once paid for and once booked, the sheet still open", async () => {
    const booking = sheet(undefined);
    await answered();
    expect(homes).toBe(0);
    booking.to("confirming");
    booking.to("confirming");
    await answered();
    expect(homes).toBe(1);
    booking.to("confirmed");
    await answered();
    expect(homes).toBe(2);
    booking.unmount();
  });

  it("is not counted for a new visit", () => {
    const booking = sheet(undefined);
    booking.to("confirming");
    booking.to("confirmed");
    expect(counted).not.toHaveBeenCalled();
    booking.unmount();
  });
});

describe("paying for a hold", () => {
  it("books a visit Checkout took the payment for", async () => {
    const hold = holdOf();
    const paying = await pay(hold);
    expect(events).toEqual([{ kind: "paid", hold }]);
    expect(paying.changed.current).toBe(true);
  });

  it("books at once a visit the API needs no payment for", async () => {
    answers.booked = () => Response.json({ hold_id: holdOf().id, checkout: null }, { status: 201 });
    await pay(holdOf());
    expect(events.map((event) => event.kind)).toEqual(["paid"]);
  });

  it("stays on the pay step, saying nothing, when Checkout is closed", async () => {
    checkout.outcome = "dismissed";
    await pay(holdOf());
    expect(events).toEqual([]);
    expect(problems).toEqual([null]);
  });

  it("goes to the payment-failed step when Checkout fails", async () => {
    checkout.outcome = "failed";
    await pay(holdOf());
    expect(events.map((event) => event.kind)).toEqual(["payFailed"]);
  });

  it("says the booking could not start when the API refuses it", async () => {
    answers.booked = () => error("ops_assisted", 409);
    await pay(holdOf());
    expect(events).toEqual([]);
    expect(problems).toEqual([null, booking.failedToStart]);
  });

  it("goes to the hold's lapse when the API says it ran out before the booking started", async () => {
    answers.booked = () => error("hold_expired", 409);
    await pay(holdOf());
    expect(events.map((event) => event.kind)).toEqual(["lapsed"]);
  });

  // A credit used on another booking meanwhile: the hold now asks to be paid for, so the price shows before Checkout.
  it("shows the price instead of Checkout when the credit it counted on went elsewhere", async () => {
    answers.hold = () => Response.json(holdOf({ credit: null }));
    await pay(holdOf({ credit: { remaining: 0 } }));
    expect(events.map((event) => event.kind)).toEqual(["held"]);
    expect(problems).toEqual([null, booking.creditGone]);
  });

  it("opens Checkout for the amount on the button alone: for another, the price now is shown, and why", async () => {
    const now = holdOf({ price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 } });
    answers.hold = () => Response.json(now);
    await pay(holdOf({ price: { amount_ex_gst: 180000, amount: 180000, gst_percent: 0 } }));
    expect(checkout.held).toEqual([]);
    expect(events).toEqual([{ kind: "held", hold: now }]);
    expect(problems).toEqual([null, booking.priceChanged]);
  });

  it.each([
    ["as the hold now stands", holdOf({ credit: { remaining: 0 }, under_way: true })],
    ["at nothing, the hold not read", null],
  ])("says no payment is on its way where a priced visit was taken free: %s", async (_, fresh) => {
    answers.booked = () => Response.json({ hold_id: holdOf().id, checkout: null }, { status: 201 });
    answers.hold = () => (fresh === null ? error("unavailable", 503) : Response.json(fresh));
    await pay(holdOf());
    const [event] = events;
    expect(event?.kind === "paid" && paysNothing(event.hold)).toBe(true);
  });

  it("says the booking could not start when the hold cannot be read again after its credit went", async () => {
    answers.hold = () => error("not_found", 404);
    await pay(holdOf({ credit: { remaining: 0 } }));
    expect(events).toEqual([]);
    expect(problems).toEqual([null, booking.failedToStart]);
  });

  // The clock ran out while Checkout was up: the hold's lapse waited for Checkout, and a payment it took keeps it.
  it("keeps a hold whose time ran out during Checkout when Checkout's payment landed", async () => {
    checkout.outcome = "dismissed";
    answers.hold = () => Response.json(holdOf({ paid: true }));
    await pay(holdOf({ expires_at: minutesFromNow(-1) }));
    expect(events.map((event) => event.kind)).toEqual(["paid"]);
  });

  it.each([
    ["taken free", holdOf({ under_way: true })],
    ["booked", holdOf({ state: "booked", visit_id: holdOf().id })],
  ])("never says a visit %s was let go: an answer lost or refused, or the time run out", async (_, now) => {
    answers.hold = () => Response.json(now);
    const lost = (): Response => {
      throw new TypeError("no network");
    };
    for (const booked of [() => error("hold_expired", 409), lost]) {
      answers.booked = booked;
      await pay(holdOf());
    }
    checkout.outcome = "dismissed";
    answers.booked = () => Response.json({ hold_id: holdOf().id, checkout: ORDER }, { status: 201 });
    await pay(holdOf({ expires_at: minutesFromNow(-1) }));
    expect(events.map((event) => event.kind)).toEqual(["paid", "paid", "paid"]);
    expect(problems).toEqual([null, null, null]);
  });

  it("lets a hold go whose time ran out during Checkout with nothing paid", async () => {
    checkout.outcome = "dismissed";
    await pay(holdOf({ expires_at: minutesFromNow(-1) }));
    expect(events.map((event) => event.kind)).toEqual(["lapsed"]);
  });

  it("does not say what the payment was refused of the next time picked", async () => {
    answers.hold = () => Response.json(holdOf({ credit: null }));
    await pay(holdOf({ credit: { remaining: 0 }, expires_at: minutesFromNow(-1) }));
    expect(events.map((event) => event.kind)).toEqual(["held", "lapsed"]);
    expect(problems).toContain(booking.creditGone);
    expect(problems.at(-1)).toBeNull();
  });
});
