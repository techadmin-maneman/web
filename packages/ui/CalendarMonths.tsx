// The twelve months of a year, three to a row, the year between two arrows: what a calendar's month's name opens
// (./Calendar.tsx), and takes the keyboard as it opens; and what a box for a month opens (./DayPanel.tsx). One tab stop, as
// the calendar's days have: the arrow keys move by a month and by a row, Home and End to the row's ends, Page Up and Page
// Down by a year.

import { VERBS } from "@maneman/brand/action-icons";
import { fullMonth, shortMonth } from "@maneman/web-kit/dates";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { addMonths, clamped, monthOf, within, type DayLimits } from "./calendar-days.ts";
import { classes } from "./classes.ts";
import { IconButton } from "./IconButton.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./calendar.module.css";

const ROWS = [0, 3, 6, 9] as const;

/** Where a key takes the keyboard from a month; null for a key that moves nowhere. */
function movedBy(key: string, month: string): string | null {
  const along = (Number(month.slice(5)) - 1) % 3;
  const by: Readonly<Record<string, number>> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -3,
    ArrowDown: 3,
    Home: -along,
    End: 2 - along,
    PageUp: -12,
    PageDown: 12,
  };
  const count = by[key];
  return count === undefined ? null : addMonths(month, count);
}

const inMonths = ({ min, max }: DayLimits): DayLimits => ({
  min: min === undefined ? undefined : monthOf(min),
  max: max === undefined ? undefined : monthOf(max),
});

/** Whether the year `by` from `year` has a month that may be chosen. */
const hasMonths = (year: number, by: -1 | 1, limits: DayLimits): boolean =>
  within(`${String(year + by)}-${by === -1 ? "12" : "01"}`, limits);

/** The way to the year before or after, named by it. */
function Turn(props: {
  readonly by: -1 | 1;
  readonly year: number;
  readonly limits: DayLimits;
  readonly onTurn: (by: -1 | 1) => void;
}) {
  const { by } = props;
  return (
    <IconButton
      d={by === -1 ? VERBS.previous : VERBS.next}
      label={String(props.year + by)}
      disabled={!hasMonths(props.year, by, props.limits)}
      onClick={() => {
        props.onTurn(by);
      }}
    />
  );
}

function MonthCell(props: {
  readonly month: string;
  readonly chosen: boolean;
  /** This month. */
  readonly current: boolean;
  /** The one the keyboard's tab stops at. */
  readonly stop: boolean;
  readonly off: boolean;
  readonly say: (text: string) => string;
  readonly onPick: (month: string) => void;
}) {
  const { month, say } = props;
  return (
    <div role="gridcell" aria-selected={props.chosen}>
      <button
        type="button"
        data-month={month}
        className={classes(styles.pick, props.current && styles.today, props.chosen && classes(strong, styles.chosen))}
        aria-label={say(fullMonth(month))}
        aria-current={props.current ? "date" : undefined}
        tabIndex={props.stop ? 0 : -1}
        disabled={props.off}
        onClick={() => {
          props.onPick(month);
        }}
      >
        {/* An app may keep its words together by a space that is no plain one. */}
        {say(shortMonth(month)).replace(/\s\d{4}$/, "")}
      </button>
    </div>
  );
}

export function CalendarMonths(props: {
  /** The month chosen, or the one the calendar shows; "" for none. */
  readonly chosen: string;
  /** This month. */
  readonly today: string;
  /** The first and last day, or month, that may be chosen. */
  readonly limits: DayLimits;
  readonly say: (text: string) => string;
  /** On its own, for a box: counts each time the keyboard is to go into it. */
  readonly into?: number;
  readonly onPick: (month: string) => void;
}) {
  const { chosen, today, say, into } = props;
  const limits = inMonths(props.limits);
  const [at, setAt] = useState(() => clamped(chosen === "" ? today : chosen, limits));
  const [seen, setSeen] = useState(chosen);
  // A month typed meanwhile is turned to.
  if (chosen !== seen) {
    setSeen(chosen);
    if (chosen !== "") setAt(clamped(chosen, limits));
  }
  const part = useRef<HTMLDivElement>(null);
  const moved = useRef(into === undefined);
  const goIn = () => part.current?.querySelector<HTMLElement>('[data-month][tabindex="0"]')?.focus();
  useLayoutEffect(() => {
    if (moved.current) goIn();
    moved.current = false;
  });
  // Once the panel it stands in is shown, which takes no keyboard before.
  useEffect(() => {
    if (into !== undefined && into > 0) goIn();
  }, [into]);
  const year = Number(at.slice(0, 4));
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const month = event.target instanceof HTMLElement ? event.target.dataset.month : undefined;
    const next = month === undefined ? null : movedBy(event.key, month);
    if (next === null) return;
    event.preventDefault();
    const to = clamped(next, limits);
    // A key with nowhere to go draws nothing, so nothing would be there to clear it.
    moved.current = to !== at;
    setAt(to);
  };
  const turn = (by: -1 | 1) => {
    // The month it was on goes with its year, and an arrow with nowhere left to go lets go of it.
    const on = document.activeElement;
    const isOnMonth = on instanceof HTMLElement && on.dataset.month !== undefined;
    moved.current = part.current?.contains(on) === true && (isOnMonth || !hasMonths(year + by, by, limits));
    setAt(clamped(addMonths(at, by * 12), limits));
  };
  return (
    <div ref={part} className={classes(styles.year, into !== undefined && classes(styles.calendar, styles.single))}>
      <div className={styles.head}>
        <Turn by={-1} year={year} limits={limits} onTurn={turn} />
        <span className={typeLook("card", styles.name)} role="status">
          {year}
        </span>
        <Turn by={1} year={year} limits={limits} onTurn={turn} />
      </div>
      {/* The keys are each month's own; the grid hears them once for all twelve. */}
      <div role="grid" tabIndex={-1} aria-label={String(year)} className={styles.months} onKeyDown={onKeyDown}>
        {ROWS.map((row) => (
          <div key={row} role="row" className={styles.quarter}>
            {[1, 2, 3].map((along) => {
              const month = `${String(year)}-${String(row + along).padStart(2, "0")}`;
              return (
                <MonthCell
                  key={month}
                  month={month}
                  chosen={month === chosen}
                  current={month === today}
                  stop={month === at}
                  off={!within(month, limits)}
                  say={say}
                  onPick={props.onPick}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
