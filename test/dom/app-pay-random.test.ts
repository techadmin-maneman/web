// Paying for a hold (apps/app/src/booking/usePay.ts, with ./hold-standing.ts, ./sheet-actions.ts and the sheet's own
// steps, ./flow.ts), in random orders of presses, ways out, the end of the count and another time held after it, over an
// API any of whose answers may be slow, or lost, before what was asked is done or after it, or much later. Whatever the
// order, a visit that is booked is never said to be let go or left for another time, none is said to be on its way that
// is not, and the sheet is never closed over a press on its way, nor Checkout opened once it is. What a press came to is
// said, and done, on the time it was pressed on alone.

import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { Paid } from "../../apps/app/src/booking/checkout.ts";
import { holdOf as heldOn, nextStep, type Step } from "../../apps/app/src/booking/flow.ts";
import { useLeaving, useProblem } from "../../apps/app/src/booking/sheet-actions.ts";
import { usePay } from "../../apps/app/src/booking/usePay.ts";
import { booking } from "../../apps/app/src/content.ts";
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

/** A time held, as the API has it: what became of it, and whether an order stands on it. `ends`: the client's own count. */
interface Held {
  readonly drawn: Hold;
  readonly ends: number;
  /** The phone may be a moment ahead of the API. An order keeps the time from others past its end, and the client's is over. */
  readonly apiEnds: number;
  state: Hold["state"];
  isTaken: boolean;
  hasOrder: boolean;
  isUnbookable: boolean;
}

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;
  const isFree = pick([true, false]);
  const amount = isFree ? 0 : 200_000;
  const all = new Map<string, Held>();
  const holdsOne = (): Held => {
    const ends = Date.now() + COUNT_S * 1000;
    const drawn = holdOf({
      id: `a1b2c3d4-0000-4000-8000-${String(all.size + 1).padStart(12, "0")}`,
      ...{ price: { amount_ex_gst: amount, amount, gst_percent: 0 }, total: amount },
      ...{ expires_at: new Date(ends).toISOString(), pay_by: new Date(ends + 120_000).toISOString() },
    });
    const one: Held = {
      ...{ drawn, ends, apiEnds: ends + pick([0, 1_500]) },
      ...{ state: "held", isTaken: false, hasOrder: false, isUnbookable: false },
    };
    all.set(drawn.id, one);
    return one;
  };
  /** The time the sheet is on, or was last. */
  let now = holdsOne();
  const isAnyTaken = () => [...all.values()].some((each) => each.isTaken);

  // The presses still on their way to the API, and the answers on their way back.
  let late: (() => void)[] = [];
  let slow: (() => void)[] = [];
  const isHeld = (one: Held) => {
    if (one.state === "held" && !one.isTaken && Date.now() >= one.apiEnds) one.state = "expired";
    return one.state === "held" && !one.isTaken;
  };
  const book = (one: Held): Response => {
    if (!isHeld(one) || one.isUnbookable) return refusal("hold_expired", 409);
    if (isFree) one.isTaken = true;
    else one.hasOrder = true;
    const order = {
      key_id: "k",
      order_id: "o",
      amount,
      currency: "INR",
      name: "Mane Man",
      description: "Service visit",
    };
    const prefill = { name: "Rohit Malhotra", contact: "" };
    return Response.json({ hold_id: one.drawn.id, checkout: isFree ? null : { ...order, prefill } }, { status: 201 });
  };
  const release = (one: Held): Response => {
    if (isHeld(one) && !one.hasOrder) one.state = "released";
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
  const named = (id: string | undefined): Held => {
    const one = all.get(id ?? "");
    if (one === undefined) throw new Error(`${at()}: no such time held, ${String(id)}`);
    return one;
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, "https://app.maneman.test");
      const method = init?.method ?? "GET";
      if (pathname === "/api/me") return refusal("unavailable", 503);
      if (pathname === "/api/bookings") {
        const one = named((JSON.parse(init?.body as string) as { hold_id: string }).hold_id);
        const ways = ["answered", "slow", "slow", "lost before", "lost before", "lost after", "later"];
        return sent(() => book(one), ways, init);
      }
      const one = named(pathname.split("/").at(-1));
      if (method === "DELETE")
        return sent(() => release(one), ["answered", "answered", "slow", "slow", "lost before", "lost after"], init);
      const read = () => {
        isHeld(one);
        const { drawn, state, isTaken } = one;
        return Response.json({ ...drawn, state, under_way: isTaken, paid: isTaken && !isFree });
      };
      return sent(read, ["answered", "answered", "lost before"]);
    }),
  );
  checkout.closes = () => {
    expect(isClosed, `${at()}: Checkout opens over a sheet closed`).toBe(false);
    const outcome = pick(["paid", "dismissed", "failed"] as const);
    if (outcome === "paid") now.isTaken = true;
    return outcome;
  };

  let step = { kind: "pay", hold: now.drawn } as Step;
  let isBusy = false as boolean;
  let isClosed = false as boolean;
  /** The time held that the last press was on, and the one that Yes let go. */
  let [pressedOn, yesOn] = [null, null] as [Held | null, Held | null];
  const dialog = {
    current: {
      showModal: () => undefined,
      close: () => {
        pays.current().leaving.ways.onClose();
      },
    } as HTMLDialogElement,
  };
  const once = async (work: () => Promise<void>) => {
    if (isBusy) return;
    isBusy = true;
    await work().finally(() => {
      isBusy = false;
    });
  };
  const pays = renderHook(() => {
    const { problem, setProblem } = useProblem(step);
    const paying = usePay(step, {
      ...{ dialog, movingId: undefined, setProblem, once },
      dispatch: (event) => {
        step = nextStep(step, event);
      },
    });
    const leaving = useLeaving({
      ...{ dialog, unpaid: heldOn(step), busy: isBusy, setProblem, pays: paying },
      onClose: (changed) => {
        expect(isBusy, `${at()}: closed over a press on its way`).toBe(false);
        expect(changed || !isAnyTaken(), `${at()}: booked, and Home is not read again`).toBe(true);
        expect(names.at(-1) === "cross" || yesOn === now, `${at()}: closed over a time nobody left`).toBe(true);
        isClosed = true;
      },
    });
    return { ...paying, leaving, problem, setProblem };
  });
  const settle = async (ms = 0) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    });
    pays.rerender();
  };
  const isOnReview = () => step.kind === "pay" || step.kind === "failed";
  const isLeft = () => step.kind === "when" || step.kind === "expired";
  /** The question of leaving stands over Review, and nothing behind it can be pressed. */
  const isAsking = () => pays.current().leaving.asks;
  const events: Readonly<Record<string, () => void>> = {
    pay: () => {
      if (!isOnReview() || Date.now() >= now.ends || isBusy || isAsking()) return;
      pressedOn = now;
      void pays.current().payFor(now.drawn);
    },
    // Back, as Review draws it: not while an order stands, and asked of the API where a press may have booked it.
    leaves: () => {
      const { hasOrder, leave, letGo, mayLand, setProblem } = pays.current();
      const { drawn } = now;
      if (!isOnReview() || isBusy || isAsking() || hasOrder(drawn)) return;
      const back = () => {
        expect(now.drawn, `${at()}: another time left than the one pressed on`).toBe(drawn);
        step = { kind: "when" };
      };
      pressedOn = now;
      if (mayLand(drawn))
        void once(async () => {
          setProblem(await leave(drawn, back));
        });
      else {
        letGo(drawn);
        back();
      }
    },
    "a late press lands": () => {
      for (const lands of late.splice(0)) lands();
    },
    "given back": () => {
      now.isUnbookable = true;
    },
    // The cross, whatever is on its way; then the question's answers, where it asks.
    cross: () => {
      pays.current().leaving.close();
    },
    yes: () => {
      const { asks, answers } = pays.current().leaving;
      // One at a time, as the question takes them.
      if (!asks || (yesOn === now && slow.length > 0)) return;
      yesOn = now;
      void answers.onYes();
    },
    no: () => {
      const { asks, answers } = pays.current().leaving;
      if (asks) answers.onNo();
    },
    "an answer comes": () => {
      for (const comes of slow.splice(0)) comes();
    },
    "signal back": () => window.dispatchEvent(new Event("online")),
    // Continue waits while a press is on its way.
    "another time held": () => {
      if (!isLeft() || isBusy) return;
      now = holdsOne();
      step = { kind: "pay", hold: now.drawn };
    },
  };
  for (let turn = 0; turn < 24 && !isClosed; turn += 1) {
    // By some seconds, to a little before the count's end, or to just past it, where the API may hold the time still.
    const toItsEnd = Math.max(0, now.ends - Date.now()) + 200;
    const isNear = toItsEnd < 10_000;
    // Likelier where they matter: near the count's end, a way out of a press that may have landed, and the count ending,
    // then another time held, with an answer still on its way.
    const likely = (): readonly string[] => {
      if (isLeft()) return ["another time held"];
      if (!isOnReview()) return [];
      if (slow.length > 0) return ["time"];
      if (isAsking()) return ["yes"];
      if (!pays.current().mayLand(now.drawn)) return ["pay"];
      return isNear ? ["cross", "leaves"] : ["time"];
    };
    const often = likely();
    const name = pick([
      ...[...Object.keys(events), "pay", "leaves", "time", "time"],
      ...Array.from({ length: 12 }, (_, count) => often[count % often.length] ?? "time"),
    ]);
    names.push(name);
    act(() => events[name]?.());
    const far = [5_000, 40_000, 95_000, toItsEnd, toItsEnd - 6_000, toItsEnd - 6_000];
    // Once it is over, long enough for the sheet to look again.
    const near = Date.now() >= now.ends ? [5_000] : [toItsEnd];
    await settle(name === "time" ? pick(isNear ? near : far) : 0);
    if (step.kind === "when" || step.kind === "expired" || step.kind === "broken")
      expect(isAnyTaken(), `${at()}: ${step.kind}, and it is booked`).toBe(false);
    if (step.kind === "expired")
      expect(Date.now() >= now.ends || now.state !== "held", `${at()}: said to be released, and it is held`).toBe(true);
    if (step.kind === "confirming") expect(now.isTaken, `${at()}: said to be booked`).toBe(true);
    const { hasOrder, mayLand, problem } = pays.current();
    if (isOnReview() && now.hasOrder && !isBusy)
      expect(hasOrder(now.drawn) || mayLand(now.drawn), `${at()}: an order stands, and it is left at once`).toBe(true);
    if (problem !== null && problem !== booking.checkingAgain)
      expect(isOnReview() && pressedOn === now, `${at()}: "${problem}", and not where it was pressed`).toBe(true);
    if (problem === booking.checkingAgain)
      expect(isOnReview() && Date.now() >= now.ends, `${at()}: said to be over, and it is not`).toBe(true);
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
