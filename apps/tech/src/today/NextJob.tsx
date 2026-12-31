// Today's next job (docs/prompts/tech-redesign.md, "Today"): where the technician is with it, or when to leave; its
// time and length, the client, the visit and how it is paid, where it is and the drive there; then Navigate, and
// Message and Call once the card the phone kept names the client. Message opens the job's own sheet of words to send.

import { GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { Icon } from "@maneman/ui/Icon";
import { Link } from "@maneman/ui/router";
import { given } from "@maneman/web-kit/address";
import { dotsKept, dotted, formLine } from "@maneman/web-kit/kept-whole";
import { firstNameOf } from "@rules/lib/names.ts";
import type { Job, JobSummary } from "../api.ts";
import { badgesLower, job as jobCopy, today as copy } from "../content.ts";
import { takesUpdates } from "../job/index.ts";
import { kindName } from "../lib/kind.ts";
import { callLink, wayTo } from "../lib/navigate.ts";
import type { RowState } from "../lib/progress.ts";
import { apiDate, clock, runsOver } from "../lib/when.ts";
import { nextLine } from "../lib/today.ts";
import { useMinute } from "@maneman/ui/useMinute";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./today.module.css";

/** The place in a few words: the tower, the building or the street, and the locality. */
const placeOf = (address: NonNullable<JobSummary["address"]>): string =>
  [address.tower, address.building ?? address.line1, address.locality].filter(given).join(", ");

/** What the next job's Message opens: the sheet of words to send its client. */
type OnMessage = (card: Job, first: string) => void;

/** Navigate, then Message and Call once the kept card names the client. */
function NextActions(props: {
  readonly job: JobSummary;
  readonly first: string | null;
  readonly card: Job | null;
  readonly isBegun: boolean;
  readonly onMessage: OnMessage;
}) {
  const { job, first, card } = props;
  const mobile = card?.client?.mobile ?? null;
  return (
    <div className={styles.nextActions}>
      {job.address !== null && (
        // A new tab, so a technician who has taken the route back still has the app open behind it.
        <ButtonLink
          variant="primary"
          size="action"
          className={styles.navigate}
          href={wayTo(job.address)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon d={GLYPHS.navigate} size="md" />
          <span>{jobCopy.navigate}</span>
        </ButtonLink>
      )}
      {mobile !== null && first !== null && (
        <>
          {card !== null && takesUpdates(card) && !props.isBegun && (
            <Button
              variant="secondary"
              size="action"
              className={styles.square}
              aria-label={copy.message(first)}
              onClick={() => {
                props.onMessage(card, first);
              }}
            >
              <Icon d={GLYPHS.bubble} size="md" />
            </Button>
          )}
          <ButtonLink
            variant="secondary"
            size="action"
            className={styles.square}
            href={callLink(mobile)}
            aria-label={copy.call(first)}
          >
            <Icon d={GLYPHS.phone} size="md" />
          </ButtonLink>
        </>
      )}
    </div>
  );
}

export function NextJob(props: {
  readonly job: JobSummary;
  readonly state: RowState | null;
  readonly client: string | undefined;
  /** The job still to do after it, which one under way may run into. */
  readonly after: JobSummary | undefined;
  /** Its card, once the phone has kept it. */
  readonly card: Job | null;
  /** Whether they have checked in or begun, on its way from the phone included: no word is offered. */
  readonly isBegun: boolean;
  readonly onMessage: OnMessage;
}) {
  const { job, state, client } = props;
  const now = useMinute(apiDate);
  const first = client === undefined ? null : firstNameOf(client);
  const where = job.address === null ? job.sector : placeOf(job.address);
  const drive = job.drive_minutes === null ? null : copy.driveTo(job.drive_minutes);
  const { after } = props;
  const over =
    state === "in_progress" && job.next !== null && after !== undefined && runsOver(job, now)
      ? copy.runsOver(clock(job.next.finish_by))
      : null;
  return (
    <Card as="section" labelledBy="today-next">
      <Link className={styles.nextLink} to={`/jobs/${job.id}`}>
        <span className={typeLook("secondary", classes(strong, styles.nextLine))} id="today-next">
          {nextLine(job, state, now)}
        </span>
        <span className={styles.nextWhen}>
          <span className={styles.nextTime}>{clock(job.starts_at)}</span>
          {job.minutes !== null && (
            <span className={typeLook("secondary", styles.nextLength)}>{jobCopy.minutes(job.minutes)}</span>
          )}
        </span>
        <span className={typeLook("section", styles.nextWho)}>{client ?? kindName(job)}</span>
        <span className={typeLook("secondary", styles.nextWhat)}>
          {formLine(dotted(kindName(job), badgesLower[job.badge]))}
        </span>
        {where !== null && (
          <span className={typeLook("secondary", styles.nextWhere)}>{formLine(dotted(where, drive))}</span>
        )}
      </Link>
      {over !== null && (
        <p className={typeLook("secondary", classes(strong, styles.nextOver))}>{formLine(dotsKept(over))}</p>
      )}
      <NextActions
        job={job}
        first={first}
        card={props.card}
        isBegun={props.isBegun || state !== null}
        onMessage={props.onMessage}
      />
    </Card>
  );
}
