// A period as it is chosen in the date range's panel (./DateRangePanel.tsx). The first day tapped waits for a second,
// the period drawn meanwhile to the day under the pointer; a tap after one end typed is the other. A day typed is taken
// as its box is left, on Enter, by a tap or by Done, and moves the other end along where the two would cross; one that
// cannot be taken stays as typed, with why beneath, and Done waits for it.

import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { typedDay } from "@maneman/web-kit/typed";
import { useEffect, useRef, useState } from "react";
import { nearestDay, same, within, type DayLimits, type DayRange } from "./calendar-days.ts";
import { DATES } from "./date-words.ts";

export interface RangeProps extends DayLimits {
  /** What the period is, read out and over the sheet: "Payments between". */
  readonly label: string;
  /** The two days; "" is an end not chosen. */
  readonly range: DayRange;
  readonly onRange: (range: DayRange) => void;
  /** Both ends always chosen, as the days a page is read for: a box cleared keeps the day it had. */
  readonly whole?: boolean;
  /** The days Clear puts back, where both are always chosen; none is neither chosen. */
  readonly cleared?: DayRange;
  /** Days still to come as likely as past ones, as leave's are: one typed with no year may be next year's. */
  readonly ahead?: boolean;
  /** The quick picks, offered unless the form has no use for them. */
  readonly presets?: boolean;
  /** Told the day tapped while a second is waited for, and null once none is. */
  readonly onWaiting?: (day: string | null) => void;
  /** A day as the app writes it. */
  readonly shown?: (day: string) => string;
  /** Each of its words as the app says it, where not in English. */
  readonly say?: (text: string) => string;
}

export type End = "from" | "to";
const ENDS: readonly End[] = ["from", "to"];

/** Something said of each end, or null: the words in its box as typed, or why they cannot be taken. */
type OfEach = Readonly<Record<End, string | null>>;
const NOTHING: OfEach = { from: null, to: null };

/** The two days as a period, whichever comes first. */
const spanOf = (one: string, other: string): DayRange =>
  one < other ? { from: one, to: other } : { from: other, to: one };

/** A period whose second day is still to be tapped: to the day under the pointer, if there is one. */
const waiting = (start: string, over: string | null): DayRange =>
  over === null ? { from: start, to: "" } : spanOf(start, over);

/** The period with one end moved, and the other along with it where the two would cross; an open end stays open. */
function withEnd({ from, to }: DayRange, end: End, day: string): DayRange {
  if (end === "from") return { from: day, to: to !== "" && day > to ? day : to };
  return { from: day !== "" && day < from ? day : from, to: day };
}

/** What is typed read as a day, "" for an emptied box, or why it cannot be taken. */
function readDay(typed: string, props: RangeProps): { readonly day: string } | { readonly why: string } {
  if (typed.trim() === "") return { day: "" };
  const { min, max, ahead = false, shown = plainDate, say = (text) => text } = props;
  const day = nearestDay((year) => typedDay(typed, year), todayInIndia(apiNow()), props, ahead);
  if (day === null) return { why: say(DATES.unread) };
  if (within(day, props)) return { day };
  return { why: say(min !== undefined && day < min ? DATES.earliest(shown(min)) : DATES.latest(shown(max ?? day))) };
}

/** Tells what the panel stands in which day waits for a second, and that none does once the panel is gone. */
function useTelling(tell: RangeProps["onWaiting"], start: string | null): void {
  const told = useRef(tell);
  useEffect(() => {
    const { current } = told;
    current?.(start);
    return () => current?.(null);
  }, [start]);
}

export function useChoosingDays(props: RangeProps, close: () => void) {
  const { range, onRange, whole = false } = props;
  const [start, setStart] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [typed, setTyped] = useState(NOTHING);
  const [why, setWhy] = useState(NOTHING);
  // The ends typed and taken since it opened: after one alone, a day tapped is the other.
  const [taken, setTaken] = useState<readonly End[]>([]);
  // The period the calendar turns to as a day is typed, not as its box is left, when a press may be on its way to a day.
  const [looking, setLooking] = useState<DayRange | null>(null);
  useTelling(props.onWaiting, start);
  // Chosen and closing: the box typed in is left as the keyboard goes back to the button, its words already dealt with.
  const closing = useRef(false);

  /** The period with the words given taken into it, which ends they set, and why any could not be. */
  const read = (words: OfEach) => {
    let next: DayRange = start === null ? range : { from: start, to: start };
    const refused: Record<End, string | null> = { ...NOTHING };
    const set: End[] = [];
    for (const end of ENDS) {
      const text = words[end];
      if (text === null) continue;
      const result = readDay(text, props);
      if ("why" in result) refused[end] = result.why;
      else if (result.day !== "" || !whole) {
        next = withEnd(next, end, result.day);
        set.push(end);
      }
    }
    return { next, refused, set };
  };
  const pass = (next: DayRange) => {
    setStart(null);
    if (!same(next, range)) onRange(next);
  };
  const takeAndClose = (next: DayRange) => {
    closing.current = true;
    pass(next);
    close();
  };
  const letGo = () => {
    setTyped(NOTHING);
    setWhy(NOTHING);
  };
  return {
    start,
    typed,
    why,
    looking,
    setOver,
    takeAndClose,
    drawn: start === null ? range : waiting(start, over),
    type: (end: End, text: string) => {
      setTyped({ ...typed, [end]: text });
      const { next, set } = read({ ...NOTHING, [end]: text });
      if (set.length > 0) setLooking(next);
    },
    /** A box left, or Enter in it. */
    take: (end: End) => {
      if (closing.current || typed[end] === null) return;
      const { next, refused, set } = read({ ...NOTHING, [end]: typed[end] });
      setWhy({ ...why, [end]: refused[end] });
      if (refused[end] !== null) return;
      setTyped({ ...typed, [end]: null });
      if (set.length === 0) return;
      setTaken(start === null ? [...new Set([...taken, ...set])] : ENDS);
      pass(next);
    },
    pick: (day: string) => {
      const { next, set } = read(typed);
      // An end typed and emptied again is not one.
      const [only, other] = [...new Set([...taken, ...set])].filter((end) => next[end] !== "");
      letGo();
      setTaken([]);
      if (start !== null) takeAndClose(spanOf(start, day));
      else if (only !== undefined && other === undefined) takeAndClose(spanOf(next[only], day));
      else setStart(day);
    },
    /** Takes what there is and closes, one day tapped a period of that day; else the first end that cannot be taken. */
    finish: (): End | null => {
      const { next, refused } = read(typed);
      const wrong = ENDS.find((end) => refused[end] !== null) ?? null;
      if (wrong === null) takeAndClose(next);
      else setWhy(refused);
      return wrong;
    },
  };
}
