// A technician's Hours tab (docs/decisions/0210-booking-by-start-time.md): the days they work and their hours, changed
// where they read (docs/decisions/0212-editing-in-place.md), and the place their day starts from. Booking offers a start
// only inside their hours, and counts the drive to their first visit from that place. A technician with no week of their
// own works their city's hours every day.

import { AddressSearch } from "@maneman/ui/AddressSearch";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Checkbox, ChoiceGroup, Field, NumberInput, Radio, type FieldControl } from "@maneman/ui/Field";
import { RadioWithFields } from "@maneman/ui/RadioWithFields";
import { TimePicker } from "@maneman/ui/TimePicker";
import { errorText } from "@maneman/web-kit/refusal";
import { useId, useState } from "react";
import type { Technician } from "../api.ts";
import { EDITING } from "../content/common.ts";
import { technicians } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import form from "@maneman/ui/forms.module.css";
import styles from "./technician-hours.module.css";
import { techniciansApi } from "./technicians-api.ts";

const copy = technicians.hours;

type Day = Technician["hours"][number];

/** The week as ops read it, Monday first. */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

/** The earliest a working day may start. */
const EARLIEST = "05:00";

const nameOf = (weekday: number): string => copy.weekdays[weekday] ?? "";

/** The week in lines: each run of days with the same hours, then the days off. */
export function weekLines(days: readonly Day[]): string[] {
  if (days.length === 0) return [copy.city];
  const lines: string[] = [];
  let run: Day[] = [];
  const close = () => {
    const [first] = run;
    const last = run.at(-1);
    if (first !== undefined && last !== undefined) {
      const span = copy.run(nameOf(first.weekday), nameOf(last.weekday));
      lines.push(copy.line(span, first.starts, first.ends));
    }
    run = [];
  };
  for (const weekday of WEEK) {
    const day = days.find((each) => each.weekday === weekday);
    const previous = run.at(-1);
    if (
      day === undefined ||
      (previous !== undefined && (day.starts !== previous.starts || day.ends !== previous.ends))
    ) {
      close();
    }
    if (day !== undefined) run.push(day);
  }
  close();
  const off = WEEK.filter((weekday) => !days.some((day) => day.weekday === weekday));
  if (off.length > 0) lines.push(copy.off(off.map(nameOf).join(", ")));
  return lines;
}

/** A week as it is changed: the days worked and their hours, or the city's hours every day. */
interface Week {
  readonly city: boolean;
  readonly worked: readonly number[];
  readonly starts: string;
  readonly ends: string;
}

const weekOf = (hours: readonly Day[]): Week => ({
  city: hours.length === 0,
  worked: hours.length === 0 ? [...WEEK] : hours.map((day) => day.weekday),
  starts: hours[0]?.starts ?? "09:00",
  ends: hours[0]?.ends ?? "20:00",
});

type Refusal = Pick<FieldControl, "aria-describedby" | "aria-invalid">;
/** What of a week was refused: that no day is worked, or when they end. */
type WeekBox = "days" | "ends";

/**
 * The week's two ways, every box in view: the city's hours, or their own week, its days and when they start and end,
 * at rest while the city's are chosen. A day or a time changed chooses their own week; the city's chosen again keeps
 * what was typed, for a change of mind.
 */
function WeekBoxes(props: {
  readonly week: Week;
  readonly onWeek: (week: Week) => void;
  readonly refusedIn: (box: WeekBox) => Refusal | undefined;
}) {
  const { week, onWeek, refusedIn } = props;
  const name = useId();
  const own = (change: Partial<Week>) => {
    onWeek({ ...week, ...change, city: false });
  };
  const toggle = (weekday: number) => {
    own({
      worked: week.worked.includes(weekday)
        ? week.worked.filter((each) => each !== weekday)
        : [...week.worked, weekday],
    });
  };
  return (
    <ChoiceGroup legend={copy.title} legendLook="hidden" className={styles.form}>
      <Radio
        name={name}
        label={copy.useCity}
        checked={week.city}
        onChange={() => {
          onWeek({ ...week, city: true });
        }}
      />
      <RadioWithFields
        name={name}
        label={copy.ownWeek}
        chosen={!week.city}
        className={week.city ? styles.off : undefined}
        onChoose={() => {
          own({});
        }}
      >
        <span className={styles.days} role="group" aria-label={copy.worksOn} {...refusedIn("days")}>
          {WEEK.map((weekday) => (
            <Checkbox
              key={weekday}
              label={nameOf(weekday)}
              checked={week.worked.includes(weekday)}
              onChange={() => {
                toggle(weekday);
              }}
            />
          ))}
        </span>
        <span className={form.fields}>
          <TimeField
            label={copy.starts}
            value={week.starts}
            onChange={(starts) => {
              own({ starts });
            }}
          />
          <TimeField
            label={copy.ends}
            value={week.ends}
            start={week.starts}
            refusal={refusedIn("ends")}
            onChange={(ends) => {
              own({ ends });
            }}
          />
        </span>
      </RadioWithFields>
    </ChoiceGroup>
  );
}

/** The technician's week, changed where it reads. */
function WeekRow(props: { technician: Technician; mayChange: boolean; onChange: () => Promise<void> }) {
  const { technician } = props;
  const { hours } = technician;
  const [wrong, setWrong] = useState<WeekBox>("days");
  const send = async (days: Parameters<typeof techniciansApi.setHours>[1]) => {
    const answer = await techniciansApi.setHours(technician.id, days);
    if (!answer.ok) return errorText(copy.errors, answer);
    await props.onChange();
    return null;
  };
  return (
    <EditableRow<Week>
      label={copy.title}
      words={EDITING}
      mayChange={props.mayChange}
      value={
        <span className={styles.lines}>
          {weekLines(technician.hours).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      }
      start={() => weekOf(technician.hours)}
      save={async (week) => {
        const noDays = !week.city && week.worked.length === 0;
        setWrong(noDays ? "days" : "ends");
        if (noDays) return copy.errors.no_days;
        if (!week.city && week.ends <= week.starts) return copy.errors.ends;
        return send(week.city ? [] : week.worked.map((weekday) => ({ weekday, starts: week.starts, ends: week.ends })));
      }}
      // With no day off before, payroll keeps the new one, and putting it back raises a task.
      undo={
        hours.length !== 0 &&
        hours.length !== WEEK.length &&
        (() => () => send(hours.map(({ weekday, starts, ends }) => ({ weekday, starts, ends }))))
      }
      rereads
    >
      {({ id, ...refusal }, week, setWeek) => (
        <span id={id} className={styles.editor} role="group" aria-describedby={refusal["aria-describedby"]}>
          <WeekBoxes
            week={week}
            onWeek={setWeek}
            refusedIn={(box) => (box === wrong && refusal["aria-invalid"] === true ? refusal : undefined)}
          />
        </span>
      )}
    </EditableRow>
  );
}

/** Their reach in words: their own, or everyone's with how far it is once the roster says. */
function reachWords(own: number | null, everyone: number | null): string {
  if (own !== null) return copy.reachValue(own);
  return everyone === null ? copy.businessReach : copy.reachValue(everyone);
}

/** How far they go from home, their own or the business's, changed where it reads (docs/decisions/0289-who-takes-a-visit.md). */
function ReachRow(props: {
  technician: Technician;
  everyone: number | null;
  mayChange: boolean;
  onChange: () => Promise<void>;
}) {
  const { technician, everyone } = props;
  const value = reachWords(technician.radius_km, everyone);
  return (
    <EditableRow<string>
      label={copy.reach}
      note={technician.radius_km === null ? copy.notes.everyone : copy.notes.own}
      words={EDITING}
      mayChange={props.mayChange}
      value={value}
      unit={copy.reachUnit}
      start={() => (technician.radius_km === null ? "" : String(technician.radius_km))}
      save={async (typed) => {
        const km = typed.trim() === "" ? null : Number(typed);
        if (km !== null && (!Number.isInteger(km) || km < 1 || km > 60)) return copy.errors.reach;
        const answer = await techniciansApi.setRadius(technician.id, km);
        if (!answer.ok) return errorText(copy.errors, answer);
        await props.onChange();
        return null;
      }}
      rereads
    >
      {(control, typed, setTyped) => (
        <NumberInput
          {...control}
          width="area"
          inputMode="numeric"
          min={1}
          max={60}
          placeholder={everyone === null ? undefined : String(everyone)}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
      )}
    </EditableRow>
  );
}

/** One end of the hours worked, on the quarter hour as the API keeps them. */
export function TimeField(props: {
  label: string;
  value: string;
  /** For the end, the hour it starts. */
  start?: string;
  /** Why it was refused, where a step of several boxes says it beneath them all. */
  refusal?: Refusal | undefined;
  onChange: (time: string) => void;
  className?: string | undefined;
}) {
  return (
    <Field label={props.label} className={props.className}>
      {(control) => (
        <TimePicker
          {...control}
          {...props.refusal}
          label={props.label}
          quarters
          earliest={EARLIEST}
          start={props.start}
          value={props.value}
          onTime={props.onChange}
        />
      )}
    </Field>
  );
}

/** Where their day starts, searched for by name: the place chosen fills the box, and Save sends it. */
function HomeRow(props: { technician: Technician; mayChange: boolean; onChange: () => Promise<void> }) {
  const { technician } = props;
  return (
    <EditableRow<{ readonly typed: string; readonly place: string | null; readonly session: string }>
      label={copy.home}
      words={EDITING}
      mayChange={props.mayChange}
      value={technician.home?.label ?? copy.noHome}
      start={() => ({ typed: "", place: null, session: crypto.randomUUID() })}
      save={async ({ place, session }) => {
        if (place === null) return copy.errors.place;
        const answer = await techniciansApi.setHome(technician.id, place, session);
        if (!answer.ok) return errorText(copy.errors, answer);
        await props.onChange();
        return null;
      }}
      // The old one is kept by its words alone, with no place to send.
      undo={false}
      rereads
      tall
    >
      {(control, draft, setDraft) => (
        <AddressSearch
          className={styles.search}
          value={draft.typed}
          search={async (query) => {
            const answer = await techniciansApi.homeSuggestions(technician.id, query, draft.session);
            return answer.ok ? { ok: true, suggestions: answer.body.suggestions } : { ok: false };
          }}
          onType={(typed) => {
            setDraft({ ...draft, typed, place: null });
          }}
          onChoose={(chosen) => {
            setDraft({ ...draft, typed: chosen.primary, place: chosen.place_id });
          }}
          words={{ ...copy.search, hint: null }}
          error={control["aria-invalid"] === true ? "" : null}
          describedBy={control["aria-describedby"]}
        />
      )}
    </EditableRow>
  );
}

export function Hours({
  technician,
  everyone = null,
  onChange,
}: {
  technician: Technician;
  /** Everyone's reach from Settings, which the roster carries; null where it is not known. */
  everyone?: number | null;
  onChange: () => Promise<void>;
}) {
  const access = useAccess();
  return (
    <section className={styles.part} aria-label={copy.title}>
      <WeekRow
        technician={technician}
        mayChange={access.mayCall("POST /api/technicians/{id}/hours")}
        onChange={onChange}
      />
      <ReachRow
        technician={technician}
        everyone={everyone}
        mayChange={access.mayCall("POST /api/technicians/{id}/reach")}
        onChange={onChange}
      />
      <HomeRow
        technician={technician}
        mayChange={access.mayCall("POST /api/technicians/{id}/home")}
        onChange={onChange}
      />
    </section>
  );
}
