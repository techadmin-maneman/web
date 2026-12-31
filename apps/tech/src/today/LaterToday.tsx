// The rest of Today (docs/prompts/tech-redesign.md, "Today"): a row for each job but the next, its time and length,
// the client, the visit, the area and how it is paid, and the drive with when to leave; a job done with marked in the
// ink and quieter, its time over how it closed and its visit with it, as the prototype draws it; then tomorrow, which
// opens the Schedule.

import { classes } from "@maneman/ui/classes";
import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { SectionHead } from "@maneman/ui/SectionHead";
import { TextLink } from "@maneman/ui/TextLink";
import type { JobSummary } from "../api.ts";
import { badgesLower, job as jobCopy, today as copy } from "../content.ts";
import { kindName } from "../lib/kind.ts";
import type { RowState } from "../lib/progress.ts";
import type { Queued } from "../store/outbox.ts";
import type { Heard } from "../store/jobs.ts";
import { dotsKept, dotted, formLine, keptWhole } from "@maneman/web-kit/kept-whole";
import { howClosed } from "../lib/today.ts";
import { apiDate, clock, dayAfter, runsOver, todayInIndia } from "../lib/when.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./today.module.css";
import { Chevron } from "../frame/Chevron.tsx";

/** The row's third line: that it runs into the next job, where the technician is with it, or the drive and when to leave. */
function lastLine(job: JobSummary, state: RowState | null, ahead: Ahead): string | null {
  if (state === "in_progress" && job.next !== null && ahead.later !== undefined && runsOver(job, apiDate())) {
    return copy.runsOver(clock(job.next.finish_by));
  }
  if (state === "in_progress") return copy.next.inProgress;
  if (state === "at_the_door") return copy.next.atTheDoor;
  if (job.drive_minutes === null || job.leave_by === null) return null;
  return copy.driveAndLeave(job.drive_minutes, clock(job.leave_by));
}

/** What a row's last line reads beyond the job: the next job still to do, and the phone's writes on their way. */
interface Ahead {
  readonly later: JobSummary | undefined;
  readonly queued: readonly Queued[];
  /** What the phone heard of the job since the list was read. */
  readonly heard: Heard | undefined;
}

/** What a row's visit is. Its last words stand together, and part only where a small phone has no room for them on a line. */
function What({ line }: { readonly line: string }) {
  const last = line.lastIndexOf(" ") + 1;
  return (
    <span className={styles.rowLine}>
      {line.slice(0, last)}
      <span className={styles.rowLast}>{line.slice(last).replace(/\u00a0(?=\S+$)/, " ")}</span>
    </span>
  );
}

function Row(props: {
  readonly job: JobSummary;
  readonly state: RowState | null;
  readonly client: string | undefined;
  readonly ahead: Ahead;
}) {
  const { job, state } = props;
  const closed = state === "closed";
  const how = closed ? howClosed(job, props.ahead.queued, props.ahead.heard) : null;
  const what =
    how === null
      ? dotted(kindName(job), job.sector, badgesLower[job.badge])
      : dotted(kindName(job), copy.closedAfter[how]);
  const last = how === null ? lastLine(job, state, props.ahead) : null;
  return (
    <ListRow
      to={`/jobs/${job.id}`}
      lead={
        <span className={styles.lead}>
          <span className={classes(styles.mark, closed && styles.markDone)} />
          <span className={closed ? styles.quiet : undefined}>
            <span className={styles.rowTime}>{clock(job.starts_at)}</span>
            {how !== null && <span className={typeLook("secondary", styles.rowLength)}>{copy.closed[how]}</span>}
            {how === null && job.minutes !== null && (
              <span className={typeLook("secondary", styles.rowLength)}>{keptWhole(jobCopy.minutes(job.minutes))}</span>
            )}
          </span>
        </span>
      }
      wrap
      metaWraps
      title={<span className={closed ? styles.quiet : undefined}>{props.client ?? kindName(job)}</span>}
      meta={
        <>
          <What line={formLine(what)} />
          {last !== null && <span className={styles.rowLine}>{formLine(dotsKept(last))}</span>}
        </>
      }
    />
  );
}

export function LaterToday(props: {
  readonly jobs: readonly JobSummary[];
  /** None is left to do: the list is the whole day's, headed by its name. */
  readonly allDone: boolean;
  readonly states: ReadonlyMap<string, RowState | null>;
  readonly names: ReadonlyMap<string, string>;
  readonly queued: readonly Queued[];
  readonly heard: ReadonlyMap<string, Heard>;
}) {
  const { jobs, states } = props;
  return (
    <Card as="section" labelledBy="today-later">
      <SectionHead
        stands="plain"
        title={props.allDone ? copy.title : copy.later}
        id="today-later"
        end={
          <TextLink className={typeLook("secondary", styles.dayView)} to="/week">
            {copy.dayView}
          </TextLink>
        }
      />
      {jobs.length === 0 ? (
        <p className={typeLook("secondary", styles.none)}>{props.allDone ? copy.nothingBooked : copy.noMore}</p>
      ) : (
        <ListRows>
          {jobs.map((job, index) => (
            <Row
              key={job.id}
              job={job}
              state={states.get(job.id) ?? null}
              client={job.client_name ?? props.names.get(job.id)}
              ahead={{
                later: jobs.slice(index + 1).find((after) => states.get(after.id) !== "closed"),
                queued: props.queued,
                heard: props.heard.get(job.id),
              }}
            />
          ))}
        </ListRows>
      )}
    </Card>
  );
}

/**
 * Tomorrow's jobs in a line: how many and from when, which opens the Schedule; or that nothing is booked, or, before
 * the evening's lock, that its jobs come then.
 */
export function Tomorrow(props: {
  readonly jobs: readonly JobSummary[];
  readonly loaded: boolean;
  readonly settled: boolean;
}) {
  const { jobs, loaded } = props;
  if (!loaded) return null;
  const [first] = jobs;
  const empty = props.settled ? copy.nothingBooked : copy.comeThisEvening;
  return (
    <Card to={`/week/${dayAfter(todayInIndia())}`}>
      <span className={typeLook("secondary", styles.tomorrow)}>
        <span>
          <strong>{copy.tomorrow}</strong>
          {" · "}
          {first === undefined
            ? empty
            : (props.settled ? copy.tomorrowJobs : copy.tomorrowSoFar)(jobs.length, clock(first.starts_at))}
        </span>
        <Chevron />
      </span>
    </Card>
  );
}
