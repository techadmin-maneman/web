// A period from one day to another, as the redesign's one range pill: "23 Aug to 21 Sep", each day written out over the
// phone's own calendar (./Field.tsx, DayInput), so a tap on either day opens it. Its styles sit with the boxes' it
// adjusts (./field.module.css).

import { DayInput } from "./Field.tsx";
import { RANGE_TO } from "./words.ts";
import styles from "./field.module.css";

export function DateRange(props: {
  /** What the period is, read out: "Payments between". */
  readonly label: string;
  readonly fromLabel: string;
  readonly toLabel: string;
  /** The two days, and each written as the app writes days ("23 Aug"). */
  readonly from: string;
  readonly to: string;
  readonly shownFrom: string;
  readonly shownTo: string;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly onFrom: (day: string) => void;
  readonly onTo: (day: string) => void;
  /** Either end may be left open, as a filter's: a day cleared in the picker is passed on as "". */
  readonly open?: boolean;
}) {
  return (
    <div role="group" aria-label={props.label} className={styles.days}>
      <DayInput
        className={props.from === "" ? styles.dayEmpty : undefined}
        aria-label={props.fromLabel}
        value={props.from}
        shown={props.shownFrom}
        min={props.min}
        max={props.to === "" ? props.max : props.to}
        onChange={(event) => {
          if (event.target.value !== "" || props.open === true) props.onFrom(event.target.value);
        }}
      />
      <span className={styles.daysDash} aria-hidden="true">
        {RANGE_TO}
      </span>
      <DayInput
        className={props.to === "" ? styles.dayEmpty : undefined}
        aria-label={props.toLabel}
        value={props.to}
        shown={props.shownTo}
        min={props.from === "" ? props.min : props.from}
        max={props.max}
        onChange={(event) => {
          if (event.target.value !== "" || props.open === true) props.onTo(event.target.value);
        }}
      />
    </div>
  );
}
