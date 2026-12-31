// Today (docs/prompts/tech-redesign.md, "Today"), in the new look (docs/decisions/0239-technician-light-look.md): the
// date, how many jobs are left, and whether the phone's work has reached us; what needs dealing with first; the next
// job with the way there; the rest of the day; and tomorrow, each a card on the grey. Sign out is on Me. All the cards are
// drawn from is read here, so the page can stand still beneath a Safety sheet (../lib/still.ts).

import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { Notice } from "@maneman/ui/Notice";
import { useCallback, useEffect, useState, type Ref } from "react";
import type { Job, JobSummary, VisitToFix } from "../api.ts";
import { Bell } from "../alerts/index.ts";
import frame from "../frame/frame.module.css";
import { Failed, Loading } from "../frame/States.tsx";
import { SyncLabel } from "../frame/SyncLabel.tsx";
import { atRisk as atRiskCopy, queue, titles, today as copy } from "../content.ts";
import { sayNow } from "../lang/index.ts";
import { heard as heardOf, type Sent, TellNext, type Telling } from "../job/index.ts";
import { rowState } from "../lib/progress.ts";
import { keepCards, useDay, useHeldJobs, useNames, useToFix } from "../lib/useDay.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { useRefreshTick } from "../lib/useRefreshTick.ts";
import { useScreen } from "../lib/useScreen.ts";
import { useStill } from "../lib/still.ts";
import { clock, dayAfter, dayBefore, dayDate, todayInIndia } from "../lib/when.ts";
import { jobLabel, kindName } from "../lib/kind.ts";
import { nextOf, titleOf } from "../lib/today.ts";
import { go } from "../route.ts";
import { useSession } from "../session.ts";
import { type Heard, keptJob, keptStates } from "../store/jobs.ts";
import { type Queued, sendAgain, STUCK } from "../store/outbox.ts";
import { isOfPatch } from "../store/records.ts";
import { isSetWrite } from "../lib/sets.ts";
import { LaterToday, Tomorrow } from "./LaterToday.tsx";
import { NextJob } from "./NextJob.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./today.module.css";

/** Yesterday's jobs not yet closed that the phone has work for: begun, or with steps still to send. */
const stillOpen = (jobs: readonly JobSummary[], queued: readonly Queued[]): JobSummary[] =>
  jobs.filter(
    (job) =>
      job.status === "dispatched" || job.status === "in_progress" || queued.some((event) => event.job_id === job.id),
  );

const NOTHING_HEARD: ReadonlyMap<string, Heard> = new Map();

/**
 * Where each job the phone holds stood when last heard of, read again whenever the outbox changes. A store that will
 * not open has nothing newer than the list, and the rows go by it.
 */
const useHeard = (watch: unknown): ReadonlyMap<string, Heard> => valueOr(useAsync(keptStates, watch)[0], NOTHING_HEARD);

/** Each day's cards kept on the phone as they come fresh from the API, so a basement opens them; the names they hold. */
function useKeptCards(...days: readonly ReturnType<typeof useDay>[0][]): {
  readonly names: ReadonlyMap<string, string>;
  readonly round: number;
} {
  const [round, setRound] = useState(0);
  const names = useNames(round);
  const [today, tomorrow] = days;
  useEffect(() => {
    if (today?.state === "loaded" && !today.fromPhone) {
      void keepCards(today.value).then(() => {
        setRound((was) => was + 1);
      });
    }
  }, [today]);
  useEffect(() => {
    if (tomorrow?.state === "loaded" && !tomorrow.fromPhone) {
      void keepCards(tomorrow.value).then(() => {
        setRound((was) => was + 1);
      });
    }
  }, [tomorrow]);
  return { names, round };
}

/** The date, how many jobs are still to do, and whether the phone's work has reached us. */
function Head(props: { readonly date: string; readonly title: string; readonly heading: Ref<HTMLHeadingElement> }) {
  return (
    <header className={styles.head}>
      <div className={styles.headStart}>
        <p className={typeLook("secondary", styles.date)}>{sayNow(dayDate(props.date))}</p>
        <h1 className={typeLook("page", styles.count)} ref={props.heading} tabIndex={-1}>
          {props.title}
        </h1>
      </div>
      <div className={styles.headEnd}>
        <SyncLabel wraps />
        <Bell />
      </div>
    </header>
  );
}

type Day = ReturnType<typeof useDay>[0];

const NO_JOBS: readonly JobSummary[] = [];
const jobsOf = (day: Day): readonly JobSummary[] => (day.state === "loaded" ? day.value : NO_JOBS);

/** The next job's card, for Message and Call; null until the phone has kept that job's own. */
function useCard(id: string | undefined, round: number): Job | null {
  const read = useCallback(async () => (id === undefined ? null : ((await keptJob(id)) ?? null)), [id]);
  const card = valueOr(useAsync(read, round)[0], null);
  return card?.id === id ? card : null;
}

/** All Today is drawn from, read again as the app comes back to the front, finds signal, and every few minutes. */
function useToday(date: string) {
  const { atRisk, offline } = useSession();
  const tick = useRefreshTick();
  const [day, retry] = useDay(date, tick);
  const [tomorrow] = useDay(dayAfter(date), tick);
  const [yesterday] = useDay(dayBefore(date));
  const waiting = useOutbox();
  const { events, frames, lost } = waiting;
  const heard = useHeard(waiting);
  const { names, round } = useKeptCards(day, tomorrow);
  const held = useHeldJobs(waiting);
  const keptBack = useToFix(day);
  const jobs = jobsOf(day);
  const states = new Map(jobs.map((job) => [job.id, rowState(job, events, heard.get(job.id))]));
  const next = nextOf(jobs, states);
  const card = useCard(next?.id, round);
  const sentBack = (day.state === "loaded" ? day.sentBack : undefined) ?? keptBack;
  const unsent = events.length > 0 || frames.some((each) => !isOfPatch(each));
  const newest = {
    day,
    tomorrow,
    yesterday,
    events,
    offline,
    lost,
    heard,
    names,
    held,
    jobs,
    states,
    next,
    card,
    sentBack,
  };
  return [{ ...newest, mayLose: atRisk && unsent && !lost }, retry] as const;
}

type Today = ReturnType<typeof useToday>[0];

const LOADING: Day = { state: "loading" };

/** Nothing read yet, for a page first drawn beneath a Safety sheet. */
const unread = (today: Today): Today => ({
  ...today,
  day: LOADING,
  tomorrow: LOADING,
  yesterday: LOADING,
  events: [],
  jobs: NO_JOBS,
  next: undefined,
  sentBack: [],
  mayLose: false,
});

/**
 * The visits ops sent steps back on, from whatever day, at the top until the phone sends the steps again
 * (docs/decisions/0246-closed-and-sent-back.md). The list comes with the day's; with no signal, it is the last one kept.
 */
function ToFix({
  visits,
  events,
  names,
}: { readonly visits: readonly VisitToFix[] } & Pick<Today, "events" | "names">) {
  const resent = (id: string, step: string) =>
    events.some((event) => event.job_id === id && event.kind === step && event.state === "waiting");
  return visits.flatMap((visit) => {
    const steps = visit.steps.filter((step) => !resent(visit.id, step));
    if (steps.length === 0) return [];
    const who = names.get(visit.id) ?? visit.client_name ?? kindName({ ...visit, one_visit: false });
    const open = () => {
      go(`/jobs/${visit.id}`);
    };
    return (
      <Notice key={visit.id} tone="bad" title={copy.toFix(steps.length)} action={{ label: copy.fix, onPress: open }}>
        {copy.toFixBody(
          who,
          steps.map((step) => copy.toFixSteps[step]),
        )}
      </Notice>
    );
  });
}

/** A set sent again where it was stuck at our end; that or any other is then seen, or put right, in Pending uploads. */
function retrySet(event: Queued): void {
  if (event.note === STUCK) void sendAgain(event.job_id);
  go("/waiting");
}

/**
 * Each photo set the API stopped: whose and which, and Retry, but on a phone that has stopped saving. Whose, as Pending
 * uploads says it: the client while the phone holds them, else the job's time, kind and area.
 */
function FailedSets({ events, held, lost }: Pick<Today, "events" | "held" | "lost">) {
  const failed = events.filter(
    (event) => isSetWrite(event) && (event.state === "refused" || event.state === "superseded"),
  );
  return failed.map((event) => {
    const job = held.get(event.job_id);
    const again = () => {
      retrySet(event);
    };
    return (
      <Notice
        key={event.seq}
        tone="bad"
        title={copy.setFailed}
        {...(lost ? {} : { action: { label: queue.retry, onPress: again } })}
      >
        {copy.setFailedBody(
          job?.client ?? jobLabel(job, event.starts_at),
          copy.toFixSteps[event.kind === "after_photos" ? "after_photos" : "before_photos"],
        )}
      </Notice>
    );
  });
}

/** Yesterday's jobs still open, at the top: each can be finished and sent. */
function LeftOpen({ yesterday, events, names }: Pick<Today, "yesterday" | "events" | "names">) {
  return stillOpen(jobsOf(yesterday), events).map((job) => (
    <Notice
      key={job.id}
      tone="bad"
      title={copy.leftOpen(clock(job.starts_at), job.client_name ?? names.get(job.id) ?? kindName(job))}
      onOpen={() => {
        go(`/jobs/${job.id}`);
      }}
    />
  ));
}

/** What needs dealing with first, as the prototype stacks it: a set that didn't upload, then a step ops couldn't accept. */
function Problems({ today }: { readonly today: Today }) {
  const { events, names } = today;
  return (
    <div className={styles.problems}>
      <FailedSets events={events} held={today.held} lost={today.lost} />
      <ToFix visits={today.sentBack} events={events} names={names} />
      <LeftOpen yesterday={today.yesterday} events={events} names={names} />
      {today.mayLose && (
        <Notice tone="bad" title={atRiskCopy.title}>
          {atRiskCopy.body}
        </Notice>
      )}
    </div>
  );
}

export function TodayScreen() {
  const date = todayInIndia();
  const heading = useScreen(titles.today);
  const [newest, retry] = useToday(date);
  const [telling, setTelling] = useState<Telling | null>(null);
  const told = heardOf(telling, newest);
  if (told !== telling) setTelling(told);
  const isChanged = told?.isChanged === true;
  const today = useStill({ ...newest, isChanged }, { ...unread(newest), isChanged });
  const [sent, setSent] = useState<Readonly<Partial<Record<string, Sent>>>>({});
  const { day, tomorrow, events, names, jobs, states, next, heard } = today;
  const rest = jobs.filter((job) => job !== next);
  const after = rest.find(
    (job) => next !== undefined && job.starts_at > next.starts_at && states.get(job.id) !== "closed",
  );

  return (
    <main className={styles.screen}>
      <Head date={date} title={titleOf(jobs, states, day.state === "loaded")} heading={heading} />

      <div className={frame.cards}>
        <Problems today={today} />

        {day.state !== "loaded" && (
          <div className={styles.unread}>
            {day.state === "loading" ? (
              <Loading />
            ) : (
              <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={day.requestId} />
            )}
          </div>
        )}
        {next !== undefined && (
          <NextJob
            key={next.id}
            job={next}
            state={states.get(next.id) ?? null}
            client={next.client_name ?? names.get(next.id)}
            after={after}
            card={today.card}
            onMessage={(job, who) => {
              setTelling({ job, who, startsAt: next.starts_at, isChanged: false });
            }}
          />
        )}
        {day.state === "loaded" && (
          <LaterToday
            jobs={rest}
            allDone={next === undefined}
            states={states}
            names={names}
            queued={events}
            heard={heard}
          />
        )}
        <Tomorrow
          jobs={jobsOf(tomorrow)}
          loaded={tomorrow.state === "loaded"}
          settled={tomorrow.state !== "loaded" || tomorrow.settled !== false}
        />
      </div>

      {telling !== null && (
        <TellNext
          telling={telling}
          isChanged={today.isChanged}
          events={events}
          offline={today.offline}
          sent={sent[telling.job.id] ?? {}}
          onWent={(preset, words) => {
            const at = new Date().toISOString();
            setSent((was) => ({ ...was, [telling.job.id]: { ...was[telling.job.id], [preset]: { words, at } } }));
          }}
          onClose={() => {
            setTelling(null);
          }}
        />
      )}
    </main>
  );
}
