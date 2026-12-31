// Schedule (docs/prompts/tech-redesign.md, "Schedule"): today and the six days after it as a strip, each with how many
// jobs; the day chosen down the hours, from 8:00 am to 8:00 pm or wider where a job lies outside them, each job a block as
// long as it lasts with the drive before it hatched, and the minute it is now on today. A job today, or one whose card
// has opened, opens its card; a later one still locked, its preview. With no signal, today's and tomorrow's lists come
// from the phone, and a day neither has says so. A step back shows the seven days before, and so on back; a step on
// comes back to this week, and no further (./past-week.ts).

import { DateStrip, type StripDate } from "@maneman/ui/DateStrip";
import { type DayBlock, DayColumn } from "@maneman/ui/DayColumn";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { classes } from "@maneman/ui/classes";
import { IconButton } from "@maneman/ui/IconButton";
import { GLYPHS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { useLoad } from "@maneman/ui/useLoad";
import { addDays, clockAt, indiaTimeOf, minutesBetween, weekdayName } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useCallback, useId, useRef } from "react";
import { api, type JobSummary, type PastJob } from "../api.ts";
import frame from "../frame/frame.module.css";
import { Failed, Loading } from "../frame/States.tsx";
import { SyncLabel } from "../frame/SyncLabel.tsx";
import { job as jobCopy, reference, schedule as copy } from "../content.ts";
import { sayNow } from "../lang/index.ts";
import { kindName } from "../lib/kind.ts";
import { rowState } from "../lib/progress.ts";
import { closedAs } from "../lib/today.ts";
import { useStill } from "../lib/still.ts";
import { useNames, useRefused } from "../lib/useDay.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { useRefreshTick } from "../lib/useRefreshTick.ts";
import { useScreen } from "../lib/useScreen.ts";
import { wayTo } from "../lib/navigate.ts";
import { apiDate, todayInIndia } from "../lib/when.ts";
import { daysFromTo } from "../lib/written.ts";
import { redirect } from "../route.ts";
import { useSession } from "../session.ts";
import { keptDay, keptDaySettled } from "../store/jobs.ts";
import type { Queued } from "../store/outbox.ts";
import { notRefused } from "../store/refused.ts";
import { driveBlock } from "./drive-block.tsx";
import { pastBlocksOf, readPast, weekStartOf } from "./past-week.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./schedule.module.css";

/** The days the strip shows, today's included. */
const SCHEDULE_DAYS = 7;
/** The hours drawn at the least, which a job outside them widens. */
const FIRST_HOUR = 8 * 60;
const LAST_HOUR = 20 * 60;

interface DayAhead {
  readonly past: false;
  readonly date: string;
  /** Null for a day that would not load and that the phone does not keep. */
  readonly jobs: readonly JobSummary[] | null;
  /** The failed call's reference, for a day that would not load; null when the API never answered. */
  readonly requestId: string | null;
  /** False while the day's visits may still be given out the evening before; true for a day the phone kept. */
  readonly settled: boolean;
}

/** A day of a past week, its jobs opening nothing. */
interface DayPast {
  readonly past: true;
  readonly date: string;
  readonly jobs: readonly PastJob[];
}

type Day = DayAhead | DayPast;

/** A past week's days, from its first. */
async function readPastWeek(from: string) {
  const answer = await readPast(from);
  if (!answer.ok) return answer;
  return { ok: true as const, body: answer.body.map((day): Day => ({ past: true, ...day })) };
}

/**
 * Each day of the strip with its jobs. A day that will not load is read from the phone where it keeps that day, as it
 * keeps today's and tomorrow's (../lib/useDay.ts), this screen's own last read of it first, which is the newer while it
 * is open; the week fails only where no day can be shown. `known` keeps each day as last read, so a read again with no
 * signal leaves what showed.
 */
async function readWeek(today: string, known: Map<string, Pick<DayAhead, "jobs" | "settled">>) {
  const dates = Array.from({ length: SCHEDULE_DAYS }, (_, at) => addDays(today, at));
  const answers = await Promise.all(dates.map((date) => api.jobs(date)));
  const days = await Promise.all(
    dates.map(async (date, at): Promise<Day> => {
      const answer = answers[at];
      if (answer?.ok === true) {
        known.set(date, { jobs: answer.body.jobs, settled: answer.body.settled });
        return { past: false, date, jobs: answer.body.jobs, requestId: null, settled: answer.body.settled };
      }
      const requestId = answer === undefined ? null : answer.requestId;
      const kept = await keptDay(date).catch(() => null);
      const settled = kept === null ? true : await keptDaySettled(date).catch(() => true);
      return { past: false, date, jobs: kept, settled, ...known.get(date), requestId };
    }),
  );
  const failed = answers.find((answer) => !answer.ok);
  if (failed !== undefined && days.every((day) => day.jobs === null)) return failed;
  return { ok: true as const, body: days };
}

/** Minutes after midnight on India's clock. */
const minuteOf = (instant: string): number => {
  const [hours = 0, minutes = 0] = indiaTimeOf(instant).split(":").map(Number);
  return hours * 60 + minutes;
};

/** A slot's length, for a job whose own the list does not give. */
const SLOT_MINUTES = 30;

/** How long a job is booked for. */
export const lengthOf = (job: JobSummary): number =>
  job.minutes ?? (job.ends_at === null ? SLOT_MINUTES : minutesBetween(job.starts_at, job.ends_at));

const joined = (...parts: readonly (string | null)[]) =>
  parts.filter((part) => part !== null && part !== "").join(" · ");

/** A block's line beneath its title: how a job closed, or its visit and area; a locked one's area and length. */
function metaOf(job: JobSummary, opens: boolean, closed: boolean, queued: readonly Queued[]): string {
  if (closed) return closedAs(job, queued, undefined);
  return opens ? joined(kindName(job), job.sector) : joined(job.sector, jobCopy.minutes(lengthOf(job)));
}

/** A day's heading: today's said as such, "Today, Thu 12 Nov"; any other plainly, "Fri 13 Nov". */
function dayTitle(date: string, today: string): string {
  const weekday = weekdayName(date).slice(0, 3);
  if (date === today) return copy.today(weekday, plainDate(date));
  return copy.day(weekday, plainDate(date));
}

/** A day's jobs as blocks: one whose card has opened by the client's name, a locked one by the visit, as previews. */
function blocksOf(day: DayAhead, today: boolean, names: ReadonlyMap<string, string>, queued: readonly Queued[]) {
  return (day.jobs ?? []).flatMap((job): DayBlock[] => {
    const start = minuteOf(job.starts_at);
    const opens = today || job.unlocked;
    const closed = today && rowState(job, queued, undefined) === "closed";
    const visit: DayBlock = {
      key: job.id,
      start,
      minutes: lengthOf(job),
      look: closed ? "done" : "visit",
      title: opens ? (names.get(job.id) ?? job.client_name ?? kindName(job)) : kindName(job),
      meta: metaOf(job, opens, closed, queued),
      to: opens ? `/jobs/${job.id}` : `/week/${day.date}/${job.id}`,
    };
    if (job.drive_minutes === null) return [visit];
    const drive = driveBlock({
      jobId: job.id,
      start,
      minutes: job.drive_minutes,
      leaveBy: closed ? null : job.leave_by,
      way: closed || job.address === null ? null : wayTo(job.address),
    });
    return [drive, visit];
  });
}

/** The hours to draw: 8:00 am to 8:00 pm, widened to the whole hours around any block outside them, within the day. */
function hoursOf(blocks: readonly DayBlock[]): { readonly from: number; readonly to: number } {
  const first = Math.min(FIRST_HOUR, ...blocks.map((block) => block.start));
  const last = Math.max(LAST_HOUR, ...blocks.map((block) => block.start + block.minutes));
  return { from: Math.max(0, Math.floor(first / 60) * 60), to: Math.min(24 * 60, Math.ceil(last / 60) * 60) };
}

const hourWords = (minute: number) =>
  clockAt(`${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`);

/** A day's count beneath its date: how many jobs, a dash for none, and nothing for a day that would not load. */
function noteOf(day: Day): string | undefined {
  if (day.jobs === null) return undefined;
  return day.jobs.length === 0 ? copy.noJobs : String(day.jobs.length);
}

const stripDay = (day: Day): StripDate => ({
  date: day.date,
  weekday: sayNow(weekdayName(day.date).slice(0, 3)),
  number: String(Number(day.date.slice(8, 10))),
  label: day.past
    ? copy.pastDayLabel(weekdayName(day.date), plainDate(day.date), day.jobs.length)
    : copy.dayLabel(weekdayName(day.date), plainDate(day.date), day.jobs?.length ?? null, day.settled),
  open: true,
  note: noteOf(day),
});

/** Under a day's title: how many jobs, or none; and, before the evening that gives its visits out, so far. */
function daySub(day: Day, jobs: number): string {
  if (day.past) return jobs === 0 ? copy.noneThen : copy.jobs(jobs);
  if (jobs === 0) return day.settled ? copy.nothing : copy.comeEveningBefore;
  return day.settled ? copy.jobs(jobs) : copy.jobsSoFar(jobs);
}

/** A day that would not load; with a network, Try again too. */
function DayFailed({ day, onRetry }: { readonly day: DayAhead; readonly onRetry: () => void }) {
  const { noNetwork } = useSession();
  if (noNetwork) return <p className={typeLook("secondary", styles.daySub)}>{copy.dayFailed}</p>;
  return (
    <div className={typeLook("secondary", classes(styles.daySub, styles.unread))} role="alert">
      <p className={styles.dayFailed}>{copy.dayFailed}</p>
      <Button variant="secondary" size="small" onClick={onRetry}>
        {copy.retry}
      </Button>
      {day.requestId !== null && <ErrorRef requestId={day.requestId} words={reference} />}
    </div>
  );
}

function DayView(props: {
  readonly day: Day;
  readonly today: string;
  readonly stripId: string;
  /** The phone's writes on their way, and the clients' names it holds. */
  readonly events: readonly Queued[];
  readonly names: ReadonlyMap<string, string>;
  /** The minute it is now, on India's clock. */
  readonly minute: number;
  readonly onRetry: () => void;
}) {
  const { day, today, stripId } = props;
  const blocks = day.past ? pastBlocksOf(day.jobs) : blocksOf(day, day.date === today, props.names, props.events);
  const hours = hoursOf(blocks);
  const jobs = day.jobs;
  return (
    <section className={styles.day} aria-labelledby={`${stripId}-day`}>
      <h2 className={typeLook("section", styles.dayTitle)} id={`${stripId}-day`}>
        {dayTitle(day.date, today)}
      </h2>
      {jobs === null ? (
        !day.past && <DayFailed day={day} onRetry={props.onRetry} />
      ) : (
        <>
          <p className={typeLook("secondary", styles.daySub)}>{daySub(day, jobs.length)}</p>
          <DayColumn
            label={copy.dayView}
            from={hours.from}
            to={hours.to}
            hour={hourWords}
            blocks={blocks}
            now={day.date === today ? props.minute : null}
            nowLabel={copy.now}
          />
        </>
      )}
    </section>
  );
}

/** The week shown, from its first day, with a step to the week before and, from a past week, to the one after. */
function Weeks({ from, today, jobs }: { readonly from: string; readonly today: string; readonly jobs: number | null }) {
  const after = addDays(from, SCHEDULE_DAYS);
  // Known before the week is read, so the steps keep their places while it loads.
  const days = daysFromTo(from, addDays(from, SCHEDULE_DAYS - 1));
  return (
    <div className={styles.weeks}>
      <IconButton
        className={classes(styles.week, styles.earlier)}
        d={GLYPHS.chevron}
        label={copy.earlier}
        onClick={() => {
          redirect(`/week/${addDays(from, -SCHEDULE_DAYS)}`);
        }}
      />
      <p className={typeLook("secondary", styles.range)} aria-live="polite">
        {jobs === null ? sayNow(days) : copy.range(days, jobs)}
      </p>
      <IconButton
        className={styles.week}
        d={GLYPHS.chevron}
        label={copy.later}
        disabled={from === today}
        onClick={() => {
          redirect(after >= today ? "/week" : `/week/${after}`);
        }}
      />
    </div>
  );
}

export function ScheduleScreen({ date }: { readonly date: string | null }) {
  const today = todayInIndia();
  const from = weekStartOf(date, today);
  const heading = useScreen(copy.title);
  const stripId = useId();
  // Read again as Today is: the app back in front, the phone finding signal, and every few minutes.
  const tick = useRefreshTick();
  const known = useRef(new Map<string, Pick<DayAhead, "jobs" | "settled">>());
  const read = useCallback(
    () => (from === today ? readWeek(today, known.current) : readPastWeek(from)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the tick is what asks for the read again
    [today, from, tick],
  );
  const [newest, retry] = useLoad(read);
  const { events } = useOutbox();
  const drawn = { loaded: newest, events, names: useNames(0), minute: minuteOf(apiDate().toISOString()) };
  const { loaded, ...rest } = useStill(drawn, { ...drawn, loaded: { state: "loading" } });
  const refused = useRefused();
  const days = (loaded.state === "loaded" ? loaded.value : []).map((day): Day =>
    day.past || day.jobs === null ? day : { ...day, jobs: notRefused(day.jobs, refused) },
  );
  const shown = days.find((day) => day.date === date) ?? days[0];
  const jobs = days.reduce((count, day) => count + (day.jobs?.length ?? 0), 0);
  return (
    <main className={styles.screen}>
      <header className={classes(styles.head, styles.weekHead)}>
        <h1 className={typeLook("page", styles.title)} id={stripId} ref={heading} tabIndex={-1}>
          {copy.title}
        </h1>
        <SyncLabel />
        <Weeks from={from} today={today} jobs={days.length > 0 ? jobs : null} />
      </header>
      {loaded.state !== "loaded" && (
        <div className={frame.unread}>
          {loaded.state === "loading" ? (
            <Loading />
          ) : (
            <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={loaded.requestId} />
          )}
        </div>
      )}
      {shown !== undefined && (
        <>
          <DateStrip
            className={styles.strip}
            name="schedule-day"
            labelledBy={stripId}
            days={days.map(stripDay)}
            chosen={shown.date}
            onChoose={(chosen) => {
              redirect(chosen === today ? "/week" : `/week/${chosen}`);
            }}
          />
          <DayView day={shown} today={today} stripId={stripId} {...rest} onRetry={retry} />
        </>
      )}
    </main>
  );
}
