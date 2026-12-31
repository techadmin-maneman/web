// Paying for a hold (apps/app/src/booking/usePay.ts, with ./hold-standing.ts, ./sheet-actions.ts and the sheet's own
// steps, ./flow.ts), in random orders of presses, ways out and the end of the count, over an API any of whose answers may
// be slow, or lost, before what was asked is done or after it, or much later. Whatever the order, a visit that is booked
// is never said to be let go or left for another time, none is said to be on its way that is not, and the sheet is never
// closed over a press on its way, nor Checkout opened once it is.

import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { Paid } from "../../apps/app/src/booking/checkout.ts";
import { holdOf as heldOn, nextStep, type Step } from "../../apps/app/src/booking/flow.ts";
import { useLeaving } from "../../apps/app/src/booking/sheet-actions.ts";
import { usePay } from "../../apps/app/src/booking/usePay.ts";
import { randomOf } from "./app-home-network.ts";
import { holdOf } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { renderHook } from "./render-hook.ts";

const checkout = vi.hoisted((): { closes: () => Paid } => ({ closes: () => "dismissed" }));
vi.mock("../../apps/app/src/booking/checkout.ts", () => ({
  loadCheckout: () => Promise.resolve(),
  pay: () => Promise.resolve(checkout.closes()),
}));
vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: () => undefined }));

beforeEach(somebodyIn);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const COUNT_S = 90;
const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r-1" } }, { status });

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;
  const isFree = pick([true, false]);
  const amount = isFree ? 0 : 200_000;
  const ends = Date.now() + COUNT_S * 1000;
  const drawn = holdOf({
    ...{ price: { amount_ex_gst: amount, amount, gst_percent: 0 }, total: amount },
    ...{ expires_at: new Date(ends).toISOString(), pay_by: new Date(ends + 120_000).toISOString() },
  });

  // The API's own: what became of the time held, whether an order stands on it, and presses still on their way to it.
  const api = { state: "held" as Hold["state"], isTaken: false, hasOrder: false, isUnbookable: false };
  let late: (() => void)[] = [];
  let slow: (() => void)[] = [];
  // The phone may be a moment ahead of it. An order keeps the time from others past its end, and the client's is over.
  const apiEnds = ends + pick([0, 1_500]);
  const isHeld = () => {
    if (api.state === "held" && !api.isTaken && Date.now() >= apiEnds) api.state = "expired";
    return api.state === "held" && !api.isTaken;
  };
  const book = (): Response => {
    if (!isHeld() || api.isUnbookable) return refusal("hold_expired", 409);
    if (isFree) api.isTaken = true;
    else api.hasOrder = true;
    const order = {
      key_id: "k",
      order_id: "o",
      amount,
      currency: "INR",
      name: "Mane Man",
      description: "Service visit",
    };
    const prefill = { name: "Rohit Malhotra", contact: "" };
    return Response.json({ hold_id: drawn.id, checkout: isFree ? null : { ...order, prefill } }, { status: 201 });
  };
  const release = (): Response => {
    if (isHeld() && !api.hasOrder) api.state = "released";
    return new Response(null, { status: 204 });
  };
  /** Answered, at once or in a while; or lost on its way there, on its way back, or for now, to be done later. */
  const sent = (does: () => Response, ways: readonly string[], init?: RequestInit): Response | Promise<Response> => {
    const way = pick(ways);
    if (way === "slow")
      return new Promise((resolve, reject) => {
        slow.push(() => {
          resolve(does());
        });
        init?.signal?.addEventListener("abort", () => {
          reject(new TypeError("too slow"));
        });
      });
    if (way === "later") late.push(does);
    const answer = way === "answered" || way === "lost after" ? does() : null;
    if (way !== "answered" || answer === null) throw new TypeError("no network");
    return answer;
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, "https://app.maneman.test");
      const method = init?.method ?? "GET";
      if (pathname === "/api/me") return refusal("unavailable", 503);
      if (pathname === "/api/bookings")
        return sent(book, ["answered", "answered", "slow", "slow", "lost before", "lost after", "later"], init);
      if (method === "DELETE")
        return sent(release, ["answered", "answered", "slow", "lost before", "lost after"], init);
      const read = () => {
        isHeld();
        return Response.json({ ...drawn, state: api.state, under_way: api.isTaken, paid: api.isTaken && !isFree });
      };
      return sent(read, ["answered", "answered", "lost before"]);
    }),
  );
  checkout.closes = () => {
    expect(isClosed, `${at()}: Checkout opens over a sheet closed`).toBe(false);
    const outcome = pick(["paid", "dismissed", "failed"] as const);
    if (outcome === "paid") api.isTaken = true;
    return outcome;
  };

  let step = { kind: "pay", hold: drawn } as Step;
  let isBusy = false as boolean;
  let isClosed = false as boolean;
  const dialog = {
    current: {
      showModal: () => undefined,
      close: () => {
        pays.current().leaving.ways.onClose();
      },
    } as HTMLDialogElement,
  };
  const pays = renderHook(() => {
    const paying = usePay(step, {
      ...{ dialog, movingId: undefined, setProblem: () => undefined },
      dispatch: (event) => {
        step = nextStep(step, event);
      },
      once: async (work) => {
        if (isBusy) return;
        isBusy = true;
        await work().finally(() => {
          isBusy = false;
        });
      },
    });
    const leaving = useLeaving({
      ...{ dialog, unpaid: heldOn(step), busy: isBusy, setProblem: () => undefined, pays: paying },
      onClose: (changed) => {
        expect(isBusy, `${at()}: closed over a press on its way`).toBe(false);
        expect(changed || !api.isTaken, `${at()}: booked, and Home is not read again`).toBe(true);
        isClosed = true;
      },
    });
    return { ...paying, leaving };
  });
  const settle = async (ms = 0) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    });
    pays.rerender();
  };
  const isOnReview = () => step.kind === "pay" || step.kind === "failed";
  const back = () => {
    step = { kind: "when" };
  };
  const events: Readonly<Record<string, () => void>> = {
    pay: () => {
      if (isOnReview() && Date.now() < ends) void pays.current().payFor(drawn);
    },
    // Back, as Review draws it: not while an order stands, and asked of the API where a press may have booked it.
    leaves: () => {
      const { hasOrder, leave, letGo, mayLand } = pays.current();
      if (!isOnReview() || isBusy || hasOrder(drawn)) return;
      if (mayLand(drawn)) void leave(drawn, back);
      else {
        letGo(drawn);
        back();
      }
    },
    "a late press lands": () => {
      for (const lands of late.splice(0)) lands();
    },
    "given back": () => {
      api.isUnbookable = true;
    },
    // The cross, whatever is on its way; then the question's answers, where it asks.
    cross: () => {
      pays.current().leaving.close();
    },
    yes: () => {
      const { asks, answers } = pays.current().leaving;
      if (asks) void answers.onYes();
    },
    no: () => {
      const { asks, answers } = pays.current().leaving;
      if (asks) answers.onNo();
    },
    "an answer comes": () => {
      for (const comes of slow.splice(0)) comes();
    },
    "signal back": () => window.dispatchEvent(new Event("online")),
  };
  for (let turn = 0; turn < 12 && !isClosed; turn += 1) {
    const name = pick([...Object.keys(events), "pay", "leaves", "time", "time"]);
    names.push(name);
    act(() => events[name]?.());
    // By some seconds, or to just past the count's end, where the API may hold the time still.
    const toItsEnd = Math.max(0, ends - Date.now()) + 200;
    await settle(name === "time" ? pick([5_000, 40_000, 95_000, toItsEnd, toItsEnd]) : 0);
    if (step.kind === "when" || step.kind === "expired" || step.kind === "broken")
      expect(api.isTaken, `${at()}: ${step.kind}, and it is booked`).toBe(false);
    if (step.kind === "expired")
      expect(Date.now() >= ends || api.state !== "held", `${at()}: said to be released, and it is held`).toBe(true);
    if (step.kind === "confirming") expect(api.isTaken, `${at()}: said to be booked`).toBe(true);
    if (isOnReview() && api.hasOrder && !isBusy) {
      const { hasOrder, mayLand } = pays.current();
      expect(hasOrder(drawn) || mayLand(drawn), `${at()}: an order stands, and it is left at once`).toBe(true);
    }
  }
  [late, slow] = [[], []];
  pays.unmount();
}

// A life ends at its first way out, so each case has ten.
it.each(Array.from({ length: 60 }, (_, at) => at * 10))(
  "tells how a hold stands as it stands: ten orders from %i",
  { timeout: 60_000 },
  async (from) => {
    for (let seed = from + 1; seed <= from + 10; seed += 1) await live(seed);
  },
);
