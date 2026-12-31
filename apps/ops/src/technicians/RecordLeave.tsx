// Leave recorded for a technician, in the drawer their Leave tab opens (./TechnicianLeave.tsx): whole days, or part of
// one day between two times, its kind, and a note.

import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DatePicker } from "@maneman/ui/DatePicker";
import { DateRangeField } from "@maneman/ui/DateRange";
import { Drawer } from "@maneman/ui/Drawer";
import { ChoiceGroup, Field, TextInput } from "@maneman/ui/Field";
import { RadioWithFields } from "@maneman/ui/RadioWithFields";
import { Refused } from "@maneman/ui/Refusal";
import { NONE } from "@maneman/ui/calendar-days";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import type { Failure } from "@maneman/web-kit/refusal";
import { useId, useState } from "react";
import type { TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { WAITING_FOR } from "../content/common.ts";
import { LeaveKindField, type LeaveKind } from "../lib/LeaveKind.tsx";
import { heardOfAdd, mayBeIn } from "../lib/may-be-in.ts";
import { TimeField } from "./TechnicianHours.tsx";
import shared from "./technicians.module.css";
import { techniciansApi } from "./technicians-api.ts";

const copy = technicians.leave;

interface Entry {
  readonly from: string;
  readonly to: string;
  readonly note: string;
  /** Away between two times of one day, rather than for whole days. */
  readonly partDay: boolean;
  readonly fromTime: string;
  readonly toTime: string;
  /** Its kind, as Frappe HR counts balances. */
  readonly kind: LeaveKind;
}

/** The one day part of which is taken, and the two times of it. */
function PartOfDay({
  entry,
  error,
  onChange,
}: {
  entry: Entry;
  error: string | null;
  onChange: (change: Partial<Entry>) => void;
}) {
  return (
    <div className={form.fields}>
      <Field className={form.field} label={copy.day} error={error}>
        {(control) => (
          <DatePicker
            ahead="nearest"
            {...control}
            label={copy.day}
            value={entry.from}
            onDay={(day) => {
              onChange({ from: day });
            }}
          />
        )}
      </Field>
      <TimeField
        className={form.field}
        label={copy.fromTime}
        value={entry.fromTime}
        onChange={(fromTime) => {
          onChange({ fromTime });
        }}
      />
      <TimeField
        className={form.field}
        label={copy.toTime}
        value={entry.toTime}
        start={entry.fromTime}
        onChange={(toTime) => {
          onChange({ toTime });
        }}
      />
    </div>
  );
}

/**
 * When the leave is: whole days, from one to another, or part of one day between two times, both ways in view and the one
 * not chosen at rest. Part of a day keeps the first day chosen and lets go of the last, which it cannot have; days
 * chosen again make it whole days.
 */
function LeaveWhen({
  entry,
  errorAt,
  onChange: setEntry,
}: {
  entry: Entry;
  errorAt: (box: "day" | "days") => string | null;
  onChange: (entry: Entry) => void;
}) {
  const name = useId();
  const first = useFocusOnMount<HTMLElement>();
  const partOfDay = (change: Partial<Entry>) => {
    setEntry({ ...entry, ...change, partDay: true, to: "" });
  };
  return (
    <ChoiceGroup legend={copy.howLong} legendLook="hidden">
      <RadioWithFields
        name={name}
        label={copy.wholeDays}
        chosen={!entry.partDay}
        onChoose={() => {
          setEntry({ ...entry, partDay: false });
        }}
      >
        <div
          className={form.fields}
          ref={(drawn) => {
            first.current = drawn?.querySelector<HTMLElement>("[data-period] button") ?? null;
          }}
        >
          <DateRangeField
            className={classes(form.field, form.wide)}
            presets={false}
            error={errorAt("days")}
            // Part of a day has no period: its day is in its own box.
            range={entry.partDay ? NONE : { from: entry.from, to: entry.to }}
            onRange={(days) => {
              setEntry({ ...entry, ...days, partDay: false });
            }}
          />
        </div>
      </RadioWithFields>
      <RadioWithFields
        name={name}
        label={copy.partDay}
        chosen={entry.partDay}
        onChoose={() => {
          partOfDay({});
        }}
      >
        <PartOfDay entry={entry} error={errorAt("day")} onChange={partOfDay} />
      </RadioWithFields>
    </ChoiceGroup>
  );
}

/** The leave as it is sent: part of a day has its one day alone. */
const asSent = (entry: Entry) => ({
  from: entry.from,
  to: entry.partDay ? entry.from : entry.to,
  note: entry.note.trim() === "" ? null : entry.note.trim(),
  times: entry.partDay ? { from: entry.fromTime, to: entry.toTime } : null,
  kind: entry.kind,
});

/** Whether the leave a write answered with is in the list, read again since; null where the list had no answer. */
export type Found = (id: string) => Promise<boolean | null>;

/** How long the drawer waits for that read once the leave is recorded. */
export const READ_WAITS_MS = 4000;

/** What the read found, or null where it has not come in that time: the list behind the drawer shows it once it does. */
function inTime(read: Promise<boolean | null>): Promise<boolean | null> {
  let late: number | undefined;
  const limit = new Promise<null>((resolve) => {
    late = window.setTimeout(() => {
      resolve(null);
    }, READ_WAITS_MS);
  });
  return Promise.race([read, limit]).finally(() => {
    window.clearTimeout(late);
  });
}

/** Leave recorded for a technician, in a drawer beside their page. */
export function RecordLeave({
  technician,
  find,
  onRecorded,
  onClose,
}: {
  technician: TechnicianSummary;
  /** Reads the list behind the drawer again. */
  find: Found;
  onRecorded: () => void;
  onClose: () => void;
}) {
  const [entry, setEntry] = useState<Entry>({
    from: "",
    to: "",
    note: "",
    partDay: false,
    fromTime: "14:00",
    toTime: "17:00",
    kind: "casual",
  });
  const [sending, once] = useOneAtATime();
  const [failed, setFailed] = useState<Failure | null>(null);
  const missing = useMissing({
    day: entry.partDay && entry.from === "" ? WAITING_FOR.day : null,
    days: !entry.partDay && (entry.from === "" || entry.to === "") ? WAITING_FOR.days : null,
  });

  const send = () =>
    once(async () => {
      setFailed(null);
      const leave = asSent(entry);
      const answer = heardOfAdd(await techniciansApi.recordLeave(technician.id, leave));
      if (!answer.ok) {
        setFailed(answer);
        // Not waited for: with no signal the drawer would be held until the read gave up too.
        if (mayBeIn(answer.code)) void find("");
        return;
      }
      // An answer kept from an earlier press may be of leave taken back since. One already ended is never listed.
      if ((await inTime(find(answer.body.id))) === false && leave.to >= todayInIndia(apiNow())) {
        setFailed({ code: "unconfirmed" });
        return;
      }
      onRecorded();
    });

  return (
    <Drawer title={copy.addLabel(technician.name)} busy={sending} onClose={onClose} onSubmit={missing.press(send)}>
      <LeaveWhen entry={entry} errorAt={missing.at} onChange={setEntry} />
      <div className={form.fields}>
        <LeaveKindField
          className={form.field}
          value={entry.kind}
          onChange={(kind) => {
            setEntry({ ...entry, kind });
          }}
        />
        <Field className={classes(form.field, form.wide)} label={copy.note}>
          {(control) => (
            <TextInput
              {...control}
              maxLength={200}
              value={entry.note}
              onChange={(event) => {
                setEntry({ ...entry, note: event.target.value });
              }}
            />
          )}
        </Field>
      </div>
      <Refused failed={failed} errors={copy.errors} className={shared.error} />
      <ActionBar cancel={<CancelButton disabled={sending} onClick={onClose} />}>
        <Button type="submit" variant="primary" busy={sending} busyLabel={copy.saving}>
          {copy.save}
        </Button>
      </ActionBar>
    </Drawer>
  );
}
