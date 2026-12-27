// One month or two side by side, each day a button, to choose one day (./DatePicker.tsx) or a period's two
// (./DateRange.tsx). A tab stop of one: the arrow keys move by a day and a week, Home and End to the week's ends, Page Up
// and Page Down by a month, as WAI-ARIA's date grid has them, and the months follow. A day outside the limits is drawn but
// cannot be chosen. A month's name opens the year's twelve over its days (./CalendarMonths.tsx); Escape goes back.

import { VERBS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { addDays, fullMonth, shortWeekday, weekStart, weekdayDate } from "@maneman/web-kit/dates";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  addMonths,
  clamped,
  dayInMonth,
  firstMonth,
  monthOf,
  weeksOf,
  within,
  type DayLimits,
  type DayRange,
} from "./calendar-days.ts";
import { CalendarMonths } from "./CalendarMonths.tsx";
import { classes } from "./classes.ts";
import { DATES } from "./date-words.ts";
import { Icon } from "./Icon.tsx";
import { IconButton } from "./IconButton.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { strong, typeLook } from "./type.ts";
import { useEscapeCloses } from "./useEscapeCloses.ts";
import styles from "./calendar.module.css";

type Say = (text: string) => string;

/** Where a key takes the keyboard from a day; null for a key that moves nowhere. */
function movedBy(key: string, day: string): string | null {
  switch (key) {
    case "ArrowLeft":
      return addDays(day, -1);
    case "ArrowRight":
      return addDays(day, 1);
    case "ArrowUp":
      return addDays(day, -7);
    case "ArrowDown":
      return addDays(day, 7);
    case "Home":
      return weekStart(day);
    case "End":
      return addDays(weekStart(day), 6);
    case "PageUp":
      return dayInMonth(day, addMonths(monthOf(day), -1));
    case "PageDown":
      return dayInMonth(day, addMonths(monthOf(day), 1));
    default:
      return null;
  }
}

/** How a day stands to the period: one of its ends, between them, or neither. */
function placeIn(day: string, { from, to }: DayRange): string | undefined {
  if (day === from || day === to) return from !== "" && to !== "" && from !== to ? styles.joined : "";
  return from !== "" && to !== "" && day > from && day < to ? styles.between : undefined;
}

function Month(props: {
  readonly month: string;
  readonly range: DayRange;
  readonly today: string;
  readonly limits: DayLimits;
  /** The one day the keyboard's tab stops at. */
  readonly stop: string;
  readonly say: Say;
  readonly onPick: (day: string) => void;
  readonly onOver: (day: string | null) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLTableElement>) => void;
}) {
  const { month, range, say } = props;
  const weeks = weeksOf(month);
  const name = say(fullMonth(month));
  const monday = weekStart(`${month}-01`);
  return (
    <table className={styles.month} role="grid" aria-label={name} onKeyDown={props.onKeyDown}>
      <thead>
        <tr>
          {Array.from({ length: 7 }, (_, at) => say(shortWeekday(addDays(monday, at)))).map((weekday) => (
            <th key={weekday} scope="col" className={typeLook("caption", styles.weekday)}>
              {weekday}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week, row) => (
          <tr key={row}>
            {week.map((day, at) =>
              day === null ? (
                <td key={at} className={styles.cell} />
              ) : (
                <td
                  key={at}
                  className={classes(styles.cell, placeIn(day, range), day === range.to && styles.last)}
                  aria-selected={placeIn(day, range) !== undefined}
                >
                  <button
                    type="button"
                    data-day={day}
                    className={classes(
                      styles.pick,
                      day === props.today && styles.today,
                      (day === range.from || day === range.to) && classes(strong, styles.chosen),
                    )}
                    aria-label={say(weekdayDate(day))}
                    aria-current={day === props.today ? "date" : undefined}
                    tabIndex={day === props.stop ? 0 : -1}
                    disabled={!within(day, props.limits)}
                    onClick={() => {
                      props.onPick(day);
                    }}
                    onPointerEnter={() => {
                      props.onOver(day);
                    }}
                  >
                    {Number(day.slice(8))}
                  </button>
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The day the tab stops at, in the months seen: the one last moved to, else the period's first or today, where allowed. */
function stopOf(
  [first, last]: readonly [string, string],
  at: string | null,
  { range, today, limits }: Pick<CalendarProps, "range" | "today" | "limits">,
): string {
  const inView = (day: string) => monthOf(day) >= first && monthOf(day) <= last && within(day, limits);
  const chosen = [at ?? "", range.from, range.to, today].find((day) => day !== "" && inView(day));
  return chosen ?? clamped(`${first}-01`, limits);
}

interface CalendarProps {
  /** The period's two days; one day alone is both. */
  readonly range: DayRange;
  readonly today: string;
  readonly months: 1 | 2;
  readonly limits: DayLimits;
  /** One day, taken as it is pressed: what the calendar stands in closes, and has the keyboard. */
  readonly one?: boolean;
  /** Counts each time the keyboard is to go into it; 0 leaves it where it is. */
  readonly into?: number;
  /** A period being typed, whose months it turns to each time another is given. */
  readonly looking: DayRange | null;
  /** Each of its words as the app says it: a month's name, a day's. */
  readonly say: Say;
  readonly onPick: (day: string) => void;
  /** The day the pointer is on, null once it leaves: the period is drawn to it while its second day is awaited. */
  readonly onOver?: (day: string | null) => void;
}

/** The first month drawn, the period's as it opens and that of each typed since; and which way it was last turned. */
function useFirstMonth({ range, looking, today, months, limits }: CalendarProps) {
  const [{ first, turned }, setShown] = useState<{ readonly first: string; readonly turned?: "back" | "on" }>(() => ({
    first: firstMonth(range, today, months, limits),
  }));
  /** The month drawn whose name has the year's months open, by its place. */
  const [choosing, setChoosing] = useState<number | null>(null);
  const [turnedTo, setTurnedTo] = useState(looking);
  const turn = (month: string) => {
    if (month !== first) setShown({ first: month, turned: month < first ? "back" : "on" });
  };
  if (looking !== turnedTo) {
    setTurnedTo(looking);
    setChoosing(null);
    if (looking !== null) turn(firstMonth(looking, today, months, limits));
  }
  return { first, turned, turn, choosing, setChoosing };
}

/** The first month drawn for `month` to stand at its place, unless the one beside it would then have no day to choose. */
function firstWith(month: string, place: number, months: number, { min, max }: DayLimits): string {
  const first = clamped(addMonths(month, -place), {
    max: max === undefined ? undefined : addMonths(monthOf(max), 1 - months),
  });
  return min !== undefined && first < monthOf(min) ? monthOf(min) : first;
}

/** Whether no month before `month`, or none after it, has a day that may be chosen. */
const isLast = (by: -1 | 1, month: string, { min, max }: DayLimits): boolean =>
  by === -1 ? min !== undefined && month <= monthOf(min) : max !== undefined && month >= monthOf(max);

/** The way to the month before the first drawn, or after the last: `month` is the one at that end. */
function Step(props: {
  readonly by: -1 | 1;
  readonly month: string;
  readonly limits: DayLimits;
  readonly say: Say;
  readonly onStep: (by: -1 | 1) => void;
}) {
  const { by } = props;
  return (
    <IconButton
      d={by === -1 ? VERBS.previous : VERBS.next}
      className={by === -1 ? styles.previous : styles.next}
      label={props.say(by === -1 ? DATES.previousMonth : DATES.nextMonth)}
      disabled={isLast(by, props.month, props.limits)}
      onClick={() => {
        props.onStep(by);
      }}
    />
  );
}

/** One of the months drawn: its name over its days, and over both, while one is chosen, the year's months. */
function Side(props: {
  readonly name: string;
  readonly children: ReactNode;
  /** The year's months, null while its days are seen. */
  readonly year: ReactNode;
  readonly onName: () => void;
}) {
  const { name, year } = props;
  // The year stands on the caret's line, where the name takes two.
  const lastWord = name.search(/\S+$/);
  return (
    <div className={styles.side}>
      {/* Kept beneath the year, so the panel is as tall. */}
      <div className={classes(styles.days, year !== null && styles.covered)} aria-hidden={year !== null}>
        <div className={classes(styles.head, styles.named)}>
          <button type="button" data-names="" className={typeLook("card", styles.opens)} onClick={props.onName}>
            {`${name.slice(0, lastWord).trimEnd()} `}
            <span className={styles.ofYear}>
              {name.slice(lastWord)}
              <Icon d={ICONS.selectArrow} size="xs" />
            </span>
          </button>
        </div>
        {props.children}
      </div>
      {year}
    </div>
  );
}

/** The keyboard, once what it moved to is drawn: on the day the tab stops at, or on the name of the month at a place. */
function useKeyboardIn(into: number) {
  const frame = useRef<HTMLDivElement>(null);
  const next = useRef<"day" | number | null>(null);
  const goIn = () => frame.current?.querySelector<HTMLElement>('[data-day][tabindex="0"]')?.focus();
  useLayoutEffect(() => {
    const { current: to } = next;
    if (to === "day") goIn();
    else if (to !== null) frame.current?.querySelectorAll<HTMLElement>("[data-names]")[to]?.focus();
    next.current = null;
  });
  // Once the panel it stands in is shown, which takes no keyboard before.
  useEffect(() => {
    if (into > 0) goIn();
  }, [into]);
  return [frame, next] as const;
}

/** The months drawn, the day the tab stops at, and what each press and key does to them. */
function useTurning(props: CalendarProps) {
  const { months, limits, one = false, into = 0 } = props;
  const { first, turned, turn, choosing, setChoosing } = useFirstMonth(props);
  const [at, setAt] = useState<string | null>(null);
  const [frame, keyboard] = useKeyboardIn(into);
  const last = addMonths(first, months - 1);
  // While one of two shows the year, the tab stops in the other.
  const stop = stopOf([choosing === 0 ? last : first, choosing === 1 ? first : last], at, props);
  useEscapeCloses(frame, choosing !== null, () => {
    keyboard.current = choosing;
    setChoosing(null);
  });
  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const day = event.target instanceof HTMLElement ? event.target.dataset.day : undefined;
    const next = day === undefined ? null : movedBy(event.key, day);
    if (next === null) return;
    event.preventDefault();
    const to = clamped(next, limits);
    if (to !== stop) keyboard.current = "day";
    setAt(to);
    setChoosing(null);
    if (monthOf(to) < first) turn(monthOf(to));
    if (monthOf(to) > last) turn(addMonths(monthOf(to), 1 - months));
  };
  const goTo = (month: string, place: number) => {
    turn(firstWith(month, place, months, limits));
    // The keyboard goes on to a day of it, the one chosen where it holds one.
    keyboard.current = "day";
    setAt(stopOf([month, month], null, props));
    setChoosing(null);
  };
  const onStep = (by: -1 | 1) => {
    // The day it was on goes with its month, and an arrow with nowhere left to go lets go of it.
    const on = document.activeElement;
    const isIn = on instanceof HTMLElement && frame.current?.contains(on) === true;
    const isEnd = isLast(by, addMonths(by === -1 ? first : last, by), limits);
    if (isIn && (on.dataset.day !== undefined || isEnd)) keyboard.current = "day";
    turn(addMonths(first, by));
  };
  const onPick = (day: string) => {
    if (!one) keyboard.current = "day";
    setAt(day);
    props.onPick(day);
  };
  return { frame, first, last, turned, stop, choosing, setChoosing, onKeyDown, goTo, onStep, onPick };
}

export function Calendar(props: CalendarProps) {
  const { range, today, months, limits, say } = props;
  const { frame, first, last, turned, stop, choosing, ...on } = useTurning(props);
  const step = (by: -1 | 1) => (
    <Step by={by} month={by === -1 ? first : last} limits={limits} say={say} onStep={on.onStep} />
  );
  return (
    <div
      ref={frame}
      className={classes(styles.calendar, months === 1 && styles.single)}
      onPointerLeave={() => {
        props.onOver?.(null);
      }}
    >
      {choosing === null && step(-1)}
      {/* Drawn anew as the months turn, so they are seen to come from the side they were on. */}
      <div key={first} className={styles.sides} data-turned={turned}>
        {Array.from({ length: months }, (_, index) => addMonths(first, index)).map((month, index) => (
          <Side
            key={month}
            name={say(fullMonth(month))}
            onName={() => {
              on.setChoosing(index);
            }}
            year={
              choosing === index ? (
                <CalendarMonths
                  chosen={month}
                  today={monthOf(today)}
                  limits={limits}
                  say={say}
                  onPick={(picked) => {
                    on.goTo(picked, index);
                  }}
                />
              ) : null
            }
          >
            <Month
              month={month}
              range={range}
              today={today}
              limits={limits}
              stop={stop}
              say={say}
              onPick={on.onPick}
              onOver={(day) => {
                props.onOver?.(day);
              }}
              onKeyDown={on.onKeyDown}
            />
          </Side>
        ))}
      </div>
      {choosing === null && step(1)}
      <VisuallyHidden>
        <span role="status">{say(fullMonth(first))}</span>
      </VisuallyHidden>
    </div>
  );
}
