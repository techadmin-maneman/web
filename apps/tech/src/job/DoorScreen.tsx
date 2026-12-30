// At the door (docs/prompts/tech-redesign.md, "At the door"; docs/decisions/0243-job-and-the-door.md): once checked in,
// the no-show's wait on the API's clock with its brass bar, and what a no-show needs: the WhatsApp delivered, a call
// made, a photograph of the door, each offered until it is done. Close as no-show waits for the wait; pressed with a call
// or photograph missing it goes to that, and it asks first, since it can bring the client a charge. Start visit is the screen's one action.

import { Button, ButtonLink } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field, TextArea } from "@maneman/ui/Field";
import { ProgressLine } from "@maneman/ui/Progress";
import { Refusal } from "@maneman/ui/Refusal";
import { SectionHead } from "@maneman/ui/SectionHead";
import { Toast } from "@maneman/ui/Toast";
import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { firstNameOf } from "@rules/lib/names.ts";
import { useCallback, useEffect, useState } from "react";
import type { Job } from "../api.ts";
import { OnePhoto } from "../camera/index.ts";
import { notHome as copy, job as jobCopy } from "../content.ts";
import frame from "../frame/frame.module.css";
import { Needed } from "../frame/Needed.tsx";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import { callLink } from "../lib/navigate.ts";
import { buzz } from "../lib/haptics.ts";
import { outcomeOf, stageOf, theWait } from "../lib/progress.ts";
import { type OnSheet, useHolds } from "../lib/still.ts";
import { clock, countdown, metres, todayInIndia } from "../lib/when.ts";
import { go, redirect, stepPath } from "../route.ts";
import { useSession } from "../session.ts";
import { keepCalled, keepClosed, keepPhotographed, keptArrival, keptCalled, keptPhotographed } from "../store/jobs.ts";
import {
  checkInRefusedAsEarly,
  events,
  frames,
  keepDoorFrame,
  queue,
  refusedAsEarly,
  replay,
  type Queued,
} from "../store/outbox.ts";
import { CardFrame, nameOf } from "../frame/CardFrame.tsx";
import { takeArrived, useCheckIn } from "./CheckIn.tsx";
import { whatsAppState } from "./receipt.ts";
import { type JobPage, useJobPage } from "./useJobPage.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./door.module.css";

/** The clock, once a second while the wait runs: whole seconds, nothing else moving. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(apiNow);
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => {
      setNow(apiNow());
    }, 1000);
    return () => {
      clearInterval(tick);
    };
  }, [running]);
  return now;
}

const timeOf = (ms: number): string => clock(new Date(ms).toISOString());

/** The wait: how much of it has run, whether it is over, and whether it has begun or waits for signal. */
interface Wait {
  readonly total: number;
  readonly elapsed: number;
  readonly over: boolean;
  readonly begun: boolean;
  readonly confirmed: boolean;
}

/** The door's marks: the wait, the call made from here, the door's photograph, and a way to read them again. */
function useDoor(job: Job, queued: readonly Queued[]) {
  const [marks, setMarks] = useState(0);
  const readArrival = useCallback(() => keptArrival(job.id), [job.id]);
  const arrived = useAsync(readArrival, queued)[0];
  const readCalled = useCallback(() => keptCalled(job.id), [job.id]);
  const called = useAsync(readCalled, marks)[0];
  // When the door's photograph was taken, on the API's clock as the close says it, where the phone holds the photograph.
  const readDoor = useCallback(async () => {
    const frame = (await frames()).find((each) => each.id === `${job.id}:door`);
    return frame === undefined ? null : ((await keptPhotographed(job.id)) ?? frame.kept_at);
  }, [job.id]);
  const photographed = useAsync(readDoor, marks)[0];

  const kept = theWait(job, queued, valueOr(arrived, null));
  const now = useNow(kept.endsAt !== null);
  const total = job.no_show_wait_min * 60_000;
  const left = kept.endsAt === null ? total : Math.max(0, kept.endsAt - now);
  const wait: Wait = {
    total,
    elapsed: total - left,
    over: kept.confirmed && kept.endsAt !== null && left <= 0,
    // The wait runs from the later of the check-in and the booked start, so it is still to begin while that is ahead.
    begun: kept.endsAt === null || Date.parse(job.starts_at) <= now,
    confirmed: kept.confirmed,
  };
  const again = () => {
    setMarks((was) => was + 1);
  };
  return {
    wait,
    calledAt: valueOr(called, null),
    photographedAt: valueOr(photographed, null),
    // A key: until all are read what stood already is not known, and is not to be drawn as if it had just been done.
    known: String([arrived, called, photographed].every((read) => read.state !== "pending")),
    again,
  };
}

/** What the line under the timer says: when the wait starts, that it waits for signal, or that it is over. */
function waitLine(job: Job, wait: Wait, offline: boolean): string {
  if (!wait.begun) return copy.door.booked(clock(job.starts_at));
  if (!wait.confirmed && offline) return copy.door.fromTap;
  return wait.over ? copy.door.over : copy.door.booked(clock(job.starts_at));
}

function Timer({ job, wait, who, known }: { job: Job; wait: Wait; who: string; known: string }) {
  const { offline } = useSession();
  return (
    <Card as="section">
      <p className={typeLook("secondary", classes(strong, styles.waitingFor))}>{copy.door.waitingFor(who)}</p>
      <p className={styles.timer}>
        <span className={styles.elapsed}>{countdown(wait.elapsed)}</span>
        <span className={typeLook("secondary", styles.of)}>{copy.door.of(job.no_show_wait_min)}</span>
      </p>
      <ProgressLine key={known} className={styles.bar} value={wait.elapsed / wait.total} tone="accent" />
      <p className={typeLook("secondary", styles.line)} role="status">
        {waitLine(job, wait, offline)}
      </p>
    </Card>
  );
}

function NeededList(props: {
  job: Job;
  who: string;
  calledAt: number | null;
  photographedAt: number | null;
  /** Whether a press of Close as no-show found it not done. */
  isMissed: (what: "call" | "photo") => boolean;
  onCalled: () => void;
  onTake: () => void;
}) {
  const { job, who, calledAt, photographedAt } = props;
  const whatsApp = whatsAppState(job.reminder);
  return (
    <ul className={frame.needs}>
      <Needed done={whatsApp.done} title={copy.door.whatsApp(who)} state={whatsApp.state} />
      {job.client !== null && (
        <Needed
          done={calledAt !== null}
          isMissed={props.isMissed("call")}
          title={copy.door.call(who)}
          state={calledAt === null ? copy.door.notCalled : copy.door.called}
          action={
            calledAt === null && (
              <ButtonLink
                variant="secondary"
                size="control"
                href={callLink(job.client.mobile)}
                aria-label={copy.door.call(who)}
                tabIndex={0} // so a press that finds it missing brings the keyboard here (@maneman/ui/marked)
                onClick={() => {
                  void keepCalled(job.id).then(props.onCalled);
                }}
              >
                {copy.door.callAction}
              </ButtonLink>
            )
          }
        />
      )}
      <Needed
        done={photographedAt !== null}
        isMissed={props.isMissed("photo")}
        title={copy.door.photo}
        state={photographedAt === null ? copy.door.notTaken : copy.door.taken(timeOf(photographedAt))}
        action={
          photographedAt === null && (
            <Button variant="secondary" size="control" onClick={props.onTake}>
              {copy.door.take}
            </Button>
          )
        }
      />
    </ul>
  );
}

/**
 * Whether to say the wait is not over, `isRefused` being a close the API refused as early with no other on its way. The
 * phone's clock ran ahead: once it is put right the wait runs on, and as that ends there is nothing left to say.
 */
function useEarly(isRefused: boolean, isOver: boolean): boolean {
  const [hasRunOn, setHasRunOn] = useState(false);
  const runsOn = isRefused && (hasRunOn || !isOver);
  if (runsOn !== hasRunOn) setHasRunOn(runsOn);
  return isRefused && !(runsOn && isOver);
}

/** What a no-show needs, the note for ops, and Close as no-show, which asks first once the call and photograph are there. */
function NoShow(props: {
  job: Job;
  who: string;
  door: ReturnType<typeof useDoor>;
  /** The API refused the last close as too early. */
  isEarly: boolean;
  isClosing: boolean;
  onTake: () => void;
  onClose: (note: string) => void;
  onSheet: OnSheet;
}) {
  const { job, who, door, isClosing } = props;
  const { wait, calledAt, photographedAt } = door;
  const { noNetwork } = useSession();
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  useHolds(confirming, props.onSheet);
  const isEarly = useEarly(props.isEarly && !isClosing, wait.over);
  const missing = useMissing({
    call: job.client === null || calledAt !== null ? null : "",
    photo: photographedAt === null ? "" : null,
  });
  return (
    <Card as="section" labelledBy="door-needed">
      <SectionHead stands="plain" title={copy.door.needed} id="door-needed" />
      <NeededList
        key={door.known}
        job={job}
        who={who}
        calledAt={calledAt}
        photographedAt={photographedAt}
        isMissed={(what) => missing.at(what) !== null}
        onCalled={door.again}
        onTake={props.onTake}
      />
      <Field label={copy.door.note} className={styles.note}>
        {(control) => (
          <TextArea
            {...control}
            maxLength={500}
            value={note}
            onChange={(event) => {
              setNote(event.currentTarget.value);
            }}
          />
        )}
      </Field>
      {isEarly && <Refusal className={styles.early} said={copy.door.early} />}
      <Button
        variant="secondary"
        tone="danger"
        size="action"
        className={styles.close}
        disabled={!wait.over || noNetwork}
        busy={isClosing}
        onClick={missing.press(() => {
          setConfirming(true);
        })}
      >
        {copy.door.close}
      </Button>
      {confirming && (
        <ConfirmSheet
          act="no-show.close"
          tone="danger"
          title={copy.confirm.title}
          body={job.badge === "prepaid" ? copy.confirm.prepaid(who) : undefined}
          yes={copy.confirm.yes}
          no={copy.confirm.no}
          onYes={() => {
            setConfirming(false);
            props.onClose(note.trim());
          }}
          onNo={() => {
            setConfirming(false);
          }}
        />
      )}
    </Card>
  );
}

/** Closes the job as a no-show: the outbox's from here, whether the API refused it as early included. */
function useClose(job: Job) {
  const [isClosing, once] = useOneAtATime();
  const close = (note: string) =>
    void once(async () => {
      await queue("no_show", job.id, note === "" ? {} : { note }, job.starts_at);
      await replay();
      // The phone's clock ran ahead of ours: nothing was recorded, and the wait goes on.
      if (refusedAsEarly(await events(), job.id)) return;
      await keepClosed(job.id);
      go(`/jobs/${job.id}/done`);
    });
  return [isClosing, close] as const;
}

/** When the technician checked in: the card's, or the tap still on its way. */
function checkedInAt(job: Job, queued: readonly Queued[]): number | null {
  if (job.progress.checked_in_at !== null) return Date.parse(job.progress.checked_in_at);
  return queued.find((event) => event.job_id === job.id && event.kind === "check_in")?.queued_at ?? null;
}

/**
 * Whether At the door is not this job's now, sending the technician back to the job when it is not: the visit begun or
 * closed, a check-in measured too far or refused as early, or none made. A no-show on its way keeps it; so does a
 * check-in landing, which for a moment reads as neither the card's nor the phone's. Heard beneath a sheet, it goes as the
 * sheet closes.
 */
function useAway(job: Job, queued: readonly Queued[], isCovered: boolean): boolean {
  const { here, known, failed } = useCheckIn(job, queued);
  const stage = stageOf(job, queued, todayInIndia());
  // A no-show still on its way closes the job on the phone first; its own close goes on to the summary, or stays here
  // when the API refuses it as early.
  const closing = job.progress.outcome === null && outcomeOf(job, queued) === "no_show";
  // Once here, a check-in landing for a moment reads as neither the card's nor the phone's: only one measured too far
  // sends them back. Opened without one, the first read does.
  const [wasHere, setWasHere] = useState(false);
  useEffect(() => {
    if (here) setWasHere(true);
  }, [here]);
  // A check-in the API refused as early is no check-in: the job says when it opens.
  const isNotHere =
    (stage !== "door" && !closing) ||
    failed !== null ||
    checkInRefusedAsEarly(queued, job.id) ||
    (known && !here && !wasHere);
  const away = isNotHere && !isCovered;
  useEffect(() => {
    if (away) redirect(`/jobs/${job.id}`);
  }, [away, job.id]);
  return away;
}

function DoorCamera(props: { jobId: string; onKept: () => void; onCancel: () => void }) {
  return (
    <OnePhoto
      words={copy.camera}
      onTaken={async ({ photo }) => {
        await Promise.all([keepDoorFrame(props.jobId, photo.blob), keepPhotographed(props.jobId)]);
        buzz();
        props.onKept();
      }}
      onCancel={props.onCancel}
    />
  );
}

/** `job` and `queued` are as drawn, `newest` as last read. */
function AtTheDoor(props: {
  job: Job;
  queued: readonly Queued[];
  newest: JobPage["newest"];
  isCovered: boolean;
  onSheet: OnSheet;
}) {
  const { job, queued, newest, onSheet } = props;
  const known = newest.loaded.state === "loaded" ? newest.loaded.value : job;
  const away = useAway(known, newest.queued, props.isCovered);
  const door = useDoor(job, queued);
  const [isClosing, close] = useClose(job);
  const [shooting, setShooting] = useState(false);
  useHolds(shooting, onSheet);
  // How far the check-in that brought them here was measured, said once over the door.
  const [arrived] = useState(() => takeArrived(job.id));
  const [starting, once] = useOneAtATime();

  if (away) return null;
  const who = job.client === null ? copy.door.theClient : firstNameOf(job.client.name);
  const at = checkedInAt(job, queued);
  const start = () =>
    void once(async () => {
      await queue("start", job.id, null, job.starts_at);
      void replay();
      go(stepPath(job.id, "before_photos"));
    });
  return (
    <CardFrame
      title={copy.door.title}
      sub={at === null ? nameOf(job) : copy.door.checkedIn(nameOf(job), timeOf(at))}
      ground="page"
      back={`/jobs/${job.id}`}
      safety={job.id}
      foot={
        <Button variant="primary" size="action" busy={starting} settling={isClosing} onClick={start}>
          {jobCopy.start}
        </Button>
      }
    >
      <div className={frame.cards}>
        <Timer job={job} wait={door.wait} who={who} known={door.known} />
        <NoShow
          job={job}
          who={who}
          door={door}
          isEarly={refusedAsEarly(queued, job.id)}
          isClosing={isClosing}
          onTake={() => {
            setShooting(true);
          }}
          onClose={close}
          onSheet={onSheet}
        />
      </div>
      {arrived !== undefined && <Toast>{copy.door.arrived(arrived === null ? null : metres(arrived))}</Toast>}
      {/* Over the screen, so what was typed for ops stays while the photograph is taken. */}
      {shooting && (
        <DoorCamera
          jobId={job.id}
          onKept={() => {
            setShooting(false);
            door.again();
          }}
          onCancel={() => {
            setShooting(false);
          }}
        />
      )}
    </CardFrame>
  );
}

export function DoorScreen({ id }: { id: string }) {
  const { drawn, newest, retry, isCovered, sheets } = useJobPage(id);
  const { loaded, queued } = drawn;
  if (loaded.state === "loading") return <ScreenLoading />;
  if (loaded.state === "failed") return <JobFailed failed={loaded} onRetry={retry} />;
  return (
    <AtTheDoor job={loaded.value} queued={queued} newest={newest} isCovered={isCovered} onSheet={sheets.onSheet} />
  );
}
