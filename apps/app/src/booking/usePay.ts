// Paying for a hold from the booking sheet (./BookingSheet.tsx): starting the booking, Razorpay Checkout, and what its
// answer or the hold's clock leads to. The hold that has an order is never let go by the app: a payment may still land
// on it, and the API lets it go once its grace ends.

import { useEffect, useRef, useState, type Dispatch, type RefObject } from "react";
import { api, keepHomeAnew, type Hold } from "../api.ts";
import { booking } from "../content.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { during } from "@maneman/web-kit/mid-act";
import { loadCheckout, type Paid } from "./checkout.ts";
import { usage } from "../lib/usage.ts";
import { holdOf, type BookingEvent, type Step } from "./flow.ts";
import { useHoldLapse, usePollHold } from "./hold-clocks.ts";
import { paysNothing, throughCheckout } from "./pay.ts";

/** Whether the hold's countdown has run out, by the API's clock. */
const hasRunOut = (hold: Hold) => apiNow() >= Date.parse(hold.expires_at);

/** Paid for, or taken free: it is booked, or on its way to being, and never said to be let go. */
const isTaken = (hold: Hold): boolean => hold.paid || hold.under_way || hold.state === "booked";

interface Paying {
  readonly dialog: RefObject<HTMLDialogElement | null>;
  readonly dispatch: Dispatch<BookingEvent>;
  /** The visit being moved; undefined for a new one. */
  readonly movingId: string | undefined;
  /** The sheet's one-tap guard (packages/ui/useOneAtATime.ts), which holding a window shares. */
  readonly once: (work: () => Promise<void>) => Promise<void>;
  readonly setProblem: (problem: string | null) => void;
}

interface Refs {
  /** True while Razorpay Checkout is open, and the sheet has stepped out of its way. */
  readonly paying: { current: boolean };
  /** The hold that has a Razorpay order. */
  readonly ordered: { current: string | null };
}

/** The order is for another amount than Pay said, or a credit went on another booking: they see the price before Checkout opens. */
async function showPriceInstead(hold: Hold, context: Paying): Promise<void> {
  const fresh = await api.holdById(hold.id);
  if (!fresh.ok) {
    context.setProblem(booking.failedToStart);
    return;
  }
  context.dispatch({ kind: "held", hold: fresh.body });
  context.setProblem(hold.credit === null ? booking.priceChanged : booking.creditGone);
}

/** The hold taken with nothing to pay after all, so that no payment is said to be on its way. */
async function takenFree(hold: Hold): Promise<{ readonly taken: Hold }> {
  if (paysNothing(hold)) return { taken: hold };
  const fresh = await api.holdById(hold.id);
  return { taken: fresh.ok ? fresh.body : { ...hold, price: { ...hold.price, amount: 0, amount_ex_gst: 0 } } };
}

/**
 * The booking started: taken free, or Checkout's answer; null when the API would not start it, or the price must show
 * first, as Checkout opens for the amount on the button alone.
 */
async function startPaying(hold: Hold, context: Paying, refs: Refs): Promise<Paid | { readonly taken: Hold } | null> {
  const started =
    context.movingId === undefined ? await api.book(hold.id) : await api.startMove(context.movingId, hold.id);
  if (!started.ok) {
    // An answer lost, or a refusal, can follow a booking that landed: the hold says.
    const now = await api.holdById(hold.id);
    if (now.ok && isTaken(now.body)) return { taken: now.body };
    if (started.code === "hold_expired") context.dispatch({ kind: "lapsed" });
    else context.setProblem(booking.failedToStart);
    return null;
  }
  const checkout = started.body.checkout;
  if (checkout === null) return takenFree(hold);
  refs.ordered.current = hold.id;
  if (paysNothing(hold) || checkout.amount !== hold.price.amount) {
    await showPriceInstead(hold, context);
    return null;
  }
  return throughCheckout(context.dialog.current, refs.paying, checkout, hold.pay_by);
}

/**
 * Paying for the step's hold: `payFor` to start, `letGo` for a hold the sheet closed on, `changed` once money moved or
 * a visit was booked, and `paying` while Checkout is up. `hasOrder`: the hold has a Razorpay order, which keeps it
 * until its grace ends, so the client can no longer leave it for another time. `dismissedOn`: the hold whose Checkout
 * was closed unpaid. `losesTime`: whether closing now lets it go, which is asked first. When the phone sees the
 * countdown end it lets the hold go too, but not while Checkout is open: it waits for Checkout's answer.
 */
export function usePay(step: Step, context: Paying) {
  const changed = useRef(false);
  const paying = useRef(false);
  // True from the tap until Checkout has answered, so the hold's lapse waits for that answer (ADR 0057).
  const starting = useRef(false);
  const ordered = useRef<string | null>(null);
  const [dismissedOn, setDismissedOn] = useState<string | null>(null);
  const { dispatch } = context;

  /** Lets an unpaid hold go for someone else, unless it has an order, which the API lets go once its grace ends. */
  const letGo = (hold: Hold) => {
    if (ordered.current !== hold.id) void api.releaseHold(hold.id);
  };

  // A function, so TypeScript does not take the ref as unchanged across an await.
  const isPaying = () => starting.current;

  /** The hold's time has run out. A payment Razorpay took in time keeps the hold, so the API is asked first. */
  const lapse = async (hold: Hold) => {
    if (isPaying()) return;
    const now = await api.holdById(hold.id);
    if (now.ok && isTaken(now.body)) {
      changed.current = true;
      dispatch({ kind: "paid", hold: now.body, paidIn: now.body.paid });
      return;
    }
    // The client tapped Pay while the API was answering.
    if (isPaying()) return;
    // What the payment was refused is not said of the next time picked.
    context.setProblem(null);
    dispatch({ kind: "lapsed" });
    letGo(hold);
  };

  // A move is counted once the API has booked the new time.
  const moved = step.kind === "confirmed" && context.movingId !== undefined;
  useEffect(() => {
    if (moved) usage({ name: "visit_rescheduled" });
  }, [moved]);

  useHoldLapse(holdOf(step), (hold) => void lapse(hold));
  usePollHold(step.kind === "confirming" ? step.hold : null, dispatch);

  // Home is read again as the sheet closes; an app closed on this step opens on the booking all the same.
  const paid = step.kind === "confirming" || step.kind === "confirmed" ? step.kind : null;
  useEffect(() => {
    if (paid !== null) void keepHomeAnew();
  }, [paid]);

  // Checkout's script loads as soon as there is something to pay, so paying starts at once. A script
  // that fails here is tried again at the tap, which is where the client is told.
  const toPay = step.kind === "pay" && !paysNothing(step.hold);
  useEffect(() => {
    if (toPay) loadCheckout().catch(() => undefined);
  }, [toPay]);

  const payFor = (hold: Hold) =>
    context.once(async () => {
      starting.current = true;
      context.setProblem(null);
      setDismissedOn(null);
      const outcome = await during("paying", () => startPaying(hold, context, { paying, ordered })).finally(() => {
        starting.current = false;
      });
      if (outcome === "paid" || (outcome !== null && typeof outcome === "object")) {
        changed.current = true;
        dispatch({ kind: "paid", hold: outcome === "paid" ? hold : outcome.taken });
        return;
      }
      // The hold's time may have run out while the client was paying, and its lapse waited for this answer.
      if (hasRunOut(hold)) void lapse(hold);
      else if (outcome === "failed") dispatch({ kind: "payFailed", hold });
      else if (outcome === "dismissed") setDismissedOn(hold.id);
    });

  const hasOrder = (hold: Hold): boolean => ordered.current === hold.id;

  /** Whether closing the sheet now lets the hold's time go: not as a payment starts, nor once it has an order or no time left. */
  const losesTime = (hold: Hold): boolean => !isPaying() && !hasOrder(hold) && !hasRunOut(hold);

  return { payFor, letGo, changed, paying, hasOrder, losesTime, dismissedOn };
}
