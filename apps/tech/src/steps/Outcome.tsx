// Step 6: Done, or Partial with one of ops' reasons (docs/decisions/0087-consumables-and-stock.md). Nothing is chosen
// for the technician, so a gloved tap cannot close a job they have not finished (ADR 0025, "The technician boards").
// A consultation asks at once whether the client goes ahead (docs/decisions/0268-the-visits-design-check.md), and
// closes done.

import { theirs } from "../lang/index.ts";
import { Card } from "@maneman/ui/Card";
import { useMissing } from "@maneman/ui/useMissing";
import { Field, TextArea } from "@maneman/ui/Field";
import { SectionHead } from "@maneman/ui/SectionHead";
import { ALERT_MAX_CHARS, HANDOFF_MAX_CHARS } from "@rules/policy/client-record.ts";
import { useEffect, useState } from "react";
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
import { Chips } from "./ProfileFields.tsx";
import { OptionsList } from "./OptionsList.tsx";
import { outcomeSent } from "./sent-before.ts";
import { StepFrame } from "./StepFrame.tsx";
import { usePages } from "./usePages.ts";
import { useStep } from "./useStep.ts";
import { linkNote, useAskedFirst } from "./sends-link.tsx";
import { stoppedOf } from "./stopped.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./steps.module.css";
import styles from "./outcome.module.css";

type Choice = "done" | "partial" | null;

/** The code already on the one visit, in place of the box to type one in. */
function codeSaid(code: NonNullable<Job["discount_code"]>): string {
  return code.given_by === "technician" ? oneVisit.code.applied(code.code) : oneVisit.code.appliedAtBooking(code.code);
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
    return (
      <Card>
        <p className={typeLook("body", shared.note)}>{oneVisit.endsAsConsultation}</p>
      </Card>
    );
  }
  if (bookedLater(clientChoice)) {
    return (
      <Card>
        <p className={typeLook("body", shared.note)}>
          {job.pay_before_fit
            ? oneVisit.endsBookLater
            : oneVisit.endsGoingAhead(theirs(chosenName(job, clientChoice) ?? oneVisit.chosenProduct))}
        </p>
      </Card>
    );
  }
  // Paid for in the client's app before the fit (ADR 0358): no link, and their code was theirs to enter.
  if (job.pay_before_fit) return null;
  const standingCode = job.discount_code;
  return (
    <Card>
      <p className={typeLook("body", shared.note)}>{linkNote(job, clientChoice)}</p>
      {standingCode === null ? (
        <DiscountCode jobId={job.id} onChecking={onChecking} />
      ) : (
        <p className={typeLook("body", shared.note)}>{codeSaid(standingCode)}</p>
      )}
    </Card>
  );
}

/** Ops' reasons in a card, one of which may be picked. */
function ReasonList(props: {
  options: Job["partial_reasons"];
  picked: string | null;
  isMissed: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <Chips
      title={copy.outcome.reason}
      options={props.options}
      isChosen={(id) => id === props.picked}
      onChoose={props.onPick}
      isMissed={props.isMissed}
    />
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
    <Card>
      <div className={shared.stack}>
        {/* Under a section's head, as the prototype draws it, the box named for a screen reader. */}
        <div>
          <SectionHead title={copy.outcome.nextNote} stands="plain" />
          <Field label={copy.outcome.nextNote} labelHidden className={styles.noteBox}>
            {(control) => (
              <TextArea
                {...control}
                maxLength={HANDOFF_MAX_CHARS}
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
              maxLength={ALERT_MAX_CHARS}
              value={alert}
              onChange={(event) => {
                setAlert(event.currentTarget.value);
              }}
            />
          )}
        </Field>
      </div>
    </Card>
  );
  return { add, fields, daysWrong: next.daysWrong, nextService: next.section };
}

/** A consultation's question, asked at once, and with a yes, what the client picked on Options. */
function GoingAhead(props: {
  answer: boolean | null;
  pickedName: string | null;
  missed: string | null;
  onAnswer: (value: boolean) => void;
}) {
  return (
    <Card>
      <GoingAheadRows answer={props.answer} missed={props.missed} onAnswer={props.onAnswer} />
      {props.answer === true && props.pickedName !== null && (
        <p className={typeLook("body", shared.note)}>{copy.outcome.picked(theirs(props.pickedName))}</p>
      )}
    </Card>
  );
}

/**
 * What the close is: one closing a one visit, a fit the client declined, whether Done asks why not, and whether it sends
 * the client their payment link.
 */
function closeShape(job: Job, choice: Choice, clientChoice: ClientChoice | null) {
  const closesOneVisit = job.one_visit && choice === "done";
  const declined = clientChoice !== null && "declined" in clientChoice;
  const asksWhy = job.lost_reasons.length > 0 && choice === "done" && (!job.one_visit || declined);
  const sendsLink = closesOneVisit && !declined && !bookedLater(clientChoice) && !job.pay_before_fit;
  return { closesOneVisit, declined, asksWhy, sendsLink };
}

/** What the close still needs, in the order the screen asks it: "" marks a question, words say what Done waits for. */
function closeNeeds(state: {
  readonly choice: Choice;
  readonly reason: string | null;
  /** The client has neither signed off the fit nor declined to (docs/decisions/0254-client-signs-off-the-fit.md). */
  readonly signOffWaits: boolean;
  readonly unanswered: boolean;
  readonly whyWaits: boolean;
  /** Whether they wear a patch is asked, and not said; and of one they wear, its type. */
  readonly wearsWaits: boolean;
  readonly typeWaits: boolean;
  readonly daysWrong: boolean;
}) {
  const mark = (isWaiting: boolean) => (isWaiting ? "" : null);
  return {
    result: mark(state.choice === null),
    signOff: state.choice === "done" && state.signOffWaits ? signOff.waiting : null,
    reason: mark(state.choice === "partial" && state.reason === null),
    goingAhead: mark(state.unanswered),
    why: mark(state.whyWaits),
    wears: mark(state.wearsWaits),
    type: mark(state.typeWaits),
    days: mark(state.daysWrong),
  };
}

/** What is chosen on the close, a refused one's as it was chosen, with what is still missing and what it sends. */
function useChoosing(job: Job, clientChoice: ClientChoice | null, signOffWaits: boolean, refused: Queued | null) {
  const sent = outcomeSent(
    refused,
    job.partial_reasons.map((one) => one.id),
  );
  // A consultation closes done: what it asks is whether the client goes ahead.
  const consultation = job.type === "consultation" && !job.one_visit;
  const [choice, setChoice] = useState<Choice>(consultation ? "done" : (sent?.choice ?? null));
  const [reason, setReason] = useState<PartialReason["id"] | null>(consultation ? null : (sent?.reason ?? null));
  const [codeChecking, setCodeChecking] = useState(false);
  const [goingAhead, setGoingAhead] = useState<boolean | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [patch, setPatch, patchToSend] = usePatchPicked(job, sent?.patch ?? null);

  const { closesOneVisit, declined, asksWhy, sendsLink } = closeShape(job, choice, clientChoice);
  const notGoingAhead = asksWhy && (declined || goingAhead === false);
  // Whoever leaves without one of ours is asked what they wear.
  const notes = useCloseNotes(job, refused, sent, notGoingAhead ? patchToSend : null);
  // Not now asks why; a fit the client declined offers the reasons, to pick or leave.
  const mustSayWhy = notGoingAhead && !declined;
  // After a consultation the question must be answered: an unanswered one is never recorded as a yes.
  const unanswered = asksWhy && !job.one_visit && goingAhead === null;
  const missing = useMissing(
    closeNeeds({
      choice,
      reason,
      signOffWaits,
      unanswered,
      whyWaits: mustSayWhy && lost === null,
      wearsWaits: notGoingAhead && patch.wears === null,
      typeWaits: notGoingAhead && patch.wears !== null && patchToSend === null,
      daysWrong: notes.daysWrong,
    }),
  );
  const partial = reason === null ? null : ({ outcome: "partial", reason } as const);
  const body = partial ?? doneOf(asksWhy, notGoingAhead, lost, clientChoice);
  const choose = (value: Choice) => {
    setChoice(value);
    setReason(null);
    setGoingAhead(null);
    setLost(null);
  };
  const answer = (value: boolean) => {
    setGoingAhead(value);
    setLost(null);
  };
  return {
    ...{ consultation, choice, choose, reason, setReason, goingAhead, answer, lost, setLost, patch, setPatch },
    ...{ closesOneVisit, asksWhy, sendsLink, notGoingAhead, codeChecking, setCodeChecking, notes, missing, body },
  };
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
  const is = useChoosing(job, clientChoice, signOffWaits, refused);
  const { consultation, choice, asksWhy, sendsLink, notGoingAhead, notes, missing } = is;
  const [finish, question] = useAskedFirst({ job, clientChoice, sendsLink, onFinish });
  return (
    <StepFrame
      job={job}
      title={copy.titles.outcome}
      action={sendsLink ? copy.outcome.sendLinkAndClose : undefined}
      missing={missing}
      checking={is.codeChecking}
      notice={stoppedOf(refused, copy.corrected.other)}
      onBack={onBack}
      onAction={() => finish(notes.add(is.body))}
    >
      {!consultation && (
        <Result chosen={choice} missed={missing.at("result") ?? missing.at("signOff")} onChoose={is.choose} />
      )}
      {is.closesOneVisit && <OneVisitClose job={job} clientChoice={clientChoice} onChecking={is.setCodeChecking} />}
      {asksWhy && !job.one_visit && (
        <GoingAhead
          answer={is.goingAhead}
          pickedName={chosenName(job, clientChoice)}
          missed={missing.at("goingAhead")}
          onAnswer={is.answer}
        />
      )}
      {notGoingAhead && (
        <ReasonList
          options={job.lost_reasons}
          picked={is.lost}
          onPick={is.setLost}
          isMissed={missing.at("why") !== null}
        />
      )}
      {notGoingAhead && <CurrentPatch form={is.patch} missing={missing} onChange={is.setPatch} />}
      {choice === "partial" && (
        <ReasonList
          options={job.partial_reasons}
          picked={is.reason}
          onPick={is.setReason}
          isMissed={missing.at("reason") !== null}
        />
      )}
      {notes.nextService(missing.at("days") !== null)}
      {!consultation && <Summary job={job} />}
      {notes.fields}
      {question}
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
  const { page, next, before } = usePages(refused === null ? 0 : 1, 1);
  const [picked, setPicked] = useState<string | null>(() => pickSent(refused) ?? draft?.picked ?? null);

  // Kept as made, and let go once undone: a full phone loses the pick, never the step.
  useEffect(() => {
    const kept =
      picked === null
        ? forgetDraft("options_draft", job.id)
        : put("device", { key: "options_draft", job_id: job.id, picked });
    kept.catch(() => undefined);
  }, [job.id, picked]);

  if (page === 0) {
    return (
      <StepFrame
        key="options"
        job={job}
        title={options.title}
        action={visit.next(copy.titles.outcome)}
        onBack={onBack}
        onAction={next}
      >
        <Card>
          <div className={shared.stack}>
            <OptionsList job={job} picked={picked} onPick={setPicked} />
          </div>
        </Card>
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
      onFinish={onFinish}
      onBack={before}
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
