// The library page's days and times (./LibraryPage.tsx).

import type { DayRange } from "../calendar-days.ts";
import { DatePicker } from "../DatePicker.tsx";
import { DateRange, DateRangeField } from "../DateRange.tsx";
import { DateStrip } from "../DateStrip.tsx";
import { Field } from "../Field.tsx";
import { TimeChoice } from "../TimeChoice.tsx";
import { TimePicker } from "../TimePicker.tsx";
import styles from "./library-page.module.css";
import { Kept, named, opening, over, PressedOpen, reached, shown, touched, type Sample } from "./sample.tsx";
import { DAYS, FIELDS, SAID, STATES } from "./words.ts";

const CHOSEN: DayRange = { from: "2026-12-01", to: "2026-12-23" };
const NONE: DayRange = { from: "", to: "" };
const TODAY: DayRange = { from: "2026-12-23", to: "2026-12-23" };
const AHEAD: DayRange = { from: "2026-12-28", to: "2026-12-30" };

const period = (start: DayRange) => (
  <Kept start={start}>
    {(range, keep) => <DateRange named label={DAYS.period} any={DAYS.any} range={range} onRange={keep} />}
  </Kept>
);

/** Days that are always chosen, opened in a sheet whatever the window: the technician app's leave. */
const periodInSheet = (
  <Kept start={AHEAD}>
    {(range, keep) => (
      <DateRangeField sheet whole label={DAYS.period} min={TODAY.from} range={range} cleared={TODAY} onRange={keep} />
    )}
  </Kept>
);

const periodField = (props: { start: DayRange; error?: string; off?: boolean }) => (
  <Kept start={props.start}>
    {(range, keep) => (
      <DateRangeField
        label={DAYS.period}
        error={props.error}
        disabled={props.off ?? false}
        range={range}
        onRange={keep}
      />
    )}
  </Kept>
);

const day = (props: { start: string; error?: string; off?: boolean; month?: boolean; sheet?: boolean }) => (
  <Kept start={props.start}>
    {(value, keep) => (
      <Field label={FIELDS.day} error={props.error}>
        {(control) => (
          <DatePicker
            {...control}
            label={FIELDS.day}
            month={props.month ?? false}
            sheet={props.sheet ?? false}
            disabled={props.off}
            value={value}
            onDay={keep}
          />
        )}
      </Field>
    )}
  </Kept>
);

const dayPill = () => (
  <div className={styles.row}>
    <Kept start={AHEAD.from}>{(value, keep) => <DatePicker pill label={FIELDS.day} value={value} onDay={keep} />}</Kept>
  </div>
);

const time = (props: { start: string; error?: string; off?: boolean }) => (
  <Kept start={props.start}>
    {(value, keep) => (
      <Field label={DAYS.start} error={props.error}>
        {(control) => (
          <TimePicker {...control} now label={DAYS.start} disabled={props.off ?? false} value={value} onTime={keep} />
        )}
      </Field>
    )}
  </Kept>
);

const strip = (name: string, start: string | null) => (
  <Kept<string | null> start={start}>
    {(day, keep) => <DateStrip name={name} days={DAYS.strip} chosen={day} onChoose={keep} />}
  </Kept>
);

const times = (name: string) => (
  <Kept<string | null> start="1000">
    {(chosen, keep) => (
      <TimeChoice
        name={name}
        periods={[
          { name: DAYS.morning, times: DAYS.times },
          { name: DAYS.afternoon, times: DAYS.laterTimes },
        ]}
        chosen={chosen}
        fullWord={DAYS.full}
        takenWord={DAYS.taken}
        onChoose={keep}
      />
    )}
  </Kept>
);

export const days: readonly Sample[] = [
  ...shown("DateRange", [
    ...touched(() => period(NONE)),
    [STATES.chosen, () => period(CHOSEN)],
    ...named("Its cross", [over(() => period(CHOSEN), 1), reached(() => period(CHOSEN), 1)]),
  ]),
  opening("DateRange", STATES.open, "period", () => <PressedOpen>{period(CHOSEN)}</PressedOpen>),
  opening("DateRange", "Open on the year’s months", "period-year", () => (
    <PressedOpen then="[data-names]">{period(CHOSEN)}</PressedOpen>
  )),
  ...shown("DateRangeField", [
    [STATES.rest, () => periodField({ start: CHOSEN })],
    over(() => periodField({ start: CHOSEN })),
    reached(() => periodField({ start: CHOSEN })),
    [STATES.empty, () => periodField({ start: NONE })],
    [STATES.wrong, () => periodField({ start: NONE, error: DAYS.missed })],
    [STATES.off, () => periodField({ start: CHOSEN, off: true })],
    ["Always chosen", () => periodInSheet],
  ]),
  opening("DateRangeField", "Open in a sheet", "period-sheet", () => <PressedOpen>{periodInSheet}</PressedOpen>),
  ...shown("DatePicker", [
    [STATES.rest, () => day({ start: AHEAD.from })],
    over(() => day({ start: AHEAD.from })),
    reached(() => day({ start: AHEAD.from })),
    [STATES.empty, () => day({ start: "" })],
    [STATES.wrong, () => day({ start: "", error: DAYS.missed })],
    [STATES.off, () => day({ start: AHEAD.from, off: true })],
    ["As a pill", dayPill],
    ...named("As a pill", [reached(dayPill)]),
    ["A month", () => day({ start: "2026-12", month: true })],
  ]),
  opening("DatePicker", STATES.open, "day", () => <PressedOpen>{day({ start: AHEAD.from })}</PressedOpen>),
  opening("DatePicker", "Open in a sheet", "day-sheet", () => (
    <PressedOpen>{day({ start: AHEAD.from, sheet: true })}</PressedOpen>
  )),
  opening("DatePicker", "A month, open", "month", () => (
    <PressedOpen>{day({ start: "2026-12", month: true })}</PressedOpen>
  )),
  ...shown("DateStrip", [
    [STATES.chosen, () => strip("library-days", "2026-12-26")],
    [STATES.empty, () => strip("library-days-none", null)],
    // The first day is full.
    reached(() => strip("library-days-reached", null), 1),
  ]),
  ...shown("TimeChoice", [
    [STATES.chosen, () => times("library-times")],
    reached(() => times("library-times-reached")),
  ]),
  ...shown("TimePicker", [
    [STATES.rest, () => time({ start: "10:30" })],
    over(() => time({ start: "10:30" })),
    reached(() => time({ start: "10:30" })),
    [STATES.empty, () => time({ start: "" })],
    [STATES.wrong, () => time({ start: "", error: SAID.choose })],
    [STATES.off, () => time({ start: "10:30", off: true })],
  ]),
  opening("TimePicker", STATES.open, "time", () => <PressedOpen>{time({ start: "10:30" })}</PressedOpen>),
];
