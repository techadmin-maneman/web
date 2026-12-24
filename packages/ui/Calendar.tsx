// One month or two side by side, each day a button, to choose a period's two days (./DateRange.tsx). A tab stop of one:
// the arrow keys move by a day and a week, Home and End to the week's ends, Page Up and Page Down by a month, as
// WAI-ARIA's date grid has them, and the months follow. A day outside the limits is drawn but cannot be chosen.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { addDays, fullMonth, shortWeekday, weekStart, weekdayDate } from "@maneman/web-kit/dates";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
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
import { classes } from "./classes.ts";
import { DATES } from "./date-words.ts";
import { IconButton } from "./IconButton.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { typeLook } from "./type.ts";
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
  if (day === from || day === to) return classes(styles.end, from !== "" && to !== "" && from !== to && styles.joined);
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
      <caption className={typeLook("body", styles.name)} aria-hidden="true">
        {name}
      </caption>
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
                  className={classes(
                    styles.cell,
                    placeIn(day, range),
                    day === range.from && styles.first,
                    day === range.to && styles.last,
                  )}
                  aria-selected={placeIn(day, range) !== undefined}
                >
                  <button
                    type="button"
                    data-day={day}
                    className={classes(typeLook("body", styles.day), day === props.today && styles.today)}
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

/** The day the tab stops at: the one last moved to, else the period's first or today, where it is in view and allowed. */
function stopOf(
  [first, last]: readonly [string, string],
  at: string | null,
  { range, today, limits }: { readonly range: DayRange; readonly today: string; readonly limits: DayLimits },
): string {
  const inView = (day: string) => monthOf(day) >= first && monthOf(day) <= last && within(day, limits);
  const chosen = [at ?? "", range.from, range.to, today].find((day) => day !== "" && inView(day));
  return chosen ?? clamped(`${first}-01`, limits);
}

/** The first month drawn: the period's as it opens, and that of each period typed since. */
function useFirstMonth({ range, looking, today, months, limits }: CalendarProps) {
  const [first, setFirst] = useState(() => firstMonth(range, today, months, limits));
  const [turnedTo, setTurnedTo] = useState(looking);
  if (looking !== turnedTo) {
    setTurnedTo(looking);
    if (looking !== null) setFirst(firstMonth(looking, today, months, limits));
  }
  return [first, setFirst] as const;
}

interface CalendarProps {
  readonly range: DayRange;
  readonly today: string;
  readonly months: 1 | 2;
  readonly limits: DayLimits;
  /** A period being typed, whose months it turns to each time another is given. */
  readonly looking: DayRange | null;
  /** Each of its words as the app says it: a month's name, a day's. */
  readonly say: Say;
  readonly onPick: (day: string) => void;
  /** The day the pointer is on, null once it leaves: the period is drawn to it while its second day is awaited. */
  readonly onOver: (day: string | null) => void;
}

export function Calendar(props: CalendarProps) {
  const { range, today, months, limits, say } = props;
  const [first, setFirst] = useFirstMonth(props);
  const [at, setAt] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const last = addMonths(first, months - 1);
  const stop = stopOf([first, last], at, props);
  // The keyboard follows the day it moved to or took, once the months have.
  useLayoutEffect(() => {
    if (moved.current) frame.current?.querySelector<HTMLElement>(`[data-day="${stop}"]`)?.focus();
    moved.current = false;
  });

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const day = event.target instanceof HTMLElement ? event.target.dataset.day : undefined;
    const next = day === undefined ? null : movedBy(event.key, day);
    if (next === null) return;
    event.preventDefault();
    const to = clamped(next, limits);
    moved.current = to !== stop;
    setAt(to);
    if (monthOf(to) < first) setFirst(monthOf(to));
    if (monthOf(to) > last) setFirst(addMonths(monthOf(to), 1 - months));
  };
  const page = (by: number) => {
    setFirst(addMonths(first, by));
  };
  const step = (by: -1 | 1) => (
    <IconButton
      d={by === -1 ? ACTION_ICONS.chevronLeft : ACTION_ICONS.chevronRight}
      size="md"
      className={by === -1 ? styles.previous : styles.next}
      label={say(by === -1 ? DATES.previousMonth : DATES.nextMonth)}
      disabled={
        by === -1
          ? limits.min !== undefined && first <= monthOf(limits.min)
          : limits.max !== undefined && last >= monthOf(limits.max)
      }
      onClick={() => {
        page(by);
      }}
    />
  );
  return (
    <div
      ref={frame}
      className={classes(styles.calendar, months === 1 && styles.one)}
      onPointerLeave={() => {
        props.onOver(null);
      }}
    >
      {step(-1)}
      {Array.from({ length: months }, (_, index) => addMonths(first, index)).map((month) => (
        <Month
          key={month}
          month={month}
          range={range}
          today={today}
          limits={limits}
          stop={stop}
          say={say}
          onPick={(day) => {
            moved.current = true;
            setAt(day);
            props.onPick(day);
          }}
          onOver={props.onOver}
          onKeyDown={onKeyDown}
        />
      ))}
      {step(1)}
      <VisuallyHidden>
        <span role="status">{say(fullMonth(first))}</span>
      </VisuallyHidden>
    </div>
  );
}
