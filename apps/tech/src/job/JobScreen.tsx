// One job (docs/prompts/tech-redesign.md, "Job"; docs/decisions/0243-job-and-the-door.md): what is known of it, and
// in the bar at its foot the one action its stage takes. Check in, from the job's opening time; At the door once
// checked in; Continue once the visit has begun; View summary once it has closed. A job ops changed under the phone
// offers nothing to press on with and says what changed; one on another day says when it can be worked.

import { HELPER } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Notice } from "@maneman/ui/Notice";
import type { ReactNode } from "react";
import type { Job } from "../api.ts";
import { job as copy, visit as visitCopy, whatStopped } from "../content.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import { nextStep, stageOf, stepsToFix, type Stage } from "../lib/progress.ts";
import { apiDate, dayAfter, todayInIndia } from "../lib/when.ts";
import { go, openStep } from "../route.ts";
import type { Queued } from "../store/outbox.ts";
import { CardFrame, nameOf, whenOf } from "../frame/CardFrame.tsx";
import frame from "../frame/frame.module.css";
import { leaveJob } from "../lib/opened-from.ts";
import { CheckInFailed, useCheckIn } from "./CheckIn.tsx";
import { JobCard } from "./JobCard.tsx";
import { type SheetNews, useJobPage } from "./useJobPage.ts";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import door from "./door.module.css";
import styles from "./job-screen.module.css";

/** What ops changed, in the app's words: the new time when the card now carries one, else the field that moved. */
function whatChanged(job: Job, queued: readonly Queued[]): string {
  const moved = queued.find((event) => event.job_id === job.id && event.state === "superseded");
  if (moved === undefined) return "";
  return whatStopped({ ...moved, startsAt: moved.starts_at ?? null }, apiDate(), job.starts_at);
}

/** The line that says where a job stands, for the stages that are not the door; a closed one's View summary says it. */
function stateLine(stage: Stage, job: Job): string | null {
  if (stage === "started") return copy.states.inProgress;
  if (stage === "not_today") {
    return job.date === dayAfter(todayInIndia()) ? copy.notToday.tomorrow : copy.notToday.other;
  }
  return null;
}

/**
 * The bar's action: the next step of a started job; on a closed one, the first step ops sent back
 * (docs/decisions/0246-closed-and-sent-back.md), or the way to its summary.
 */
function footFor(stage: Stage, job: Job, queued: readonly Queued[]): ReactNode {
  // A step ops sent back stays to fix after the visit locks again, when the card no longer names the client.
  const toFix = stage === "closed" || stage === "locked" ? stepsToFix(job, queued)[0] : undefined;
  if (toFix !== undefined) {
    return (
      <Button
        variant="primary"
        size="action"
        onClick={() => {
          openStep(job.id, toFix);
        }}
      >
        {copy.putRight}
      </Button>
    );
  }
  if (stage === "started") {
    const step = nextStep(job, queued);
    return (
      <Button
        variant="primary"
        size="action"
        onClick={() => {
          if (step === null) go(`/jobs/${job.id}/done`);
          else openStep(job.id, step);
        }}
      >
        {copy.continueJob}
      </Button>
    );
  }
  if (stage === "closed") {
    return (
      <Button
        variant="secondary"
        size="action"
        onClick={() => {
          go(`/jobs/${job.id}/done`);
        }}
      >
        {copy.viewSummary}
      </Button>
    );
  }
  return null;
}

/** A job today, at the door: Check in, or At the door once checked in; how far a failed one was measured. */
function AtTheJob({ job, queued, sheets }: { job: Job; queued: readonly Queued[]; sheets: SheetNews }) {
  const checkIn = useCheckIn(job, queued);
  if (checkIn.here) {
    return (
      <CardFrame
        ground="page"
        title={nameOf(job)}
        sub={whenOf(job)}
        back={() => {
          leaveJob(job.id);
        }}
        safety={job.id}
        foot={
          <Button
            variant="primary"
            size="action"
            onClick={() => {
              go(`/jobs/${job.id}/door`);
            }}
          >
            {copy.atTheDoor}
          </Button>
        }
      >
        <div className={frame.cards}>
          <JobCard job={job} sheets={sheets} />
        </div>
      </CardFrame>
    );
  }
  // Safety comes from the door on, as the design has it: before the check-in the visit has not begun.
  return (
    <CardFrame
      ground="page"
      title={nameOf(job)}
      sub={whenOf(job)}
      back={() => {
        leaveJob(job.id);
      }}
      helper={checkIn.helper}
      foot={
        <Button
          variant="primary"
          size="action"
          disabled={checkIn.notYet}
          busy={checkIn.busy}
          aria-describedby={HELPER}
          onClick={checkIn.arrive}
        >
          {checkIn.failed === null ? copy.checkIn : copy.retry}
        </Button>
      }
    >
      <div className={frame.cards}>
        {checkIn.failed !== null && <CheckInFailed distance={checkIn.failed.distance} radius={job.checkin_radius_m} />}
        <JobCard job={job} sheets={sheets} />
      </div>
    </CardFrame>
  );
}

export function JobScreen({ id }: { id: string }) {
  const { drawn, retry, sheets } = useJobPage(id);
  const { loaded, queued } = drawn;

  if (loaded.state === "loading") return <ScreenLoading />;
  if (loaded.state === "failed") return <JobFailed failed={loaded} onRetry={retry} />;

  const job = loaded.value;
  const stage = stageOf(job, queued, todayInIndia());
  if (stage === "door") return <AtTheJob job={job} queued={queued} sheets={sheets} />;

  const line = stateLine(stage, job);
  return (
    <CardFrame
      ground="page"
      title={nameOf(job)}
      sub={whenOf(job)}
      back={() => {
        leaveJob(job.id);
      }}
      safety={stage === "started" ? job.id : undefined}
      foot={footFor(stage, job, queued)}
    >
      <div className={frame.cards}>
        {stage === "changed" && (
          <Notice tone="bad" title={copy.changed.title} live level={2}>
            {whatChanged(job, queued)}
          </Notice>
        )}
        {line !== null && (
          <Card>
            <p className={typeLook("secondary", classes(strong, door.standing))}>{line}</p>
            {stage === "started" && (
              <ListRows className={styles.plan}>
                <ListRow title={visitCopy.allSteps} to={`/jobs/${job.id}/plan`} />
              </ListRows>
            )}
          </Card>
        )}
        <JobCard job={job} sheets={sheets} />
      </div>
    </CardFrame>
  );
}
