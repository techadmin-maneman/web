// The booking sheet's own actions (./BookingSheet.tsx): holding the start chosen, stepping back, and closing over a time held.

import { isFocusLost } from "@maneman/ui/arrival";
import { useEffect, useRef, useState, type RefObject } from "react";
import { api, type Hold, type Wanted } from "../api.ts";
import { booking } from "../content.ts";
import { holdOf, type BookingEvent, type Step } from "./flow.ts";
import type { Days } from "./useDays.ts";

/**
 * What the last press came to, said over the sheet's button, and only where it was pressed: on the same hold and the same
 * step. `setProblem` and `say` are of the step they were drawn on, so what a press says once that has gone, though the same
 * step has come again, is said nowhere, and no way out has to clear it. `say` gives way to a time that is over, said until
 * what became of it is known.
 */
export function useProblem(step: Step) {
  const place = holdOf(step)?.id ?? step.kind;
  const [now, setNow] = useState<{ place: string; visit: number; words: string | null }>({
    ...{ place, visit: 0, words: null },
  });
  if (now.place !== place) setNow({ place, visit: now.visit + 1, words: null });
  const setProblem = (words: string | null) => {
    setNow((last) => (last.visit === now.visit ? { ...last, words } : last));
  };
  const say = (words: string) => {
    setNow((last) => (last.visit === now.visit && last.words !== booking.checkingAgain ? { ...last, words } : last));
  };
  return { problem: now.words, setProblem, say };
}

/**
 * Holding the start chosen, and what is said when it cannot be: taken, no address, not served, made to order, or held
 * too often this hour.
 */
export function useHoldStart(sheet: {
  once: (work: () => Promise<void>) => Promise<void>;
  wanted: Wanted | null;
  days: Days;
  movingId: string | undefined;
  setProblem: (problem: string | null) => void;
  dispatch: (event: BookingEvent) => void;
  askForAddress: (refused: boolean) => void;
  showNotServed: () => void;
  /** Refused as no longer theirs to book or move, as where we booked it meanwhile: Home is out of date. */
  homeOld: { current: boolean };
}) {
  const { wanted, days } = sheet;
  return () =>
    sheet.once(async () => {
      const { date, chosenStart } = days;
      if (wanted === null || date === null || chosenStart === null) return;
      sheet.setProblem(null);
      const answer = await api.hold(wanted, date, chosenStart, sheet.movingId);
      if (answer.ok) sheet.dispatch({ kind: "held", hold: answer.body });
      else if (answer.code === "taken") {
        sheet.setProblem(booking.when.gone);
        await days.askAgainFrom(wanted, date, chosenStart);
      } else if (answer.code === "address_required") sheet.askForAddress(true);
      else if (answer.code === "not_served") sheet.showNotServed();
      else if (answer.code === "made_to_order") sheet.dispatch({ kind: "madeToOrder" });
      else if (answer.code === "rate_limited") sheet.setProblem(booking.heldTooOften);
      else {
        if (answer.code === "not_bookable" || answer.code === "not_changeable") sheet.homeOld.current = true;
        sheet.setProblem(booking.failedToStart);
      }
    });
}

/** Leaving a hold, which waits for the API's word where a press may still book it (./usePay.ts). */
interface Leaves {
  readonly letGo: (hold: Hold) => void;
  readonly mayLand: (hold: Hold) => boolean;
  readonly leave: (hold: Hold, go: () => void) => Promise<string | null>;
}

/** The ways off the review: back to the day and time, or to change the address. */
export type WayOff = "back" | "changeAddress";

/**
 * Stepping back, from the day and time to the service, or off the review, which lets the time held go for someone else.
 * `leavingBy`: the way off the review that is waiting for the API's word, whose own button shows it.
 */
export function useStepsBack(sheet: {
  pays: Leaves;
  once: (work: () => Promise<void>) => Promise<void>;
  setProblem: (problem: string | null) => void;
  dispatch: (event: BookingEvent) => void;
}) {
  const [leavingBy, setLeavingBy] = useState<WayOff | null>(null);
  return {
    leavingBy,
    leaveReview: (hold: Hold, by: WayOff, then: () => void) => {
      const go = () => {
        sheet.pays.letGo(hold);
        then();
      };
      if (!sheet.pays.mayLand(hold)) {
        go();
        return;
      }
      void sheet.once(async () => {
        sheet.setProblem(null);
        setLeavingBy(by);
        sheet.setProblem(await sheet.pays.leave(hold, go));
        setLeavingBy(null);
      });
    },
    stepBack: () => {
      sheet.dispatch({ kind: "back" });
    },
  };
}

/** Where the keyboard was as a press began, given back once the press is over, if it is still there and nothing took it. */
function useFocusBack(busy: boolean) {
  const pressed = useRef<Element | null>(null);
  useEffect(() => {
    const at = pressed.current;
    if (!busy && at instanceof HTMLElement && at.isConnected && isFocusLost()) at.focus();
  }, [busy]);
  return () => {
    pressed.current = document.activeElement;
  };
}

/**
 * Closing the sheet over a time held and not paid for, which lets that time go and so is asked first. The question is of
 * that one hold: it goes as its time runs out. Escape, Back and a tap outside ask too. While what was pressed is on its
 * way the sheet is `held`, as any other is: left then, its time would be let go under a booking that may land. Held no
 * longer once it makes way for Checkout.
 */
export function useLeaving(context: {
  readonly dialog: RefObject<HTMLDialogElement | null>;
  readonly unpaid: Hold | null;
  /** Something pressed in the sheet is on its way: Pay, a code, a time asked for, a way out that waits. */
  readonly busy: boolean;
  readonly setProblem: (problem: string | null) => void;
  /** The sheet's paying (./usePay.ts). */
  readonly pays: Leaves & {
    readonly losesTime: (hold: Hold) => boolean;
    readonly looksAgain: (hold: Hold) => boolean;
    readonly isAside: boolean;
    readonly changed: { readonly current: boolean };
  };
  readonly onClose: (changed: boolean) => void;
}) {
  const { dialog, unpaid, pays } = context;
  const [asked, setAsked] = useState<string | null>(null);
  const held = context.busy && !pays.isAside;
  const shut = () => dialog.current?.close();
  const keepFocus = useFocusBack(context.busy);
  // A press on the sheet begins: what the last one came to is said no more. But that a time run out is still being
  // asked about is, which no press answers.
  const onPress = () => {
    keepFocus();
    if (unpaid === null || !pays.looksAgain(unpaid)) context.setProblem(null);
  };
  const close = () => {
    if (held) return;
    onPress();
    if (unpaid !== null && pays.losesTime(unpaid)) setAsked(unpaid.id);
    else shut();
  };
  return {
    close,
    held,
    onPress,
    ways: {
      ...(unpaid === null || context.busy ? {} : { onCancel: close, onBack: close }),
      onClose: () => {
        // Stepping out of Checkout's way is not the client closing the sheet (Sheet ignores that close's event if it
        // arrives after the sheet has risen again).
        if (pays.isAside) return;
        // Closed before it was paid for, the hold is let go for someone else.
        if (unpaid !== null) pays.letGo(unpaid);
        context.onClose(pays.changed.current);
      },
    },
    asks: unpaid !== null && asked === unpaid.id,
    answers: {
      // The question waits for the API's word, and says why they stay where they do.
      onYes: unpaid !== null && pays.mayLand(unpaid) ? () => pays.leave(unpaid, shut) : shut,
      onNo: () => {
        setAsked(null);
      },
    },
  };
}
