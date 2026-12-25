// The date range and the time picker in their states: a filter's pill, a form's box, in a sheet as the phone apps open
// it, refused and out of use; a time with Now, the end of one, on the quarter hour, empty and refused.

import type { DayRange } from "@maneman/ui/calendar-days";
import { DateRange, DateRangeField } from "@maneman/ui/DateRange";
import { Field } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { TimePicker } from "@maneman/ui/TimePicker";
import { typeLook } from "@maneman/ui/type";
import { useState } from "react";
import { kit as words } from "../content/kit.ts";
import styles from "./kit.module.css";

const CHOSEN: DayRange = { from: "2026-10-05", to: "2026-10-14" };
const NONE: DayRange = { from: "", to: "" };

function Ranges() {
  const [range, setRange] = useState(CHOSEN);
  const [open, setOpen] = useState(NONE);
  return (
    <>
      <div className={styles.row}>
        <DateRange named label={words.between} any={words.any} range={range} onRange={setRange} />
        <DateRange named label={words.betweenAny} any={words.any} range={open} onRange={setOpen} />
        <DateRange sheet label={words.inSheet} range={range} onRange={setRange} />
      </div>
      <div className={form.fields}>
        <DateRangeField label={words.dates} range={range} onRange={setRange} />
        <DateRangeField label={words.datesRefused} error={words.error} range={open} onRange={setOpen} />
        <DateRangeField disabled label={words.datesOff} range={range} onRange={setRange} />
      </div>
    </>
  );
}

function Times() {
  const [time, setTime] = useState("09:20");
  const [end, setEnd] = useState("10:45");
  const [none, setNone] = useState("");
  const [hour, setHour] = useState("09:00");
  return (
    <div className={form.fields}>
      <Field label={words.time}>
        {(control) => <TimePicker {...control} label={words.time} now value={time} onTime={setTime} />}
      </Field>
      <Field label={words.timeEnd}>
        {(control) => <TimePicker {...control} label={words.timeEnd} start={time} value={end} onTime={setEnd} />}
      </Field>
      <Field label={words.timeQuarters}>
        {(control) => (
          <TimePicker {...control} label={words.timeQuarters} quarters earliest="05:00" value={hour} onTime={setHour} />
        )}
      </Field>
      <Field label={words.timeRefused} error={words.error}>
        {(control) => <TimePicker {...control} label={words.timeRefused} value={none} onTime={setNone} />}
      </Field>
      <Field label={words.timeOff}>
        {(control) => <TimePicker {...control} label={words.timeOff} disabled value={time} onTime={setTime} />}
      </Field>
    </div>
  );
}

export function PickersKit() {
  return (
    <section className={styles.section} aria-label={words.pickers}>
      <h2 className={typeLook("section", styles.sectionTitle)}>{words.pickers}</h2>
      <div className={styles.paper}>
        <Ranges />
        <Times />
      </div>
    </section>
  );
}
