// The days a visit can be booked on, as a row of squares: one group of native radios, so one tab stop, and the arrow
// keys move between the days. A day with nothing open is drawn but cannot be chosen. The client app's booking sheet
// and the site's /book and invite pages draw it alike, in one look; the site compiles it with Preact
// (site/astro.config.ts), so it uses nothing Preact lacks.

import { useLayoutEffect, useRef } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./date-strip.module.css";

/**
 * A strip that scrolls brings the day chosen into view, as the sheet opens on a day offered a week in: centred, and only
 * where it is not wholly in view already, so a day tapped never moves under the finger.
 */
function useChosenInView(scrolls: boolean, chosen: string | null) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = strip.current;
    const day = row?.querySelector("input:checked")?.closest("label");
    if (!scrolls || row === null || day === null || day === undefined) return;
    const shown = row.getBoundingClientRect();
    const drawn = day.getBoundingClientRect();
    if (drawn.left >= shown.left && drawn.right <= shown.right) return;
    row.scrollLeft += drawn.left - shown.left - (shown.width - drawn.width) / 2;
  }, [scrolls, chosen]);
  return strip;
}

export interface StripDate {
  /** YYYY-MM-DD. */
  readonly date: string;
  /** "Mon". */
  readonly weekday: string;
  /** "14". */
  readonly number: string;
  /** What a screen reader hears for the day, its state included: "Monday 14 October, full". */
  readonly label: string;
  readonly open: boolean;
  /** A short mark beneath the number, as for a day with a window inside the notice. */
  readonly marked?: boolean;
  /** A word beneath the number, as how many starts are free: "4 free", "Full". */
  readonly note?: string | undefined;
}

export function DateStrip(props: {
  /** The radios' name, one per form. */
  readonly name: string;
  readonly days: readonly StripDate[];
  readonly chosen: string | null;
  /** The heading the group is named by; without one, a fieldset around the strip names it. */
  readonly labelledBy?: string;
  readonly onChoose: (date: string) => void;
  /** A row of fixed tiles that scrolls sideways, for more days than a week, as the client app's booking draws. */
  readonly scrolls?: boolean;
  /** The strip's place on its screen. */
  readonly className?: string | undefined;
}) {
  const strip = useChosenInView(props.scrolls === true, props.chosen);
  return (
    <div
      ref={strip}
      className={classes(styles.strip, props.scrolls === true && styles.scrolls, props.className)}
      role={props.labelledBy === undefined ? undefined : "radiogroup"}
      aria-labelledby={props.labelledBy}
    >
      {props.days.map((day) => (
        <label key={day.date} className={styles.day}>
          <input
            className={styles.radio}
            type="radio"
            name={props.name}
            checked={day.date === props.chosen}
            disabled={!day.open}
            aria-label={day.label}
            onChange={() => {
              props.onChoose(day.date);
            }}
          />
          <span className={typeLook("caption", styles.weekday)} aria-hidden="true">
            {day.weekday}
          </span>
          <span className={typeLook("section", styles.number)} aria-hidden="true">
            {day.number}
          </span>
          {day.marked === true && <span className={styles.mark} aria-hidden="true" />}
          {day.note !== undefined && (
            <span className={typeLook("caption", styles.note)} aria-hidden="true">
              {day.note}
            </span>
          )}
        </label>
      ))}
    </div>
  );
}
