// How a hold stands at the API, asked after a press that did not start its booking, and never supposed: an answer lost,
// or a refusal, can follow a booking that landed. What such a press may have left on the hold is remembered here too.

import { useRef } from "react";
import { api, type Hold } from "../api.ts";
import { booking } from "../content.ts";
import type { BookingEvent } from "./flow.ts";

/** `taken`: paid for, or taken free, so booked or on its way to being. `gone`: let go, or its time run out. */
export type Stands =
  { readonly how: "taken" | "held"; readonly hold: Hold } | { readonly how: "gone" } | { readonly how: "unread" };

/**
 * What the presses on a hold have left on it. `order`: a Razorpay order stands on it, or may. `unread`: a press was not
 * answered, and the hold could not be read. `unanswered`: a press with nothing to pay was not answered, and may still
 * land. `released`: the API let it go.
 */
type Left = "order" | "unread" | "unanswered" | "released";

export function useHoldStanding() {
  // Home is read again as the sheet closes: money moved, a visit was booked, or one may have been.
  const changed = useRef(false);
  // By hold: one let go may be read after the next has its order.
  const left = useRef<ReadonlyMap<string, Left>>(new Map());
  const leftOn = (hold: Hold): Left | null => left.current.get(hold.id) ?? null;

  /** An order stays on its hold, whatever a later press comes to, until the hold is let go. */
  const mark = (hold: Hold, by: Left) => {
    if (by === "released" || leftOn(hold) !== "order") left.current = new Map([...left.current, [hold.id, by]]);
  };

  const look = async (hold: Hold): Promise<Stands> => {
    const now = await api.holdById(hold.id);
    if (!now.ok) {
      changed.current = true;
      return { how: "unread" };
    }
    const { paid, under_way: isUnderWay, state } = now.body;
    const isTaken = paid || isUnderWay || state === "booked";
    if (!isTaken && state !== "held") {
      if (state === "released") mark(hold, "released");
      return { how: "gone" };
    }
    changed.current = true;
    return { how: isTaken ? "taken" : "held", hold: now.body };
  };

  return { changed, leftOn, mark, look };
}

export type HoldStanding = ReturnType<typeof useHoldStanding>;

/** The ways out of a hold not paid for: at once, or, where a press on it went unanswered, once the API says it is let go. */
export function holdLeaving(
  { leftOn, look, mark }: HoldStanding,
  dispatch: (event: BookingEvent) => void,
  shown: { readonly current: string | null },
) {
  return {
    /** Lets it go for someone else, unless it has an order, which the API lets go once its grace ends. */
    letGo: (hold: Hold) => {
      const by = leftOn(hold);
      if (by === null || by === "unanswered") void api.releaseHold(hold.id);
    },
    /** A press on it went unanswered and may still book it, so it is left through `leave`. */
    mayLand: (hold: Hold): boolean => leftOn(hold) === "unanswered" || leftOn(hold) === "unread",
    /**
     * Lets it go, and does `go` once the API says that it is. Null as they go, or where it proves booked, which the
     * sheet then says; else why they stay. Once its time has run out meanwhile, nothing: the way out was of that hold,
     * and the client may be on the next.
     */
    leave: async (hold: Hold, go: () => void): Promise<string | null> => {
      await api.releaseHold(hold.id);
      const stands = await look(hold);
      if (shown.current !== hold.id) return null;
      if (stands.how === "held" || stands.how === "unread") {
        mark(hold, stands.how === "held" ? "unanswered" : "unread");
        return stands.how === "held" ? booking.failedToStart : booking.notChecked;
      }
      if (stands.how === "gone") go();
      else dispatch({ kind: "paid", hold: stands.hold });
      return null;
    },
  };
}
