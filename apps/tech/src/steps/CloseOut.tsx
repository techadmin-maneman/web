// Closed (docs/prompts/tech-redesign.md, "Closed"; docs/decisions/0246-closed-and-sent-back.md): the visit's result in
// its heading, what it came to in rows, a one visit's payment link with Resend, a way to finish a visit left partly
// done, and the next job with Today and Navigate; a no-show's evidence in place of the rows. It says what is true: a
// job whose outcome neither landed nor waits on the phone is not called closed.

import { ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { useCallback } from "react";
import type { Job, JobSummary, OutcomeRequest } from "../api.ts";
import { badges, closeOut as copy, titles } from "../content.ts";
import { kindNameLower } from "../lib/kind.ts";
import { arrivedAt, declinedTheFit, fitBookedLater, outcomeOf, type Outcome } from "../lib/progress.ts";
import { useDay, useJob, useNames, type KeptLoad } from "../lib/useDay.ts";
import { signatureOf, useOutbox } from "../lib/useOutbox.ts";
import { useScreen } from "../lib/useScreen.ts";
import { clock, dayAfter, lengthOf, metres, todayInIndia, where } from "../lib/when.ts";
import { CANNOT_SERVICE, NO_PIECE } from "@rules/policy/in-job-steps.ts";
import { go } from "../route.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { FitToday, useFitToday, type FitTodayAt } from "./FitToday.tsx";
import { Failed, ScreenLoading } from "../frame/States.tsx";
import {
  type Heard,
  keptArrival,
  keptCalled,
  keptClosed,
  keptClosure,
  keptOutcome,
  keptPhotographed,
  keptStates,
} from "../store/jobs.ts";
import type { Queued } from "../store/outbox.ts";
import type { KeptClosure } from "../store/records.ts";
import { classes } from "@maneman/ui/classes";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { typeLook } from "@maneman/ui/type";
import frame from "../frame/frame.module.css";
import light from "../frame/light.module.css";
import { changedAt } from "./own-patch-standing.ts";
import { DoneForToday, FinishTheWork, NavigateNext, NextUp, PaymentLink } from "./ClosedParts.tsx";
import { AdvanceLink } from "./Advance.tsx";
import { paymentOf } from "./OutcomeParts.tsx";
import shared from "./steps.module.css";
import styles from "./close-out.module.css";
import { sayKnown, theirs, useLanguage } from "../lang/index.ts";

const NOTHING_HEARD: ReadonlyMap<string, Heard> = new Map();

/** Five angles before and five after: the ten the board counts. */
const IN_A_SET = 5;

/** The next job of the day after this one's time still to work, which the board's last action opens. */
function nextAfter(jobs: readonly JobSummary[], after: Job, heard: ReadonlyMap<string, Heard>): JobSummary | null {
  const open = (job: JobSummary) =>
    job.id !== after.id &&
    job.status !== "completed" &&
    job.status !== "terminated" &&
    job.status !== "cancelled" &&
    (heard.get(job.id)?.outcome ?? job.progress.outcome) === null;
  // A job they checked in at and left waiting, at whatever time, comes before the next one booked.
  const atTheDoor = jobs.find((job) => open(job) && heard.get(job.id)?.arrived === true);
  return atTheDoor ?? jobs.find((job) => job.starts_at > after.starts_at && open(job)) ?? null;
}

/** A visit closed from a step before its outcome: "Can't fit today" at the piece, "Can't be serviced" at the tasks. */
type Early = "not_fitted" | "not_serviced";

function earlyOf(outcome: Outcome, said: OutcomeRequest | null): Early | null {
  if (outcome !== "partial" || said?.outcome !== "partial") return null;
  if (said.reason === CANNOT_SERVICE) return "not_serviced";
  return said.reason === NO_PIECE ? "not_fitted" : null;
}

/** "Not serviced" as drawn, its words never parted: broken in two it reads as serviced. */
const whole = (ending: string): string => ending.replaceAll(" ", "\u00a0");

/**
 * How the job closed, in a word: a one visit done once the client declined is a free consultation, and one whose fit
 * was booked for another day a consultation with the fit to book. Nothing for a no-show, or one closed before its
 * outcome: the heading says it.
 */
function closedAs(job: Job, outcome: Outcome, queued: readonly Queued[], early: Early | null): string {
  if (early !== null || outcome === "no_show") return "";
  if (outcome === "done" && declinedTheFit(job, queued)) return copy.freeConsultation;
  if (outcome === "done" && fitBookedLater(job, queued)) return copy.fitToBook;
  return copy.outcomes[outcome];
}

/** The heading: a no-show's, one closed before its outcome's, or any other visit's. */
const titleOf = (outcome: Outcome, early: Early | null): string =>
  copy.titles[outcome === "no_show" ? "no_show" : (early ?? "closed")].replace(
    /, (.+)$/,
    (_, ending: string) => `, ${whole(ending)}`,
  );

function Row({ name, value }: { name: string; value: string }) {
  return <Fact term={name} details={value} />;
}

/** What the day-before WhatsApp came to, as ops will read it. */
function receiptOf(job: Job): string {
  if (job.reminder === null) return copy.noShow.noneSent;
  const delivered = job.reminder.delivered_at;
  return delivered === null ? copy.noShow.notDelivered : copy.noShow.delivered(clock(delivered));
}

/** How long they waited at the door: from the later of the check-in and the booked start to the close, else the wait. */
function waitedOf(job: Job, closedAt: number | null): { hours: number; minutes: number } {
  const checkedIn = job.progress.checked_in_at;
  const from = Math.max(checkedIn === null ? 0 : Date.parse(checkedIn), Date.parse(job.starts_at));
  if (closedAt !== null && closedAt > from) return lengthOf(from, closedAt);
  return { hours: Math.floor(job.no_show_wait_min / 60), minutes: job.no_show_wait_min % 60 };
}

/** The evidence chain's close, as the prototype lists it: the check-in, the wait, the WhatsApp, the call and the door. */
function Evidence({ job }: { job: Job }) {
  const read = useCallback(
    async () => ({
      arrival: await keptArrival(job.id),
      called: await keptCalled(job.id),
      photographed: await keptPhotographed(job.id),
      closed: await keptClosed(job.id),
    }),
    [job.id],
  );
  const kept = valueOr(useAsync(read)[0], null);
  const checkedIn = job.progress.checked_in_at;
  const distance = job.progress.distance_m ?? kept?.arrival?.distance_m ?? null;
  const photographed = kept?.photographed ?? null;
  const waited = waitedOf(job, kept?.closed ?? null);
  // The call and the door's photograph are this phone's to say: one closed elsewhere, by ops or on another phone, has
  // no record of them here, and the close says only what the API knows.
  const keptHere = kept !== null && (kept.arrival !== null || kept.called !== null || photographed !== null);
  return (
    <DescriptionList className={classes(shared.rows, styles.rows)}>
      {checkedIn !== null && (
        <Row
          name={copy.noShow.checkedIn}
          value={copy.noShow.checkedInAt(clock(checkedIn), distance === null ? null : metres(distance))}
        />
      )}
      <Row name={copy.noShow.waited} value={copy.length(waited.hours, waited.minutes)} />
      <Row name={copy.noShow.whatsApp} value={receiptOf(job)} />
      {keptHere && job.client !== null && (
        <Row name={copy.noShow.call} value={kept.called === null ? copy.noShow.notCalled : copy.noShow.noAnswer} />
      )}
      {keptHere && (
        <Row
          name={copy.noShow.doorPhoto}
          value={copy.noShow.taken(photographed === null ? null : clock(new Date(photographed).toISOString()))}
        />
      )}
    </DescriptionList>
  );
}

/**
 * What was decided, as the outcome step took it: why it was partly done, or whether the client goes ahead with a fit.
 * `closing`: the close still on its way from this phone, which Fit today's offer is read from once it has landed.
 */
function Decided({ job, closing }: { job: Job; closing: boolean }) {
  const readOutcome = useCallback(() => keptOutcome(job.id), [job.id]);
  const said = valueOr(useAsync(readOutcome)[0], null);
  // In English ops' reason reads mid-line, "Not now · the price"; inside Hindi it stays exactly as they wrote it.
  const english = useLanguage() === "en";
  if (said === null) return null;
  // Ops' reasons, in Hindi where a catalog holds the whole of one, as they wrote it otherwise.
  const label = (reasons: Job["partial_reasons"], id: string | undefined) => {
    const found = reasons.find((reason) => reason.id === id)?.label;
    return found === undefined ? null : sayKnown(found);
  };
  if (said.outcome === "partial") {
    const why = label(job.partial_reasons, said.reason);
    return why === null ? null : <Row name={copy.why} value={why} />;
  }
  if (said.going_ahead === undefined) return null;
  if (said.going_ahead) {
    const product = job.products.find((one) => one.tier === said.product)?.name ?? null;
    const named = product === null ? null : theirs(product);
    // At a plain consultation, the yes alone until the close has landed: only then can Fit today say who books the fit.
    if (closing && job.type === "consultation" && !job.one_visit) {
      return <Row name={copy.fit} value={copy.goingAheadToday(named)} />;
    }
    return <GoingAhead job={job} product={named} />;
  }
  const lost = label(job.lost_reasons, said.lost_reason);
  return <Row name={copy.fit} value={copy.notNow(lost === null ? null : theirs(english ? midLine(lost) : lost))} />;
}

/**
 * The Fit row for a client going ahead: the yes alone until Fit today's offer beneath is answered, which may book the fit
 * now or have booked it. Its own part, mounted once the close is known, so its read is the offer's from its first draw.
 */
function GoingAhead({ job, product }: { job: Job; product: string | null }) {
  const fitToday = useFitToday(job, true);
  const value = fitToday.answered ? fitRow(fitToday, product) : copy.goingAheadToday(product);
  return <Row name={copy.fit} value={value} />;
}

/** A yes as the Fit row says it: the fit booked, Fit today offered beneath, or ops to book it. */
function fitRow(fitToday: FitTodayAt, product: string | null): string {
  if (fitToday.booked) return copy.goingAheadBooked(product);
  const offered = fitToday.offer !== null && fitToday.ending?.kind !== "refused";
  return offered ? copy.goingAheadToday(product) : copy.goingAhead(product);
}

/** How long the visit took, from the check-in to its close: as this phone kept the close, else when it was queued. */
function tookOf(started: number | null, closedAt: number | null, queued: readonly Queued[], id: string) {
  const closed = closedAt ?? queued.find((event) => event.job_id === id && event.kind === "outcome")?.queued_at ?? null;
  return started === null || closed === null ? null : lengthOf(started, closed);
}

/** A reason as it reads mid-line, "the price": a common phrase's first capital lowered, a name's kept. */
const midLine = (words: string): string =>
  /^\p{Lu}[^\p{Lu}]*$/u.test(words) ? words.charAt(0).toLowerCase() + words.slice(1) : words;

/**
 * What the visit came to: the decision, how long it took, its photographs and how it is paid. A consultation's, as the
 * prototype lists them: how long, the photographs, then whether the client goes ahead; and how it is paid where the
 * technician collects it, as a priced one sold to pay at the visit.
 */
function Rows(props: {
  job: Job;
  took: { hours: number; minutes: number } | null;
  photos: string;
  piece: string | null;
  closing: boolean;
}) {
  const consultation = props.job.type === "consultation" && !props.job.one_visit;
  // As the close's summary says it: a fit paid in the app by its approval, none where nothing is fitted today.
  const payment = paymentOf(props.job, useOutbox().events);
  const took =
    props.took === null ? null : <Row name={copy.duration} value={copy.length(props.took.hours, props.took.minutes)} />;
  if (consultation) {
    return (
      <DescriptionList className={classes(shared.rows, styles.rows)}>
        {took}
        <Row name={copy.photos} value={props.photos} />
        <Decided job={props.job} closing={props.closing} />
        {props.job.badge === "at_visit" && <Row name={copy.paymentRow} value={badges[props.job.badge]} />}
      </DescriptionList>
    );
  }
  return (
    <DescriptionList className={classes(shared.rows, styles.rows)}>
      <Decided job={props.job} closing={props.closing} />
      {took}
      <Row name={copy.photos} value={props.photos} />
      {props.piece !== null && <Row name={copy.hairSystem} value={props.piece} />}
      {payment !== null && <Row name={copy.paymentRow} value={payment} />}
    </DescriptionList>
  );
}

/**
 * A fit closed with "Can't fit today", as the prototype lists it: not fitted and why, the photographs, and that ops
 * rebook it (docs/decisions/0270-the-design-checks-api-side.md).
 */
function NotFittedRows({ job, said, photos }: { job: Job; said: OutcomeRequest | null; photos: string }) {
  const code = said?.outcome === "partial" ? said.not_fitted_reason : undefined;
  const why = job.not_fitted_reasons.find((reason) => reason.id === code)?.label;
  return (
    <DescriptionList className={classes(shared.rows, styles.rows)}>
      <Row name={copy.result} value={copy.notFittedWhy(why === undefined ? null : theirs(sayKnown(why)))} />
      <Row name={copy.photos} value={photos} />
      <Row name={copy.nextStep} value={copy.opsRebook} />
    </DescriptionList>
  );
}

/** A service closed with "Can't be serviced": its photographs, and what the client gets back. */
function NotServicedRows({ job, photos }: { job: Job; photos: string }) {
  const linkClosed = job.badge === "at_visit" && job.payment_link !== null;
  const givenBack = linkClosed ? copy.linkClosed : copy.givenBack[job.badge];
  return (
    <DescriptionList className={classes(shared.rows, styles.rows)}>
      <Row name={copy.result} value={copy.cannotService} />
      <Row name={copy.photos} value={photos} />
      {givenBack !== null && <Row name={copy.paymentRow} value={givenBack} />}
    </DescriptionList>
  );
}

/**
 * The piece fitted at this visit, by its label: the piece step still on the phone, by its hair system where it went
 * with no label, else the client's newest piece once it is one fitted on the visit's day or after.
 */
export function fittedPiece(job: Job, queued: readonly Queued[]): string | null {
  if (!job.steps.includes("piece")) return null;
  const sent = queued.find((event) => event.job_id === job.id && event.kind === "piece")?.body as
    { piece_code?: unknown; no_label?: unknown; stock_code?: unknown } | null | undefined;
  if (typeof sent?.piece_code === "string") return sent.piece_code;
  if (sent?.no_label === true) return job.kit_hair_systems.find((each) => each.code === sent.stock_code)?.name ?? null;
  const newest = job.pieces?.[0] ?? null;
  const fittedOn = newest?.fitted_at ?? null;
  if (newest === null || fittedOn === null) return null;
  return fittedOn >= job.date ? newest.piece_code : null;
}

/** Tomorrow's first job, where today has none left: the day after's, earliest first. */
function firstOf(day: KeptLoad<readonly JobSummary[]>): JobSummary | null {
  if (day.state !== "loaded") return null;
  return [...day.value].sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null;
}

/** What comes next: today's next job, or, after the last, that the day is done and tomorrow's first. */
function WhatsNext(props: {
  later: JobSummary | null;
  /** Whether today's jobs were read: only then is a day with none left done. */
  todayLoaded: boolean;
  names: ReadonlyMap<string, string>;
}) {
  const { later, names } = props;
  const [tomorrow] = useDay(dayAfter(todayInIndia()));
  if (later !== null)
    return <NextUp next={later} name={names.get(later.id) ?? later.client_name ?? where(later.sector)} />;
  const first = props.todayLoaded ? firstOf(tomorrow) : null;
  return first === null ? null : <DoneForToday first={first} />;
}

/** The write a close kept on the phone went as: a no-show refused as early before an outcome says nothing of it. */
const wentAs = (close: KeptClosure) => (close.outcome === null ? "no_show" : "outcome");

/**
 * How a job closed: as its card, the day's list or the phone's outbox says, else as the technician closed it on this
 * phone, kept at the tap. A close can land between two looks at the outbox, and nothing read before it says so. One
 * still in the outbox there was refused: the job is not closed. "Got it" on a refusal lets go of the kept close too.
 */
export function outcomeNow(
  job: Job,
  queued: readonly Queued[],
  heard: Heard | undefined,
  close: KeptClosure | null,
): Outcome | null {
  const progress = { ...job.progress, outcome: job.progress.outcome ?? heard?.outcome ?? null };
  const outcome = outcomeOf({ id: job.id, progress }, queued);
  if (outcome !== null || close === null) return outcome;
  if (queued.some((event) => event.job_id === job.id && event.kind === wentAs(close))) return null;
  return close.outcome === null ? "no_show" : (close.outcome?.outcome ?? null);
}

/** A job that is not closed, with the way back to it. */
function NotClosed({ id }: { id: string }) {
  return (
    <main className={classes(frame.screen, light.paperScreen)} data-look="light">
      <Failed
        message={copy.notClosed}
        retry={copy.backToJob}
        onRetry={() => {
          go(`/jobs/${id}`);
        }}
      />
    </main>
  );
}

export function CloseOut({ id }: { id: string }) {
  const waiting = useOutbox();
  const [loaded, retry] = useJob(id, signatureOf(waiting));
  const [heardHere] = useAsync(keptStates, signatureOf(waiting));
  const states = valueOr(heardHere, null);
  const [day] = useDay(todayInIndia());
  const names = useNames();
  const heading = useScreen(titles.closeOut);

  const readKept = useCallback(async () => ({ close: await keptClosure(id), arrival: await keptArrival(id) }), [id]);
  const [keptHere] = useAsync(readKept);
  const kept = valueOr(keptHere, null);
  const close = kept?.close ?? null;
  // One closed before its outcome, as the phone kept its close.
  const said = close?.outcome ?? null;

  if (loaded.state === "loading") return <ScreenLoading />;
  if (loaded.state === "failed") {
    return <JobFailed failed={loaded} onRetry={retry} />;
  }

  const job = loaded.value;
  const outcome = outcomeNow(job, waiting.events, states?.get(id), waiting.read ? close : null);
  if (outcome === null) {
    // Until the phone's own account is read, nothing says the job is not closed.
    const reading = !waiting.read || [keptHere, heardHere].some((read) => read.state === "pending");
    return reading ? <ScreenLoading /> : <NotClosed id={id} />;
  }

  const who = names.get(id) ?? job.client?.name ?? "";
  const took = tookOf(arrivedAt(job, kept?.arrival ?? null, waiting.events), close?.at ?? null, waiting.events, id);

  const sets = job.progress.steps_done.filter((step) => step === "before_photos" || step === "after_photos").length;
  const queuedFrames = waiting.frames.filter((frame) => frame.job_id === id).length;
  const later = day.state === "loaded" ? nextAfter(day.value, job, states ?? NOTHING_HEARD) : null;
  const early = earlyOf(outcome, said);
  // One closed as "Can't be serviced" sent the photograph of its patch beside its sets.
  const sent = sets * IN_A_SET + (early === "not_serviced" ? 1 : 0);
  const photos = queuedFrames > 0 ? copy.queued(queuedFrames) : copy.sent(sent);
  const closing = waiting.events.some((event) => event.job_id === id && event.kind === "outcome");

  return (
    <main className={classes(frame.screen, light.paperScreen)} data-look="light">
      <section className={styles.closed} data-page-end="">
        <span className={outcome === "no_show" || early !== null ? styles.markQuiet : styles.mark} aria-hidden="true">
          <Icon d={ICONS.tick} size="lg" />
        </span>
        <h1 className={typeLook("page", styles.title)} ref={heading} tabIndex={-1}>
          {titleOf(outcome, early)}
        </h1>
        <p className={typeLook("body", styles.sub)}>
          {copy.sub(who, kindNameLower(job), closedAs(job, outcome, waiting.events, early))}
        </p>
        {outcome === "no_show" && <Evidence job={job} />}
        {early === "not_fitted" && <NotFittedRows job={job} said={said} photos={photos} />}
        {early === "not_serviced" && <NotServicedRows job={job} photos={photos} />}
        {outcome !== "no_show" && early === null && (
          <Rows job={job} took={took} photos={photos} piece={fittedPiece(job, waiting.events)} closing={closing} />
        )}
        {/* A card the phone kept from before one visits names no link. */}
        {(job.one_visit || (changedAt(job) !== null && early === null)) && job.payment_link !== null && (
          <PaymentLink job={job} link={job.payment_link} />
        )}
        {outcome === "partial" && early !== "not_serviced" && <FinishTheWork job={job} closing={closing} />}
        {/* Asked once the close has reached us, which the offer reads. */}
        {outcome === "done" && !closing && job.type === "consultation" && !job.one_visit && <FitToday job={job} />}
        {/* The card names an advance on a demo only. */}
        {outcome === "done" && !closing && job.advance !== null && (
          <AdvanceLink job={job} advance={job.advance} who={who} />
        )}
        <WhatsNext later={later} todayLoaded={day.state === "loaded"} names={names} />
      </section>

      <div className={classes(frame.foot, light.paperFoot, styles.foot)} data-page-foot="">
        <Button
          variant={later?.address === null || later === null ? "primary" : "secondary"}
          size="action"
          className={styles.today}
          onClick={() => {
            go("/");
          }}
        >
          {later === null ? copy.lastJob : copy.next.today}
        </Button>
        {later !== null && <NavigateNext next={later} />}
      </div>
    </main>
  );
}
