// A day or a month as it is picked (./DatePicker.tsx): the box's words as they are typed, whether the calendar is open,
// and what it turns to. A day typed is taken as the box is left or on Enter; one that cannot be taken stays as typed,
// with why, and no day is held meanwhile, so what the box no longer says is never sent.

import { apiNow } from "@maneman/web-kit/clock";
import { shortMonth, todayInIndia } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useContext, useRef, useState } from "react";
import { monthOf, NONE, type DayRange } from "./calendar-days.ts";
import { DrawerChanged } from "./hold-open.ts";
import { realDays } from "./period-words.ts";
import { readDay, whyNot, type Reading } from "./read-day.ts";
import { useTypedWords } from "./useTypedWords.ts";

export interface DayProps extends Omit<Reading, "shown"> {
  /** "2026-12-26", or "2026-12" with `month`; "" for none. */
  readonly value: string;
  readonly onDay: (day: string) => void;
  readonly disabled?: boolean | undefined;
}

/** A day or a month as its box says it, and as it can be typed. */
const written = (value: string, month: boolean): string => (month ? shortMonth(value) : plainDay(value));

/** A value a calendar can draw; one that no month has, as an address may say, is none. */
function realValue(value: string, month: boolean): string {
  if (!month) return realDays({ from: value, to: "" }).from;
  return monthOf(realDays({ from: `${value}-01`, to: "" }).from);
}

export function usePickingDay(props: DayProps) {
  const { onDay, month = false, disabled = false, ahead } = props;
  const value = realValue(props.value, month);
  const changed = useContext(DrawerChanged);
  const [open, setOpen] = useState(false);
  const { typed, setTyped, settled, setSettled, ...words } = useTypedWords(props.value, onDay, disabled);
  const [looking, setLooking] = useState<DayRange | null>(null);
  // Each time the keyboard is to go into the calendar.
  const [into, setInto] = useState(0);
  // A day tapped as its sheet closes: the box typed in is left with it, its words already dealt with.
  const tapped = useRef(false);
  if (disabled && open) setOpen(false);
  const readAs = (text: string) => readDay(text, props, ahead === true);
  const read = typed === null ? null : readAs(typed);
  const outside = typed === null && value !== "" ? whyNot(value, props) : null;
  const why = read !== null && "why" in read ? read.why : outside;
  const pass = (day: string) => {
    if (day !== props.value) words.pass(day);
  };
  const today = todayInIndia(apiNow());
  return {
    value,
    month,
    limits: { min: props.min, max: props.max },
    say: props.say ?? ((text: string) => text),
    today,
    open,
    into,
    looking,
    /** The day drawn as chosen: the one typed while it is typed, where it can be taken. */
    drawn: read !== null && "day" in read ? read.day : value,
    words: typed ?? (value === "" ? "" : written(value, month)),
    isTyped: typed !== null,
    /** Why the words, or a day given from outside the limits, cannot be taken; and once it is said beneath. */
    why,
    said: settled ? why : null,
    /** The words typed name no day that may be taken. */
    unread: read !== null && "why" in read,
    show: () => {
      setOpen(true);
    },
    goIn: () => {
      setOpen(true);
      setInto(into + 1);
    },
    close: () => {
      setOpen(false);
      setInto(0);
      setLooking(null);
    },
    type: (text: string) => {
      tapped.current = false;
      setTyped(text);
      setSettled(false);
      const now = readAs(text);
      if ("day" in now && now.day !== "") setLooking(month ? NONE : { from: now.day, to: now.day });
    },
    /** The words as they stand taken; false where they cannot be. */
    settle: (): boolean => {
      if (tapped.current) return true;
      setSettled(true);
      if (read === null) return why === null;
      if ("why" in read) {
        pass("");
        return false;
      }
      setTyped(null);
      pass(read.day);
      return true;
    },
    choose: (day: string) => {
      tapped.current = true;
      changed();
      setTyped(null);
      setSettled(false);
      pass(day);
    },
  };
}

export type PickingDay = ReturnType<typeof usePickingDay>;
