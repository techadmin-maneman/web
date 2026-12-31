// The booking sheet's own actions (./BookingSheet.tsx): holding the start chosen, stepping back, and closing over a time held.

import { focusIfLost } from "@maneman/ui/arrival";
import { useEffect, useRef, useState, type RefObject } from "react";
import { api, type Hold, type Wanted } from "../api.ts";
import { booking } from "../content.ts";
import type { BookingEvent } from "./flow.ts";
import type { Days } from "./useDays.ts";

/**
 * What the sheet says over its button. `say` is of one hold, and said only while that one is `shown`: its answer may come
 * once the time is gone. It gives way to a time that is over, said until what became of it is known.
 */
export function useProblem(shown: Hold | null) {
  const [now, setNow] = useState<{ words: string | null; of: string | null }>({ words: null, of: null });
  const setProblem = (words: string | null) => {
    setNow({ words, of: null });
  };
  const say = (words: string, { id }: Hold) => {
    setNow((last) => (last.words === booking.checkingAgain ? last : { words, of: id }));
  };
  return { problem: now.of === null || now.of === shown?.id ? now.words : null, setProblem, say };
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

/**
 * Stepping back, from the day and time to the service, or from the review, back or to change the address, which lets
 * the time held go for someone else; either way what went wrong on the step left is no longer said. `leavingBy`: the way
 * out of the review that is waiting for the API's word, whose own button shows it.
 */
export function useStepsBack(sheet: {
  pays: Leaves;
  once: (work: () => Promise<void>) => Promise<void>;
  setProblem: (problem: string | null) => void;
  dispatch: (event: BookingEvent) => void;
}) {
  const [leavingBy, setLeavingBy] = useState<BookingEvent["kind"] | null>(null);
  return {
    leavingBy,
    leaveReview: (hold: Hold, event: BookingEvent) => {
      const go = () => {
        sheet.pays.letGo(hold);
        sheet.setProblem(null);
        sheet.dispatch(event);
      };
      if (!sheet.pays.mayLand(hold)) {
        go();
        return;
      }
      void sheet.once(async () => {
        sheet.setProblem(null);
        setLeavingBy(event.kind);
        sheet.setProblem(await sheet.pays.leave(hold, go));
        setLeavingBy(null);
      });
    },
    stepBack: () => {
      sheet.setProblem(null);
      sheet.dispatch({ kind: "back" });
    },
  };
}

/** Where the keyboard was as a press began, given back once the press is over, if it is still there and nothing took it. */
function useFocusBack(busy: boolean) {
  const pressed = useRef<Element | null>(null);
  useEffect(() => {
    const at = pressed.current;
    if (!busy && at instanceof HTMLElement && at.isConnected) focusIfLost(at);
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
