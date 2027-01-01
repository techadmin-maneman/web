// Paying for a hold from the booking sheet (apps/app/src/booking/usePay.ts), each way it can go, against a fake of the
// API held to the contract: paid at once, through Checkout, Checkout closed, Checkout failing, the hold run out, the
// credit it counted on gone, and the booking refused. Razorpay's Checkout is faked.

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { Paid } from "../../apps/app/src/booking/checkout.ts";
import type { BookingEvent, Step } from "../../apps/app/src/booking/flow.ts";
import { confirmingTitle, paysNothing } from "../../apps/app/src/booking/pay.ts";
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

const lost = (): Response => {
  throw new TypeError("no network");
};

/** The API as each test has it: what starting the booking answers, and the hold as it stands now. */
let answers: { booked: () => Response; hold: () => Response | Promise<Response> };

/** How many times Home was read, for the phone to keep. */
let homes: number;
/** How many times the hold was asked to be let go. */
let releases: number;
let events: BookingEvent[];
let problems: (string | null)[];

beforeEach(somebodyIn);

beforeEach(() => {
  checkout.outcome = "paid";
  checkout.held = [];
  counted.mockClear();
  [events, problems, homes, releases] = [[], [], 0, 0];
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
      if (!pathname.startsWith("/api/holds/")) return undefined;
      if ((init?.method ?? "GET") === "GET") return answers.hold();
      if (init?.method === "DELETE") {
        releases += 1;
        return new Response(null, { status: 204 });
      }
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
    answers.hold = () => Response.json(holdOf({ state: "expired" }));
    await pay(holdOf());
    expect(events.map((event) => event.kind)).toEqual(["lapsed"]);
  });

  // A credit used on another booking meanwhile: the hold now asks to be paid for, so the price shows before Checkout.
  it("shows the price instead of Checkout when the credit it counted on went elsewhere", async () => {
    answers.hold = () => Response.json(holdOf({ credit: null }));
    await pay(holdOf({ credit: { remaining: 0 } }));
    expect(events.map((event) => event.kind)).toEqual(["repriced"]);
    expect(problems).toEqual([null, booking.creditGone]);
  });

  it("opens Checkout for the amount on the button alone: for another, the price now is shown, and why", async () => {
    const now = holdOf({ price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 } });
    answers.hold = () => Response.json(now);
    await pay(holdOf({ price: { amount_ex_gst: 180000, amount: 180000, gst_percent: 0 } }));
    expect(checkout.held).toEqual([]);
    expect(events).toEqual([{ kind: "repriced", hold: now }]);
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

  it("says it could not check when the hold cannot be read again after its credit went", async () => {
    answers.hold = () => error("not_found", 404);
    await pay(holdOf({ credit: { remaining: 0 } }));
    expect(events).toEqual([]);
    expect(problems).toEqual([null, booking.notChecked]);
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
    answers.hold = () => Response.json(holdOf({ state: "expired" }));
    await pay(holdOf({ expires_at: minutesFromNow(-1) }));
    expect(events.map((event) => event.kind)).toEqual(["lapsed"]);
  });

  it("lets the time go too once its price was drawn again, where it ran out meanwhile", async () => {
    let reads = 0;
    answers.hold = () => {
      reads += 1;
      return Response.json(holdOf({ credit: null, state: reads === 1 ? "held" : "expired" }));
    };
    await pay(holdOf({ credit: { remaining: 0 }, expires_at: minutesFromNow(-1) }));
    expect(events.map((event) => event.kind)).toEqual(["repriced", "lapsed"]);
    expect(problems.at(-1)).toBe(booking.creditGone);
  });
});

describe("a press that did not start the booking", () => {
  const FREE = { price: { amount_ex_gst: 0, amount: 0, gst_percent: 0 } };
  const expired = () => error("hold_expired", 409);
  const refused = () => error("unavailable", 503);

  /** The hold as each read finds it, the last one again after that; null for a read that is lost. */
  const read = (...holds: (Hold | null)[]) => {
    let at = 0;
    answers.hold = () => {
      const now = holds[Math.min(at, holds.length - 1)] ?? null;
      at += 1;
      return now === null ? lost() : Response.json(now);
    };
  };

  const [held, free, gone] = [holdOf(), holdOf(FREE), holdOf({ state: "released" })];

  // The client left the pincode it was held at: the API has let the order go, so the time goes too.
  it("refused as over with an order left on it by a press before: let go once, and said to be", async () => {
    checkout.outcome = "dismissed";
    const paying = await pay(holdOf());
    expect([paying.hasOrder(holdOf()), events]).toEqual([true, []]);
    answers.booked = expired;
    read(held, gone);
    await act(() => paying.payFor(holdOf()));
    expect([events.map((event) => event.kind), problems.at(-1), releases]).toEqual([["lapsed"], null, 1]);
  });

  it.each<[string, () => Response, (Hold | null)[], string[], string | null, number]>([
    ["refused as over, still held, then let go", expired, [held, gone], ["lapsed"], null, 1],
    ["refused as over, and an order keeps it", expired, [held, held], ["unbookable"], null, 1],
    ["refused as over, and booked as it was let go", expired, [held, holdOf({ paid: true })], ["paid"], null, 1],
    ["refused as over, not to be read after", expired, [held, null], [], booking.notChecked, 1],
    ["lost, the time let go meanwhile", lost, [gone], ["lapsed"], null, 0],
    ["lost, still held", lost, [held], [], booking.failedToStart, 0],
    ["a server's failure, still held", refused, [free], [], booking.failedToStart, 0],
    ["lost, and the hold not to be read", lost, [null], [], booking.notChecked, 0],
  ])("%s", async (_, booked, holds, said, problem, asked) => {
    answers.booked = booked;
    read(...holds);
    const { changed } = await pay(holdOf());
    expect(events.map((event) => event.kind)).toEqual(said);
    expect([problems.at(-1), releases]).toEqual([problem, asked]);
    // Home is read again as the sheet closes, unless the first word was that the time is gone.
    expect(changed.current).toBe(holds[0] !== gone);
  });

  it.each([
    ["with something to pay: kept, as an order may stand on it", held, { kept: true, mayLand: false, asks: false }],
    ["with nothing to pay: it may be left, once it is known", free, { kept: false, mayLand: true, asks: true }],
    ["and the hold not to be read: kept", null, { kept: true, mayLand: true, asks: false }],
  ])("lost, %s", async (_, now, left) => {
    answers.booked = lost;
    read(now);
    const paying = await pay(free);
    const { hasOrder, mayLand, losesTime } = paying;
    expect({ kept: hasOrder(free), mayLand: mayLand(free), asks: losesTime(free) }).toEqual(left);
    paying.letGo(free);
    await answered();
    expect(releases).toBe(left.kept ? 0 : 1);
  });

  it.each<[string, Hold | null, boolean, string[], string | null]>([
    ["let go", gone, true, [], null],
    ["its time run out", holdOf({ state: "expired" }), true, [], null],
    ["booked", holdOf({ ...FREE, state: "booked", visit_id: free.id }), false, ["paid"], null],
    ["under way", holdOf({ ...FREE, under_way: true }), false, ["paid"], null],
    ["still held, the release lost", free, false, [], booking.failedToStart],
    ["not to be read", null, false, [], booking.notChecked],
  ])("is left only once the API says the time is gone: %s", async (_, now, goes, said, why) => {
    answers.booked = lost;
    read(free, now);
    const paying = await pay(free);
    const go = vi.fn();
    expect(await paying.leave(free, go)).toBe(why);
    expect(releases).toBe(1);
    expect(go).toHaveBeenCalledTimes(goes ? 1 : 0);
    expect(events.map((event) => event.kind)).toEqual(said);
  });
});

describe("the time run out", () => {
  const SOON = 1_000;
  const FREE = { price: { amount_ex_gst: 0, amount: 0, gst_percent: 0 } };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The review of a hold with a second left, Pay pressed or not, and the clock on past its end. */
  async function runsOut(isPressed: boolean) {
    const hold = holdOf({ ...FREE, expires_at: new Date(Date.now() + SOON).toISOString() });
    const step: Step = { kind: "pay", hold };
    const context = {
      dialog: { current: null },
      dispatch: (event: BookingEvent) => events.push(event),
      movingId: undefined,
      once: (work: () => Promise<void>) => work(),
      setProblem: (problem: string | null) => problems.push(problem),
    };
    const rendered = renderHook(() => usePay(step, context));
    if (isPressed) await act(() => rendered.current().payFor(hold));
    await act(() => vi.advanceTimersByTimeAsync(SOON + 100));
    return rendered;
  }

  it.each([
    ["still held", () => Response.json(holdOf(FREE))],
    ["not to be read", lost],
  ])("after a press with no answer, is asked about until it is known: %s", async (_, first) => {
    answers.booked = lost;
    answers.hold = first;
    const rendered = await runsOut(true);
    expect(events).toEqual([]);
    expect(problems.at(-1)).toBe(booking.checkingAgain);
    const { looksAgain, losesTime } = rendered.current();
    expect([looksAgain(holdOf()), losesTime(holdOf()), releases]).toEqual([true, false, 0]);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(events).toEqual([]);
    answers.hold = () => Response.json(holdOf({ ...FREE, under_way: true }));
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(events.map((event) => event.kind)).toEqual(["paid"]);
    rendered.unmount();
  });

  it.each([
    ["the signal comes back", () => window.dispatchEvent(new Event("online"))],
    ["the app comes to the front", () => document.dispatchEvent(new Event("visibilitychange"))],
  ])("is asked about at once as %s", async (_, comes) => {
    answers.booked = lost;
    answers.hold = lost;
    const rendered = await runsOut(true);
    answers.hold = () => Response.json(holdOf({ state: "expired" }));
    await act(async () => {
      comes();
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(events.map((event) => event.kind)).toEqual(["lapsed"]);
    rendered.unmount();
  });

  it("is said once, however many looks are answered together: one slow, and the next that shares its answer", async () => {
    let comes: (response: Response) => void = () => undefined;
    const slow = new Promise<Response>((resolve) => {
      comes = resolve;
    });
    answers.hold = () => slow;
    const rendered = await runsOut(false);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect([events, problems.at(-1)]).toEqual([[], booking.checkingAgain]);
    await act(async () => {
      comes(Response.json(holdOf({ state: "expired" })));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(events.map((event) => event.kind)).toEqual(["lapsed"]);
    expect(releases).toBe(1);
    rendered.unmount();
  });

  it.each([
    ["still held", () => Response.json(holdOf(FREE))],
    ["not to be read", lost],
  ])("with nothing ever pressed, is let go: %s", async (_, hold) => {
    answers.hold = hold;
    const rendered = await runsOut(false);
    expect(events.map((event) => event.kind)).toEqual(["lapsed"]);
    expect(releases).toBe(1);
    rendered.unmount();
  });
});

describe("the wait for the booking", () => {
  const free = { amount_ex_gst: 0, amount: 0, gst_percent: 0 };
  it.each<[string, Partial<Hold>, string]>([
    ["a payment", {}, booking.confirming.paid],
    ["nothing to pay", { price: free }, booking.confirming.free],
    // Its price stands on the hold, and is not paid.
    ["a free service visit", { credit: { remaining: 1 } }, booking.confirming.free],
  ])("says what is being confirmed: %s", (_, hold, says) => {
    expect(confirmingTitle(holdOf(hold))).toBe(says);
  });
});
