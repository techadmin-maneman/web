// A technician's Leave tab: their leave still to end, each period with the jobs still booked on its days, and the form
// that records more. Its days are refused to self-serve booking and to the dispatch board alike, which is why the
// form says so before it is sent. Leave moves none of the jobs already booked: each waits on the Tasks board until
// ops move it, and "Show on board" opens the board on that job's week, with their row in view and the job's drawer open.

import { VERBS } from "@maneman/brand/action-icons";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { dayTime, plainDay } from "@maneman/web-kit/plain-date";
import { classes } from "@maneman/ui/classes";
import { Toast } from "@maneman/ui/Toast";
import { CancelButton } from "@maneman/ui/CancelButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NONE } from "@maneman/ui/calendar-days";
import { DateRangeField } from "@maneman/ui/DateRange";
import { DatePicker } from "@maneman/ui/DatePicker";
import { ChoiceGroup, Field, TextInput } from "@maneman/ui/Field";
import { RadioWithFields } from "@maneman/ui/RadioWithFields";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { indiaDate } from "@maneman/web-kit/dates";
import { useCallback, useId, useState } from "react";
import { type JobOnLeave, type StandingLeave, type TechnicianSummary } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { technicians } from "../content.ts";
import { WAITING_FOR } from "../content/common.ts";
import { useAccess } from "../lib/access.ts";
import { dispatchPath } from "../route.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { typeLook } from "@maneman/ui/type";
import shared from "./technicians.module.css";
import styles from "./technician-leave.module.css";
import form from "@maneman/ui/forms.module.css";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { sayKept } from "@maneman/ui/one-undo";
import { SAID } from "@maneman/ui/words";
import { undoOf } from "../lib/put-back.ts";
import { techniciansApi } from "./technicians-api.ts";
import { TimeField } from "./TechnicianHours.tsx";
import { LeaveKindField, type LeaveKind } from "../lib/LeaveKind.tsx";

const copy = technicians.leave;

/** "19 Sep 2026 to 23 Sep 2026", one date on its own, or one date and the hours of it away. */
const periodOf = (leave: StandingLeave) =>
  leave.from_time !== null && leave.to_time !== null
    ? copy.hours(plainDay(leave.from), leave.from_time, leave.to_time)
    : copy.period(leave.from, leave.to);

/** Why it was refused, in the console's words; nothing changed either way. */
function refusal(code: string): string {
  const errors: Readonly<Record<string, string | undefined>> = copy.errors;
  return errors[code] ?? copy.errors.unknown;
}

function StrandedJob({ job, technician }: { job: JobOnLeave; technician: TechnicianSummary }) {
  const words = copy.stranded;
  const when = dayTime(job.starts_at);
  const client = job.client ?? words.noClient;
  const onBoard = dispatchPath({ from: indiaDate(job.starts_at), find: technician.name, visit: job.appointment_id });
  return (
    <li className={typeLook("secondary", styles.jobRow)}>
      <span>{words.job(when, client)}</span>
      <OpsLink
        className={textLinkLook({ className: typeLook("secondary") })}
        to={onBoard}
        label={words.showLabel(when, client)}
      >
        {words.show}
      </OpsLink>
    </li>
  );
}

/** The jobs still booked on a period's days, behind the amber rule the console gives what needs doing. */
function Stranded({ jobs, technician }: { jobs: readonly JobOnLeave[]; technician: TechnicianSummary }) {
  return (
    <div className={shared.stranded}>
      <p className={typeLook("secondary", shared.strandedTitle)}>{copy.stranded.title(jobs.length)}</p>
      <ul className={shared.leaveList}>
        {jobs.map((job) => (
          <StrandedJob key={job.appointment_id} job={job} technician={technician} />
        ))}
      </ul>
    </div>
  );
}

function Period({
  leave,
  technician,
  onTakenBack,
}: {
  leave: StandingLeave;
  technician: TechnicianSummary;
  onTakenBack: () => Promise<void>;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const mayTakeBack = useAccess().mayCall("POST /api/technicians/{id}/leave/{leave}/cancel");
  const period = periodOf(leave);

  const takeBack = () =>
    once(async () => {
      setFailed(null);
      const gone = sayKept(period, SAID.removed);
      const answer = await techniciansApi.cancelLeave(technician.id, leave.id);
      if (!answer.ok) {
        setFailed(refusal(answer.code));
        return;
      }
      gone(
        undoOf(
          () => techniciansApi.restoreLeave(technician.id, leave.id),
          () => techniciansApi.standingLeave(technician.id),
          (read) => read.leave.some(({ id }) => id === leave.id),
        ),
      );
      await onTakenBack();
    });

  return (
    <li className={styles.period}>
      <div className={shared.leaveRow}>
        <span className={typeLook("body", styles.leavePeriod)}>{period}</span>
        {leave.note !== null && <span className={typeLook("secondary", styles.leaveNote)}>{leave.note}</span>}
        {mayTakeBack && (
          <Button
            words
            variant="secondary"
            size="small"
            className={shared.quiet}
            busy={busy}
            aria-label={copy.takeLabel(period, technician.name)}
            onClick={() => void takeBack()}
          >
            {copy.take}
          </Button>
        )}
      </div>
      <RefusedPress row={period} said={failed} again={() => void takeBack()} />
      {leave.jobs.length > 0 && <Stranded jobs={leave.jobs} technician={technician} />}
    </li>
  );
}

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
        <div className={form.fields}>
          <DateRangeField
            className={classes(form.field, styles.leaveDates)}
            presets={false}
            error={errorAt("days")}
            // The form opens where the button that asked for it stood, so the keyboard goes to its first field.
            autoFocus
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
        <div className={form.fields}>
          <Field className={form.field} label={copy.day} error={errorAt("day")}>
            {(control) => (
              <DatePicker
                ahead="nearest"
                {...control}
                label={copy.day}
                value={entry.from}
                onDay={(day) => {
                  partOfDay({ from: day });
                }}
              />
            )}
          </Field>
          <TimeField
            className={form.field}
            label={copy.fromTime}
            value={entry.fromTime}
            onChange={(fromTime) => {
              partOfDay({ fromTime });
            }}
          />
          <TimeField
            className={form.field}
            label={copy.toTime}
            value={entry.toTime}
            start={entry.fromTime}
            onChange={(toTime) => {
              partOfDay({ toTime });
            }}
          />
        </div>
      </RadioWithFields>
    </ChoiceGroup>
  );
}

/** Record, and Cancel. */
function LeaveActions({ sending, onCancel }: { sending: boolean; onCancel: () => void }) {
  return (
    <ActionBar cancel={<CancelButton disabled={sending} onClick={onCancel} />}>
      <Button type="submit" variant="primary" busy={sending} busyLabel={copy.saving}>
        {copy.save}
      </Button>
    </ActionBar>
  );
}

function LeaveForm({
  technician,
  onRecorded,
  onCancel,
}: {
  technician: TechnicianSummary;
  onRecorded: () => Promise<void>;
  onCancel: () => void;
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
  const [failed, setFailed] = useState<string | null>(null);
  const missing = useMissing({
    day: entry.partDay && entry.from === "" ? WAITING_FOR.day : null,
    days: !entry.partDay && (entry.from === "" || entry.to === "") ? WAITING_FOR.days : null,
  });

  const send = () =>
    once(async () => {
      setFailed(null);
      const note = entry.note.trim();
      const answer = await techniciansApi.recordLeave(technician.id, {
        from: entry.from,
        to: entry.partDay ? entry.from : entry.to,
        note: note === "" ? null : note,
        times: entry.partDay ? { from: entry.fromTime, to: entry.toTime } : null,
        kind: entry.kind,
      });
      if (!answer.ok) {
        setFailed(refusal(answer.code));
        return;
      }
      await onRecorded();
    });

  return (
    <form className={shared.leaveForm} onSubmit={missing.press(send)}>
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
      {failed !== null && <Refusal className={shared.error} said={failed} />}
      <LeaveActions sending={sending} onCancel={onCancel} />
    </form>
  );
}

/** Read when the tab opens and again after every change, since the dispatch board reads the same rows. */
export function Leave({ technician }: { technician: TechnicianSummary }) {
  const load = useCallback(() => techniciansApi.standingLeave(technician.id), [technician.id]);
  const [loaded, retry, , reread] = useLoad(load);
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const mayRecord = useAccess().mayCall("POST /api/technicians/{id}/leave");

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;

  const { leave } = loaded.value;

  const add =
    !recording && mayRecord ? (
      <Button
        icon={VERBS.leave}
        variant="secondary"
        size="small"
        className={shared.quiet}
        aria-label={copy.addLabel(technician.name)}
        onClick={() => {
          setRecorded(false);
          setRecording(true);
        }}
      >
        {copy.add}
      </Button>
    ) : null;
  return (
    <>
      {leave.length === 0 ? (
        <EmptyState look="panel" line={copy.none} action={add} />
      ) : (
        <ul className={shared.leaveList}>
          {leave.map((period) => (
            <Period key={period.id} leave={period} technician={technician} onTakenBack={reread} />
          ))}
        </ul>
      )}
      {recorded && <Toast>{copy.recorded}</Toast>}
      {leave.length > 0 && add !== null && <div className={shared.actions}>{add}</div>}
      {recording && (
        <LeaveForm
          technician={technician}
          onRecorded={async () => {
            await reread();
            setRecording(false);
            setRecorded(true);
          }}
          onCancel={() => {
            setRecording(false);
          }}
        />
      )}
    </>
  );
}
