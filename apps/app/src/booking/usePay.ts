// Paying for a hold from the booking sheet (./BookingSheet.tsx): starting the booking, Razorpay Checkout, and what its
// answer or the hold's clock leads to. The hold that has an order is never let go by the app: a payment may still land
// on it, and the API lets it go once its grace ends. How a hold stands after any other answer is read
// (./hold-standing.ts).

import { useEffect, useRef, useState, type Dispatch, type RefObject } from "react";
import { flushSync } from "react-dom";
import { api, keepHomeAnew, type Hold } from "../api.ts";
import { booking } from "../content.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { during } from "@maneman/web-kit/mid-act";
import { loadCheckout, type Paid } from "./checkout.ts";
import { usage } from "../lib/usage.ts";
import { holdOf, type BookingEvent, type Step } from "./flow.ts";
import { sayIfSlow, useHoldLapse, useLookAgain, usePollHold } from "./hold-clocks.ts";
import { holdLeaving, useHoldStanding, type HoldStanding, type Stands } from "./hold-standing.ts";
import { paysNothing, throughCheckout } from "./pay.ts";

/** Whether the hold's countdown has run out, by the API's clock. */
const hasRunOut = (hold: Hold) => apiNow() >= Date.parse(hold.expires_at);

interface Paying {
  readonly dialog: RefObject<HTMLDialogElement | null>;
  readonly dispatch: Dispatch<BookingEvent>;
  /** The visit being moved; undefined for a new one. */
  readonly movingId: string | undefined;
  /** The sheet's one-tap guard (packages/ui/useOneAtATime.ts), which holding a window shares. */
  readonly once: (work: () => Promise<void>) => Promise<void>;
  readonly setProblem: (problem: string | null) => void;
}

/** What a press on Pay came to: Checkout's answer, the hold taken, `over` where the review is left, or null to stay on it. */
type Outcome = Paid | { readonly taken: Hold } | "over" | null;

/** What follows from how the hold stands, once a press has not started its booking. */
function follow(hold: Hold, stands: Stands, context: Paying, standing: HoldStanding): Outcome {
  switch (stands.how) {
    case "taken":
      return { taken: stands.hold };
    case "gone":
      context.dispatch({ kind: "lapsed" });
      return "over";
    case "held":
      standing.mark(hold, paysNothing(stands.hold) ? "unanswered" : "order");
      context.setProblem(booking.failedToStart);
      return null;
    case "unread":
      standing.mark(hold, "unread");
      context.setProblem(booking.notChecked);
      return null;
  }
}

/** A hold the API still holds and will never book: let go, so that another time can be picked. */
async function letGoUnbookable(hold: Hold, context: Paying, standing: HoldStanding): Promise<Outcome> {
  await api.releaseHold(hold.id);
  const stands = await standing.look(hold);
  if (stands.how !== "held") return follow(hold, stands, context, standing);
  // It has an order, whether or not this page knew, and keeps its time until its grace ends.
  context.dispatch({ kind: "unbookable" });
  return "over";
}

/** The order is for another amount than Pay said, or a credit went on another booking: they see the price before Checkout opens. */
async function showPriceInstead(hold: Hold, context: Paying, standing: HoldStanding): Promise<Outcome> {
  const stands = await standing.look(hold);
  if (stands.how !== "held") return follow(hold, stands, context, standing);
  context.dispatch({ kind: "repriced", hold: stands.hold });
  context.setProblem(hold.credit === null ? booking.priceChanged : booking.creditGone);
  return null;
}

/** The hold taken with nothing to pay after all, so that no payment is said to be on its way. */
async function takenFree(hold: Hold): Promise<Outcome> {
  if (paysNothing(hold)) return { taken: hold };
  const fresh = await api.holdById(hold.id);
  return { taken: fresh.ok ? fresh.body : { ...hold, price: { ...hold.price, amount: 0, amount_ex_gst: 0 } } };
}

/** The booking started, Checkout opening for the amount on the button alone; or what follows where it did not start. */
async function startPaying(
  hold: Hold,
  context: Paying,
  standing: HoldStanding,
  stepAside: (isAside: boolean) => void,
): Promise<Outcome> {
  const started =
    context.movingId === undefined ? await api.book(hold.id) : await api.startMove(context.movingId, hold.id);
  if (!started.ok) {
    const stands = await standing.look(hold);
    return started.code === "hold_expired" && stands.how === "held"
      ? letGoUnbookable(hold, context, standing)
      : follow(hold, stands, context, standing);
  }
  const checkout = started.body.checkout;
  if (checkout === null) return takenFree(hold);
  standing.mark(hold, "order");
  if (paysNothing(hold) || checkout.amount !== hold.price.amount) return showPriceInstead(hold, context, standing);
  return throughCheckout(context.dialog.current, stepAside, checkout, hold.pay_by);
}

/** The end of the hold's count, and what became of it. `looksAgain`: it is still asked, which is said meanwhile. */
function useTimeOver(
  held: Hold | null,
  context: Paying,
  {
    leftOn,
    look,
    letGo,
    shown,
  }: HoldStanding & Pick<ReturnType<typeof holdLeaving>, "letGo"> & { readonly shown: { current: string | null } },
  starting: { readonly current: boolean },
) {
  // The hold whose time ran out with a press unanswered or an order on it, until the API says what became of it.
  const [lookingAt, setLookingAt] = useState<string | null>(null);

  // A function, so TypeScript does not take the ref as unchanged across an await.
  const isPaying = () => starting.current;

  /** What became of the hold is asked until it is known, and said to be, while it is still the one shown. */
  const goOnAsking = (hold: Hold) => {
    if (shown.current !== hold.id || isPaying()) return;
    context.setProblem(booking.checkingAgain);
    setLookingAt(hold.id);
  };

  /**
   * The hold's time has run out. A payment Razorpay took in time keeps the hold, so the API is asked first; and asked
   * again until it says, where a press may have booked it. Still held, by a phone a moment ahead of the API, is answer
   * enough where there is something to pay: a press leaves an order then, or a booking by a free visit given since.
   */
  const lapse = async (hold: Hold) => {
    if (isPaying()) return;
    const stands = await sayIfSlow(look(hold), () => {
      goOnAsking(hold);
    });
    // The client went on to another step while the API was answering, or a look beside this one has said it.
    if (shown.current !== hold.id) return;
    if (stands.how === "taken") {
      shown.current = null;
      context.dispatch({ kind: "paid", hold: stands.hold, paidIn: stands.hold.paid });
      return;
    }
    // The client tapped Pay while the API was answering.
    if (isPaying()) return;
    const mayBeBooked = stands.how === "unread" || (stands.how === "held" && paysNothing(stands.hold));
    if (mayBeBooked && leftOn(hold) !== null) {
      goOnAsking(hold);
      return;
    }
    shown.current = null;
    context.dispatch({ kind: "lapsed" });
    letGo(hold);
  };

  useHoldLapse(held, (hold) => void lapse(hold));
  useLookAgain(held !== null && lookingAt === held.id ? held : null, lapse);
  return { lapse, looksAgain: (hold: Hold): boolean => lookingAt === hold.id };
}

/**
 * Paying for the step's hold: `payFor` to start, the ways out of it (./hold-standing.ts), `changed` once money moved or
 * a visit was booked, or may have been, and `isAside` while the sheet makes way for Checkout. `hasOrder`: the hold has a
 * Razorpay order, or may, which keeps it until its grace ends, so the client can no longer leave it for another time.
 * `dismissedOn`: the hold whose Checkout was closed unpaid. `losesTime`: whether closing now lets it go, which is asked
 * first. `looksAgain`: its time is over, and what became of it is asked until it is known, which is said meanwhile. When
 * the phone sees the countdown end it lets the hold go too, but not while Checkout is open: it waits for Checkout's answer.
 */
export function usePay(step: Step, context: Paying) {
  const standing = useHoldStanding();
  const { changed, leftOn } = standing;
  const [isAside, setAside] = useState(false);
  // Drawn before the sheet closes, which a sheet still held would open again (packages/ui/useWaysOut.ts).
  const stepAside = (is: boolean) => {
    flushSync(() => {
      setAside(is);
    });
  };
  // True from the tap until Checkout has answered, so the hold's lapse waits for that answer (ADR 0057).
  const starting = useRef(false);
  const [dismissedOn, setDismissedOn] = useState<string | null>(null);
  const { dispatch } = context;
  // The hold on Review, read once an answer comes: the client may have gone on to another meanwhile.
  const held = holdOf(step);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = held?.id ?? null;
  }, [held]);
  const leaving = holdLeaving(standing, dispatch, shown);
  const { lapse, looksAgain } = useTimeOver(held, context, { ...standing, ...leaving, shown }, starting);

  // A move is counted once the API has booked the new time.
  const moved = step.kind === "confirmed" && context.movingId !== undefined;
  useEffect(() => {
    if (moved) usage({ name: "visit_rescheduled" });
  }, [moved]);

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
      const outcome = await during("paying", () => startPaying(hold, context, standing, stepAside)).finally(() => {
        starting.current = false;
      });
      if (outcome === "over") return;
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

  const hasOrder = (hold: Hold): boolean => leftOn(hold) === "order" || leftOn(hold) === "unread";

  /** Whether closing the sheet now lets the hold's time go: not once it has an order or no time left. */
  const losesTime = (hold: Hold): boolean => !hasOrder(hold) && !looksAgain(hold) && !hasRunOut(hold);

  return { ...leaving, payFor, changed, isAside, hasOrder, losesTime, looksAgain, dismissedOn };
}
