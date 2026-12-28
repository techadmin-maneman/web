// A time as it is picked (./TimePicker.tsx): the box's words as they are typed, whether the grid is open, and the time
// the arrow keys are on in it.

import { apiNow } from "@maneman/web-kit/clock";
import { clockAt, indiaTimeOf } from "@maneman/web-kit/dates";
import { typedTime } from "@maneman/web-kit/typed";
import { useContext, useRef, useState, type KeyboardEvent } from "react";
import { DrawerChanged } from "./hold-open.ts";
import { useTypedWords } from "./useTypedWords.ts";
import { earlyOrLate, LAST_QUARTER, minutesOf, QUARTER, quarterNear, timeAt } from "./times-of-day.ts";

export interface TimeProps {
  /** "09:30" on the 24-hour clock; "" for none. */
  readonly value: string;
  readonly onTime: (time: string) => void;
  /** Offers Now, where the time may be this moment's. */
  readonly now?: boolean;
  /** On the quarter hour alone and never empty: what is typed goes to the nearest, words for none to the time it had. */
  readonly quarters?: boolean;
  /** The first time offered, and the earliest taken with `quarters`. */
  readonly earliest?: string;
  /** For the end of a stretch of time, its start: the box says how long it is, and the grid offers what comes after. */
  readonly start?: string;
  readonly disabled?: boolean | undefined;
}

export const timeNow = (): string => indiaTimeOf(new Date(apiNow()).toISOString());

/** What each arrow key moves by, once the keys are in the grid: an hour down its column, a quarter along its row. */
const MOVES: Readonly<Record<string, number>> = {
  ArrowDown: 60,
  ArrowUp: -60,
  ArrowRight: QUARTER,
  ArrowLeft: -QUARTER,
};

export function usePickingTime(props: TimeProps, phone: boolean) {
  const { value, onTime, quarters = false, earliest = "00:00", start = "", disabled = false } = props;
  const changed = useContext(DrawerChanged);
  const [open, setOpen] = useState(false);
  const { typed, setTyped, settled, setSettled, pass } = useTypedWords(value, onTime, disabled);
  const [at, setAt] = useState<number | null>(null);
  // The whole day's hours asked for or turned away; before either, shown only where the time is outside the working day.
  const [whole, setWhole] = useState<boolean | null>(null);
  // A time tapped as its sheet closes: the box typed in is left with it, its words already dealt with.
  const tapped = useRef(false);
  if (disabled && open) setOpen(false);
  const read = typed === null ? null : typedTime(typed);
  const unread = typed !== null && typed.trim() !== "" && read === null;
  const first = Math.max(minutesOf(earliest), start === "" ? 0 : minutesOf(start) + 1);
  const firstQuarter = Math.ceil(first / QUARTER) * QUARTER;
  const near = quarterNear(minutesOf(read ?? (value || start || timeNow())), firstQuarter);
  const kept = (time: string): string => (quarters ? timeAt(quarterNear(minutesOf(time), minutesOf(earliest))) : time);
  const close = () => {
    setOpen(false);
    setAt(null);
    setWhole(null);
  };
  /** The words as they stand taken: written as the app does, or left with why; `quarters` takes its time only here. */
  const settle = () => {
    if (tapped.current) return;
    if (quarters && read !== null) pass(kept(read));
    if (quarters || !unread) setTyped(null);
    setSettled(true);
  };
  /** In view, whichever hours are shown. */
  const look = (minutes: number) => {
    if (earlyOrLate(minutes)) setWhole(true);
  };
  return {
    open,
    at,
    near,
    first,
    start: start === "" ? null : minutesOf(start),
    chosen: value === "" || typed !== null ? null : minutesOf(value),
    /** The quarter a typed time is nearest, while it is typed. */
    typedNear: read === null ? null : near,
    whole: whole ?? [value, start].some((time) => time !== "" && earlyOrLate(minutesOf(time))),
    setWhole,
    close,
    settle,
    choose: (time: string) => {
      tapped.current = true;
      changed();
      setTyped(null);
      pass(kept(time));
    },
    show: () => {
      setOpen(true);
    },
    words: typed ?? (value === "" ? "" : clockAt(value)),
    unread,
    /** Said once the box is left, on Enter, or as its form is sent. */
    saysUnread: settled && unread,
    type: (text: string) => {
      const time = typedTime(text);
      tapped.current = false;
      setTyped(text);
      setSettled(false);
      setAt(null);
      // On a phone the sheet opens by a tap, and a keyboard typing in the form is left to it.
      if (!phone) setOpen(true);
      if (time !== null) look(minutesOf(time));
      if (!quarters) pass(time ?? "");
    },
    /** An arrow key in the box: the first goes to the time nearest, and Left and Right are the box's own until then. */
    move: (event: KeyboardEvent) => {
      const by = MOVES[event.key];
      if (by === undefined || (at === null && Math.abs(by) === QUARTER)) return;
      // Nothing is offered after a start past the day's last quarter hour.
      if (firstQuarter > LAST_QUARTER) return;
      event.preventDefault();
      const next = at === null ? near : quarterNear(at + by, firstQuarter);
      setOpen(true);
      setAt(next);
      look(next);
    },
  };
}

export type PickingTime = ReturnType<typeof usePickingTime>;
