// Step 6: Done, or Partial with one of ops' reasons (docs/decisions/0087-consumables-and-stock.md). Nothing is chosen
// for the technician, so a gloved tap cannot close a job they have not finished (ADR 0025, "The technician boards").
// A consultation asks at once whether the client goes ahead (docs/decisions/0268-the-visits-design-check.md), and
// closes done.

import { sayKnown, theirs } from "../lang/index.ts";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { Field, TextArea } from "@maneman/ui/Field";
import { SectionHead } from "@maneman/ui/SectionHead";
import { ALERT_MAX_CHARS, HANDOFF_MAX_CHARS } from "@rules/policy/client-record.ts";
import { useEffect, useId, useState } from "react";
import type { EventBody, Job, OutcomeRequest, PartialReason } from "../api.ts";
import { oneVisit, options, signOff, steps as copy, visit } from "../content.ts";
import { GoingAheadRows, Result, Summary } from "./OutcomeParts.tsx";
import { choiceOf, done, type ClientChoice } from "../lib/progress.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import { put } from "../store/db.ts";
import type { Queued } from "../store/outbox.ts";
import { CurrentPatch, usePatchPicked, type PatchPicked } from "./CurrentPatch.tsx";
import { DiscountCode } from "./DiscountCode.tsx";
import { useNextService } from "./NextServiceIn.tsx";
import { forgetDraft, useDraft, type Draft } from "./drafts.ts";
import { OptionsList } from "./OptionsList.tsx";
import { outcomeSent } from "./sent-before.ts";
import { StepFrame } from "./StepFrame.tsx";
import { useStep } from "./useStep.ts";
import { stoppedOf } from "./stopped.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import shared from "./steps.module.css";
import styles from "./outcome.module.css";

type Choice = "done" | "partial" | null;

/**
 * What the dim Next says: what is still to choose. A fit the client has not signed off, nor declined to,
 * waits for that before it closes done (docs/decisions/0254-client-signs-off-the-fit.md).
 */
function stillToChoose(
  choice: Choice,
  waits: {
    readonly unanswered: boolean;
    readonly signOffWaits: boolean;
    readonly whyWaits: boolean;
    /** They have not said whether they wear a patch. */
    readonly wearsUnsaid: boolean;
  },
): string {
  if (choice === null) return copy.outcome.choose;
  if (choice === "done" && waits.signOffWaits) return signOff.unfinished;
  if (choice === "partial") return copy.outcome.pickReason;
  if (waits.unanswered) return copy.outcome.answerFirst;
  if (waits.whyWaits) return copy.outcome.pickWhy;
  return waits.wearsUnsaid ? copy.outcome.sayPatch : copy.outcome.pickPatch;
}

/** The code already on the one visit, in place of the box to type one in. */
function codeSaid(code: NonNullable<Job["discount_code"]>): string {
  return code.given_by === "technician" ? oneVisit.code.applied(code.code) : oneVisit.code.appliedAtBooking(code.code);
}

/** The payment link's line: for the product the client chose, by name, or in general where the phone has no choice. */
function linkNote(job: Job, chosen: Extract<ClientChoice, { product: string }> | null): string {
  if (chosen === null) return oneVisit.closeNote;
  const product = job.products.find((one) => one.tier === chosen.product);
  return oneVisit.linkFor(theirs(product?.name ?? oneVisit.chosenProduct));
}

/** Whether a one visit's client booked the fit for another day, which closes it with nothing to pay now. */
const bookedLater = (choice: ClientChoice | null): choice is Extract<ClientChoice, { fit_later: true }> =>
  choice !== null && "fit_later" in choice;

/**
 * What closing a one visit as done does: ends it as a free consultation, or as one going ahead with the fit to book, or
 * texts the client a payment link.
 */
function OneVisitClose({
  job,
  clientChoice,
  onChecking,
}: {
  job: Job;
  clientChoice: ClientChoice | null;
  onChecking: (checking: boolean) => void;
}) {
  if (clientChoice !== null && "declined" in clientChoice) {
    return <p className={typeLook("body", shared.note)}>{oneVisit.endsAsConsultation}</p>;
  }
  if (bookedLater(clientChoice)) {
    return (
      <p className={typeLook("body", shared.note)}>
        {job.pay_before_fit
          ? oneVisit.endsBookLater
          : oneVisit.endsGoingAhead(theirs(chosenName(job, clientChoice) ?? oneVisit.chosenProduct))}
      </p>
    );
  }
  // Paid for in the client's app before the fit (ADR 0358): no link, and their code was theirs to enter.
  if (job.pay_before_fit) return null;
  const standingCode = job.discount_code;
  return (
    <>
      <p className={typeLook("body", shared.note)}>{linkNote(job, clientChoice)}</p>
      {standingCode === null ? (
        <DiscountCode jobId={job.id} onChecking={onChecking} />
      ) : (
        <p className={typeLook("body", shared.note)}>{codeSaid(standingCode)}</p>
      )}
    </>
  );
}

/** Ops' reasons under a small head, as chips that wrap, one of which may be picked: filled once it is. */
function ReasonList(props: { reasons: Job["partial_reasons"]; picked: string | null; onPick: (id: string) => void }) {
  const headId = useId();
  return (
    <div className={shared.reasons}>
      <p className={typeLook("secondary", classes(strong, shared.reasonHead))} id={headId}>
        {copy.outcome.reason}
      </p>
      <ul className={shared.chips} aria-labelledby={headId}>
        {props.reasons.map((one) => (
          <li key={one.id}>
            <ToggleButton
              filled
              pressed={props.picked === one.id}
              onClick={() => {
                props.onPick(one.id);
              }}
            >
              {sayKnown(one.label)}
            </ToggleButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The product a client chose, by name; null where they chose none, or decided against the fit. */
function chosenName(job: Job, choice: ClientChoice | null): string | null {
  if (choice === null || !("product" in choice)) return null;
  return job.products.find((one) => one.tier === choice.product)?.name ?? null;
}

/**
 * A done close, with what the client said where they were asked: a yes, with the product a consultation's client
 * picked on Options, or a no and the reason picked, which a fit the client declined may leave unpicked.
 */
function doneOf(
  asked: boolean,
  notGoingAhead: boolean,
  lost: string | null,
  choice: ClientChoice | null,
): OutcomeRequest {
  // A one visit's fit booked for another day goes ahead, with the product as the client's pick.
  if (bookedLater(choice)) return { outcome: "done", going_ahead: true, product: choice.product };
  if (!asked) return { outcome: "done" };
  if (!notGoingAhead) {
    const picked = choice !== null && "product" in choice ? { product: choice.product } : {};
    return { outcome: "done", going_ahead: true, ...picked };
  }
  return lost === null
    ? { outcome: "done", going_ahead: false }
    : { outcome: "done", lost_reason: lost, going_ahead: false };
}

/**
 * What the close leaves on the client's record (docs/prompts/tech-redesign.md, "Outcome"): a note for whoever takes the
 * client's next visit, an alert read before every visit, and at a service visit their days to the next
 * (./NextServiceIn.tsx). Each goes with the close only when written; a refused close starts from what it said.
 * `patch`: the one they wear, where the close asks it.
 */
function useCloseNotes(
  job: Job,
  refused: Queued | null,
  sent: { readonly note: string; readonly alert: string } | null,
  patch: PatchPicked,
) {
  const [note, setNote] = useState(sent?.note ?? "");
  const [alert, setAlert] = useState(sent?.alert ?? "");
  const next = useNextService(job, refused);
  const add = (body: OutcomeRequest): OutcomeRequest => ({
    ...next.add(body),
    ...(note.trim() === "" ? {} : { handoff_note: note.trim() }),
    ...(alert.trim() === "" ? {} : { client_alert: alert.trim() }),
    ...(patch === null ? {} : { current_patch: patch }),
  });
  const fields = (
    <div className={styles.notes}>
      {/* Under a section's head, as the prototype draws it, the box named for a screen reader. */}
      <div>
        <SectionHead size="list" title={copy.outcome.nextNote} />
        <Field label={copy.outcome.nextNote} labelHidden className={styles.noteBox}>
          {(control) => (
            <TextArea
              {...control}
              maxLength={HANDOFF_MAX_CHARS}
              rows={3}
              value={note}
              onChange={(event) => {
                setNote(event.currentTarget.value);
              }}
            />
          )}
        </Field>
      </div>
      <Field label={copy.outcome.alert}>
        {(control) => (
          <TextArea
            {...control}
            rows={2}
            maxLength={ALERT_MAX_CHARS}
            value={alert}
            onChange={(event) => {
              setAlert(event.currentTarget.value);
            }}
          />
        )}
      </Field>
    </div>
  );
  return { add, fields, held: next.held, nextService: next.section };
}

/** A consultation's question, asked at once, and with a yes, what the client picked on Options. */
function GoingAhead(props: { answer: boolean | null; pickedName: string | null; onAnswer: (value: boolean) => void }) {
  return (
    <>
      <GoingAheadRows answer={props.answer} onAnswer={props.onAnswer} />
      {props.answer === true && props.pickedName !== null && (
        <p className={typeLook("body", shared.note)}>{copy.outcome.picked(theirs(props.pickedName))}</p>
      )}
    </>
  );
}

/** What the close is: one closing a one visit, a fit the client declined, and whether Done asks why not. */
function closeShape(job: Job, choice: Choice, clientChoice: ClientChoice | null) {
  const closesOneVisit = job.one_visit && choice === "done";
  const declined = clientChoice !== null && "declined" in clientChoice;
  const asksWhy = job.lost_reasons.length > 0 && choice === "done" && (!job.one_visit || declined);
  return { closesOneVisit, declined, asksWhy };
}

/**
 * Whether the close may be sent: a code being checked would change the link closing the visit sends, and a fit not yet
 * signed off waits for that, so Next waits for both.
 */
function readyToClose(state: {
  readonly choice: Choice;
  readonly reason: string | null;
  readonly codeChecking: boolean;
  readonly signOffWaits: boolean;
  readonly unanswered: boolean;
  readonly mustSayWhy: boolean;
  readonly lost: string | null;
  /** The patch they wear is asked, and not picked yet. */
  readonly patchWaits: boolean;
}): boolean {
  if (state.codeChecking) return false;
  if (state.choice === "partial") return state.reason !== null;
  if (state.choice !== "done" || state.patchWaits) return false;
  return !state.signOffWaits && !state.unanswered && (!state.mustSayWhy || state.lost !== null);
}

/**
 * The choice once the job is in hand: a refused outcome starts as it was chosen. What the client chose is a one visit's
 * decision at the hair system, or the product a consultation's client picked on Options, which goes with a yes.
 */
function Choosing({
  job,
  clientChoice,
  signOffWaits = false,
  refused,
  onFinish,
  onBack,
}: {
  job: Job;
  clientChoice: ClientChoice | null;
  signOffWaits?: boolean;
  refused: Queued | null;
  onFinish: (body: EventBody<"outcome">) => Promise<void>;
  onBack: () => void;
}) {
  const sent = outcomeSent(
    refused,
    job.partial_reasons.map((one) => one.id),
  );
  // A consultation closes done: what it asks is whether the client goes ahead.
  const consultation = job.type === "consultation" && !job.one_visit;
  const [choice, setChoice] = useState<Choice>(consultation ? "done" : (sent?.choice ?? null));
  const [reason, setReason] = useState<PartialReason["id"] | null>(sent?.reason ?? null);
  const [codeChecking, setCodeChecking] = useState(false);
  const [goingAhead, setGoingAhead] = useState<boolean | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [patch, setPatch, patchToSend] = usePatchPicked(job, sent?.patch ?? null);

  const { closesOneVisit, declined, asksWhy } = closeShape(job, choice, clientChoice);
  const notGoingAhead = asksWhy && (declined || goingAhead === false);
  // Whoever leaves without one of ours is asked what they wear.
  const notes = useCloseNotes(job, refused, sent, notGoingAhead ? patchToSend : null);
  const patchWaits = notGoingAhead && patchToSend === null;
  // Not now asks why; a fit the client declined offers the reasons, to pick or leave.
  const mustSayWhy = notGoingAhead && !declined;
  // After a consultation the question must be answered: an unanswered one is never recorded as a yes.
  const unanswered = asksWhy && !job.one_visit && goingAhead === null;
  const ready = readyToClose({ choice, reason, codeChecking, signOffWaits, unanswered, mustSayWhy, lost, patchWaits });
  const waits = { unanswered, signOffWaits, whyWaits: mustSayWhy && lost === null, wearsUnsaid: patch.wears === null };
  // The words follow the choice: a one visit closed as done sends the client its payment link.
  const sendsLink = closesOneVisit && !declined && !bookedLater(clientChoice) && !job.pay_before_fit;
  return (
    <StepFrame
      job={job}
      title={copy.titles.outcome}
      action={sendsLink ? copy.outcome.sendLinkAndClose : undefined}
      {...notes.held(ready, stillToChoose(choice, waits))}
      notice={stoppedOf(refused, copy.corrected.other)}
      onBack={onBack}
      onAction={() =>
        choice === "partial" && reason !== null
          ? onFinish(notes.add({ outcome: "partial", reason }))
          : onFinish(notes.add(doneOf(asksWhy, notGoingAhead, lost, clientChoice)))
      }
    >
      {!consultation && (
        <Result
          chosen={choice}
          onChoose={(value) => {
            setChoice(value);
            setReason(null);
            setGoingAhead(null);
            setLost(null);
          }}
        />
      )}
      {closesOneVisit && <OneVisitClose job={job} clientChoice={clientChoice} onChecking={setCodeChecking} />}
      {asksWhy && !job.one_visit && (
        <GoingAhead
          answer={goingAhead}
          pickedName={chosenName(job, clientChoice)}
          onAnswer={(value) => {
            setGoingAhead(value);
            setLost(null);
          }}
        />
      )}
      {notGoingAhead && <ReasonList reasons={job.lost_reasons} picked={lost} onPick={setLost} />}
      {notGoingAhead && <CurrentPatch form={patch} onChange={setPatch} />}
      {choice === "partial" && <ReasonList reasons={job.partial_reasons} picked={reason} onPick={setReason} />}
      {notes.nextService}
      {!consultation && <Summary job={job} />}
      {notes.fields}
    </StepFrame>
  );
}

/** The product a refused close picked, so putting it right starts from it; null for none. */
function pickSent(refused: Queued | null): string | null {
  const sent = refused?.body as { product?: unknown } | null | undefined;
  return typeof sent?.product === "string" ? sent.product : null;
}

/**
 * A consultation's outcome, which opens on its Options (docs/decisions/0247-the-steps-left.md): the pick is kept on the
 * phone as it is made and goes with a yes, while the product is still on the card. A refused close opens on the close.
 */
function ConsultationOutcome({
  job,
  refused,
  draft,
  onFinish,
  onBack,
}: {
  job: Job;
  refused: Queued | null;
  draft: Draft<"options_draft"> | null;
  onFinish: (body: EventBody<"outcome">) => Promise<void>;
  onBack: () => void;
}) {
  const [page, setPage] = useState<"options" | "close">(refused === null ? "options" : "close");
  const [picked, setPicked] = useState<string | null>(() => pickSent(refused) ?? draft?.picked ?? null);

  // Kept as made, and let go once undone: a full phone loses the pick, never the step.
  useEffect(() => {
    const kept =
      picked === null
        ? forgetDraft("options_draft", job.id)
        : put("device", { key: "options_draft", job_id: job.id, picked });
    kept.catch(() => undefined);
  }, [job.id, picked]);

  if (page === "options") {
    return (
      <StepFrame
        key="options"
        job={job}
        title={options.title}
        action={visit.next(copy.titles.outcome)}
        ready
        onBack={onBack}
        onAction={() => {
          setPage("close");
        }}
      >
        <OptionsList job={job} picked={picked} onPick={setPicked} />
      </StepFrame>
    );
  }
  const offered = job.products.some((one) => one.tier === picked);
  return (
    <Choosing
      key="close"
      job={job}
      clientChoice={picked !== null && offered ? { product: picked } : null}
      refused={refused}
      onFinish={(body) => {
        forgetDraft("options_draft", job.id).catch(() => undefined);
        return onFinish(body);
      }}
      onBack={() => {
        setPage("options");
      }}
    />
  );
}

export function Outcome({ id }: { id: string }) {
  const { loaded, retry, refused, queued, finish, back } = useStep(id, "outcome");
  const kept = useDraft("options_draft", id);

  if (loaded.state === "loading" || !kept.read) return <ScreenLoading />;
  if (loaded.state === "failed") {
    return <JobFailed failed={loaded} onRetry={retry} />;
  }
  const job = loaded.value;
  if (job.type === "consultation" && !job.one_visit) {
    return <ConsultationOutcome job={job} refused={refused} draft={kept.draft} onFinish={finish} onBack={back} />;
  }
  return (
    <Choosing
      job={job}
      clientChoice={choiceOf(job, queued)}
      signOffWaits={job.steps.includes("sign_off") && !done(job, queued).has("sign_off")}
      refused={refused}
      onFinish={finish}
      onBack={back}
    />
  );
}
