// The booking sheet's days (./BookingSheet.tsx): the strip the API answered, the day and start chosen on it, and the
// later days added on asking (ADR 0086). The first open day is chosen as the sheet opens, as the design does, from
// today (docs/decisions/0430-book-from-today.md); on the day a visit the app offers is offered on, the first open start
// in the window offered.

import { useRef, useState, type Dispatch } from "react";
import { api, type Availability, type BookingWindow, type Wanted } from "../api.ts";
import { addDays } from "@maneman/web-kit/dates";
import { firstOpenFrom, firstOpenIn, stillOpen, withDays, withoutRefused } from "./days.ts";
import type { BookingEvent } from "./flow.ts";

/** Asking for the days after those shown: not yet, under way, or failed. */
type LaterAsk = "idle" | "busy" | "failed";

interface DaysAsked {
  readonly dispatch: Dispatch<BookingEvent>;
  /** The visit being moved; undefined for a new one. */
  readonly movingId: string | undefined;
  readonly offeredDate: string | undefined;
  readonly offeredWindow: BookingWindow | null | undefined;
  /** Whether the profile had no address when it was last read, so the address comes before the date. */
  readonly addressMissing: { readonly current: boolean };
}

export function useDays(asked: DaysAsked) {
  const { dispatch, movingId, offeredDate, offeredWindow } = asked;
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [laterAsk, setLaterAsk] = useState<LaterAsk>("idle");
  const [date, setDate] = useState<string | null>(null);
  const [chosenStart, setChosenStart] = useState<string | null>(null);
  // The starts a hold was refused at in this sheet, shut on every read after.
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  const [askingAgain, setAskingAgain] = useState(false);
  // How many times a visit's days were shown: an answer asked for before the last is of another visit, and is let go.
  const showings = useRef(0);

  /** The days of the visit wanted, and the step after them: the address if there is none yet, else the date. */
  const showDays = (days: Availability) => {
    showings.current += 1;
    setAvailability(days);
    setLaterAsk("idle");
    const chosen = firstOpenFrom(days.days, "");
    setDate(chosen);
    setChosenStart(
      firstOpenIn(
        days.days.find((each) => each.date === chosen),
        chosen === offeredDate ? offeredWindow : null,
      ),
    );
    dispatch({ kind: "answered", picking: false, addressMissing: asked.addressMissing.current });
  };

  /** A day the client chose: on the day offered, the first open start in the window offered, where it has one. */
  const chooseDate = (chosen: string) => {
    setDate(chosen);
    setChosenStart(
      firstOpenIn(
        availability?.days.find((each) => each.date === chosen),
        chosen === offeredDate ? offeredWindow : null,
      ),
    );
  };

  const addDaysFrom = (fresh: Availability) => {
    setAvailability((now) => (now === null ? fresh : { ...fresh, days: withDays(now.days, fresh.days) }));
  };

  /** The days after the last shown, added to the strip. */
  const showLater = async (wanted: Wanted | null) => {
    const lastShown = availability?.days.at(-1)?.date;
    if (wanted === null || lastShown === undefined) return;
    setLaterAsk("busy");
    const showing = showings.current;
    const answer = await api.availability(wanted, movingId, addDays(lastShown, 1));
    if (showing !== showings.current) return;
    setLaterAsk(answer.ok ? "idle" : "failed");
    if (!answer.ok) return;
    addDaysFrom({ ...answer.body, days: withoutRefused(answer.body.days, refused) });
  };

  /**
   * The start chosen was taken, by another booking or by the drives either side of it: the days again from the day
   * chosen, which may be among the later days, with that start shut. A start the client picks while this is asked for
   * stays picked where it is still open.
   */
  const askAgainFrom = async (wanted: Wanted, from: string, taken: string | null = null) => {
    setChosenStart(null);
    const shut = taken === null ? refused : new Set([...refused, taken]);
    setRefused(shut);
    setAskingAgain(true);
    const showing = showings.current;
    const fresh = await api.availability(wanted, movingId, from);
    setAskingAgain(false);
    if (!fresh.ok || showing !== showings.current) return;
    const days = withoutRefused(fresh.body.days, shut);
    addDaysFrom({ ...fresh.body, days });
    const day = days.find((each) => each.date === from);
    setChosenStart((picked) => stillOpen(day, picked));
  };

  /** The earliest open start, taken at a tap: its day and itself. */
  const chooseStartOn = (chosen: string, startsAt: string) => {
    setDate(chosen);
    setChosenStart(startsAt);
  };

  return {
    availability,
    laterAsk,
    date,
    chosenStart,
    /** The days are being read again, the time asked for having gone. */
    askingAgain,
    setChosenStart,
    showDays,
    chooseDate,
    chooseStartOn,
    showLater,
    askAgainFrom,
  };
}

/** The days the sheet offers, and the client's day and start among them. */
export type Days = ReturnType<typeof useDays>;
