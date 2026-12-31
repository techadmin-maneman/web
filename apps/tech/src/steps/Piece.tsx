// Step 4, the hair system, for a replacement and a first fit only, scan-first as the prototype draws it
// (docs/decisions/0270-the-design-checks-api-side.md): what is expected, then its label read by the camera or typed, and
// the piece confirmed; on a replacement the piece that came off is the one the card has on the client's head
// (docs/decisions/0163-pieces-scanned-from-the-kit.md). A consultation and fit in one visit asks first for the client's
// choice (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md), which, where the client pays in their app before
// the fit, goes to them to approve and pay, and the label is read once they have (ADR 0358). "Can't fit today" closes
// the fit from here.

import { Card } from "@maneman/ui/Card";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, unreachable, type EventBody, type Job } from "../api.ts";
import { steps as copy, visit } from "../content.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import type { Queued } from "../store/outbox.ts";
import { CannotFit } from "./CannotFit.tsx";
import { FitApproval, useFitAsk } from "./FitApproval.tsx";
import { fitPaidFor } from "./fit-approval-standing.ts";
import {
  choiceSent,
  DECLINED,
  inKit,
  fitsNothingToday,
  cameOff,
  labelWarning,
  given,
  kitChoices,
  kitMatch,
  labelTaken,
  leftAfter,
  profileToMatch,
  noticeFor,
  opensWithNoLabel,
  pieceBody,
  stillMissing,
  type Choice,
  type LabelChecked,
  type PieceForm,
  type PieceNeed,
} from "./piece-form.ts";
import { ChoiceList, KitPieces, NOT_LOOKED, type Looked, type Marks } from "./PieceFields.tsx";
import { Confirmed, Expected, lineOf, NoLabel, Scanner } from "./PieceScan.tsx";
import { isLabel } from "./label.ts";
import { pieceSent, type PieceSent } from "./sent-before.ts";
import { StepFrame } from "./StepFrame.tsx";
import { useStep } from "./useStep.ts";
import { stoppedOf } from "./stopped.ts";

/** How the step ends: the piece step sent, or the fit closed with "Can't fit today", with why where it was asked. */
type Finish = { readonly piece: EventBody<"piece"> } | { readonly cannotFit: string | null };

/** "Can't fit today": partly done, with no piece of the client's spec to fit, and why. */
const cannotFitClose = (why: string | null): EventBody<"outcome"> => ({
  outcome: "partial",
  reason: "no_piece",
  cannot_fit: true,
  ...(why === null ? {} : { not_fitted_reason: why }),
});

/** The label checked against the pieces we know: a client's fills in its base and lot where none is typed. */
function useLookup(
  job: Job,
  form: { readonly code: string; readonly base: string; readonly lot: string },
  fill: { readonly base: (base: string) => void; readonly lot: (lot: string) => void },
) {
  const [looked, setLooked] = useState<Looked>(NOT_LOOKED);
  const [looking, once] = useOneAtATime();
  const { code, base, lot } = form;
  const { base: fillBase, lot: fillLot } = fill;
  // The label now in the field, so an answer for one taken over since is never put on it.
  const current = useRef(code);
  useEffect(() => {
    current.current = code;
  }, [code]);
  const look = useCallback(
    () =>
      once(async () => {
        const answer = await api.piece(code, job.id);
        if (current.current !== code) return;
        if (answer.ok) {
          setLooked({ state: "found", found: answer.body });
          // Another client's piece is refused, and its base and lot are no part of this job.
          if (!answer.body.belongs_to_this_job) return;
          if (!given(base)) fillBase(answer.body.piece.base ?? "");
          if (!given(lot)) fillLot(answer.body.piece.supplier_lot ?? "");
          return;
        }
        setLooked(unreachable(answer) ? { state: "offline" } : { state: "unknown" });
      }),
    [once, code, job.id, base, lot, fillBase, fillLot],
  );
  // A label is checked as soon as it reads, typed whole or scanned (docs/prompts/tech-redesign.md, "Hair system"); one
  // taken while another was checked, once that check is done.
  useEffect(() => {
    if (isLabel(code) && looked.state === "none" && !looking) void look();
  }, [code, looked.state, looking, look]);
  return { looked, setLooked, looking, look } as const;
}

/** A one visit's decision as it is made: the product, or against the fit, and whether its fit is booked for later. */
function useDecision(sent: PieceSent | null) {
  const [choice, setChoice] = useState<Choice>(choiceSent(sent));
  const [later, setLater] = useState(sent?.later ?? false);
  return [
    { choice, later },
    { choice: setChoice, later: setLater },
  ] as const;
}

type Decision = ReturnType<typeof useDecision>;

/** A one visit's client's choice and when it is fitted, asked first. */
function Asked(props: { job: Job; decided: Decision[0]; decide: Decision[1]; missing: Marks }) {
  const { job, decided, decide } = props;
  return (
    <ChoiceList
      products={job.products}
      choice={decided.choice}
      later={decided.later}
      missing={props.missing}
      canFitToday={decided.choice !== null && inKit(job, decided.choice)}
      onChoose={(choice) => {
        decide.choice(choice);
        // A hair system the kit does not hold cannot be fitted today, so its fit is booked for later.
        if (choice !== DECLINED && !inKit(job, choice)) decide.later(true);
      }}
      onLater={decide.later}
    />
  );
}

/**
 * A one visit's choice, and, where the client pays in their app first, the hair system chosen sent to them to approve
 * and pay: a hair system not paid for is not fitted.
 */
function OneVisitAsk(props: {
  readonly job: Job;
  readonly decided: Decision[0];
  readonly decide: Decision[1];
  /** The ask for the hair system to be paid for first; no standing where the client pays once fitted, or none is. */
  readonly ask: Pick<ReturnType<typeof useFitAsk>, "standing" | "unsent">;
  readonly listen: Listen;
  readonly missing: Marks;
}) {
  const { job, decide, ask } = props;
  return (
    <>
      <Asked job={job} decided={props.decided} decide={decide} missing={props.missing} />
      {ask.standing !== null && (
        <FitApproval
          job={job}
          standing={ask.standing}
          unsent={ask.unsent}
          isMissed={props.missing.at("pay") !== null}
          readAgain={props.listen.readAgain}
          onChange={() => {
            decide.choice(null);
          }}
          onDecline={() => {
            decide.choice(DECLINED);
          }}
          onCannotPay={() => {
            decide.later(true);
          }}
        />
      )}
    </>
  );
}

/** What the step listens with while the client pays: the writes the phone holds, and a read of the card again. */
interface Listen {
  readonly queued: readonly Queued[];
  readonly readAgain: () => void;
}

/**
 * The hair system a one visit's client pays for in their app before it is fitted today, null for none; and whether
 * the fit may start, paid for or with nothing to pay first.
 */
function payFirstOf(job: Job, decided: { readonly choice: Choice; readonly later: boolean }) {
  const { choice, later } = decided;
  const paysFor =
    job.one_visit && job.pay_before_fit && choice !== null && choice !== DECLINED && !later ? choice : null;
  return { paysFor, paid: paysFor === null || fitPaidFor(job, paysFor) };
}

/** What the step still needs, marked where it is asked; nothing while its action sends the ask for payment. */
function needsOf(sends: boolean, paid: boolean, missing: PieceNeed | null) {
  const mark = (need: PieceNeed) => (!sends && paid && missing === need ? "" : null);
  return {
    choice: mark("choice"),
    when: mark("when"),
    pay: sends || paid ? null : "",
    label: mark("label"),
    pick: mark("pick"),
  };
}

/** The step's action, as the ask for the client's payment leaves it: send the ask, or wait for it, else the fit's own. */
function actionOf(ask: ReturnType<typeof useFitAsk>, nothingToday: boolean) {
  return ask.action ?? (nothingToday ? visit.next(copy.checklistTitles.consultation) : undefined);
}

/** What the label's check found, as the step asks it: a piece of another client's is never this one's. */
const checkedOf = (looked: Looked): LabelChecked =>
  looked.state === "found" && !looked.found.belongs_to_this_job ? "another_client" : looked.state;

/** The kit's hair systems whose pieces carry no labels, which a scan cannot find: picked, the label on the piece typed. */
const unlabelledOf = (choices: ReturnType<typeof kitChoices>) =>
  choices.filter(({ hairSystem }) => hairSystem.units.length === 0);

/** The kit's hair systems with a piece free to fit, one of which a piece with no label is picked as. */
const freeOf = (choices: ReturnType<typeof kitChoices>) => choices.filter(({ hairSystem }) => hairSystem.held > 0);

/**
 * The label as read so far: confirmed once it is known, with no signal to check it as typed, saying so; else the
 * scanner, which also says the piece has no label where the kit holds a hair system free to pick in its place; or,
 * with no label, the way back to the scanner, the pick being the kit's list beneath.
 */
function LabelRead(props: {
  readonly job: Job;
  readonly matched: Parameters<typeof kitMatch>[0] & Parameters<typeof labelWarning>[0];
  readonly form: PieceForm;
  readonly read: {
    readonly missing: PieceNeed | null;
    readonly isMissed: boolean;
    readonly looked: Looked;
    readonly looking: boolean;
    readonly isFollowed: boolean;
  };
  readonly cannotFit: ReactNode;
  readonly onCode: (code: string) => void;
  readonly onLook: () => void;
  readonly onNoLabel: (noLabel: boolean) => void;
}) {
  const { job, matched, form, read } = props;
  if (form.noLabel) {
    return (
      <NoLabel
        cannotFit={props.cannotFit}
        onScan={() => {
          props.onNoLabel(false);
        }}
      />
    );
  }
  if (read.missing === null && isLabel(form.code) && read.looked.state !== "offline") {
    return (
      <Confirmed
        code={form.code}
        line={lineOf(job, { choice: form.choice, stock: form.stock, fit: matched.profile?.fit ?? null })}
        matches={kitMatch(matched, form.choice, form.stock)}
        left={leftAfter(job, form.stock)}
        onRescan={() => {
          props.onCode("");
        }}
      />
    );
  }
  return (
    <Scanner
      code={form.code}
      looked={read.looked}
      looking={read.looking}
      warning={labelWarning(matched, form)}
      isFollowed={read.isFollowed}
      isMissed={read.isMissed}
      cannotFit={props.cannotFit}
      onCode={props.onCode}
      onLook={props.onLook}
      onNoLabel={
        freeOf(kitChoices(matched, form.choice)).length === 0
          ? undefined
          : () => {
              props.onNoLabel(true);
            }
      }
    />
  );
}

/**
 * The step's form as the technician fills it in, a refused piece's as it was sent; and a label read or typed taken with
 * what follows it (piece-form's labelTaken).
 */
function usePieceForm(job: Job, sent: PieceSent | null, freeToPick: (choice: Choice) => number) {
  const [code, setCode] = useState(sent?.code ?? "");
  const [picking] = useState(() => opensWithNoLabel(sent, freeToPick(choiceSent(sent))));
  const [noLabel, setNoLabel] = useState(picking);
  const [base, setBase] = useState(sent?.base ?? "");
  const [lot, setLot] = useState(sent?.lot ?? "");
  // A pick with no label that reopens on the scanner keeps none of it, as going back to the scanner keeps none.
  const [stock, setStock] = useState<string | null>(sent?.noLabel === true && !picking ? null : (sent?.stock ?? null));
  const [failure, setFailure] = useState(sent?.failure ?? null);
  // Kept here, as the scanner is drawn afresh when a label confirmed turns out not to be checked.
  const [isFollowed, setFollowed] = useState(false);
  const lookup = useLookup(job, { code, base, lot }, { base: setBase, lot: setLot });
  const [{ choice, later }, decide] = useDecision(sent);
  // The piece that comes off is the one the card has on the client's head from before today.
  const oldCode = cameOff(job)?.piece_code ?? "";
  const form: PieceForm = { code, noLabel, base, lot, stock, oldCode, failure, choice, later };
  const takeLabel = (label: string) => {
    const next = labelTaken(job, stock, label, sent);
    setCode(label);
    setFollowed(given(label));
    lookup.setLooked(NOT_LOOKED);
    setStock(next.stock);
    setBase(next.base);
    setLot(next.lot);
  };
  const lookAgain = () => {
    setFollowed(true);
    void lookup.look();
  };
  // Something else tapped, the step stays where the finger is.
  const elsewhere =
    <T,>(change: (to: T) => void) =>
    (to: T) => {
      setFollowed(false);
      change(to);
    };
  const set = { noLabel: setNoLabel, stock: elsewhere(setStock), failure: setFailure };
  return {
    form,
    lookup: { ...lookup, isFollowed, lookAgain },
    decide: { choice: elsewhere(decide.choice), later: elsewhere(decide.later) },
    set,
    takeLabel,
  };
}

/** The step once the job is in hand: a refused piece starts as it was sent, so nothing is read twice. */
function Fitting({
  job,
  matchTo,
  refused,
  listen,
  onFinish,
  onBack,
}: {
  job: Job;
  /** The profile the kit is matched to: the one the phone holds, else the card's. */
  matchTo: ReturnType<typeof profileToMatch>;
  refused: Queued | null;
  listen: Listen;
  onFinish: (finish: Finish) => Promise<void>;
  onBack: () => void;
}) {
  const matched = { ...job, profile: matchTo };
  const freeToPick = (picked: Choice) => freeOf(kitChoices(matched, picked)).length;
  const { form, lookup, decide, set, takeLabel } = usePieceForm(job, pieceSent(refused), freeToPick);
  const { noLabel, stock, choice, later } = form;
  const { looked, looking, isFollowed, lookAgain } = lookup;
  const missing = stillMissing(form, job, checkedOf(looked));
  const { noLabel: setNoLabel, stock: setStock, failure: setFailure } = set;
  const cannotFit = <CannotFit reasons={job.not_fitted_reasons} onClose={(why) => onFinish({ cannotFit: why })} />;
  const { paysFor, paid } = payFirstOf(job, { choice, later });
  const ask = useFitAsk(job, paysFor, listen);
  const needs = useMissing(needsOf(ask.sends, paid, missing));
  const fitsToday = !fitsNothingToday(form, job) && (!job.one_visit || choice !== null) && paid;

  return (
    <StepFrame
      job={job}
      title={copy.titles.piece}
      action={actionOf(ask, fitsNothingToday(form, job))}
      missing={needs}
      notice={refused === null ? null : stoppedOf(refused, noticeFor(refused.fields, refused.body, freeToPick(choice)))}
      onBack={onBack}
      onAction={() => (ask.sends ? ask.send() : onFinish({ piece: pieceBody(form, job) }))}
    >
      {job.one_visit && (
        <OneVisitAsk job={job} decided={{ choice, later }} decide={decide} ask={ask} listen={listen} missing={needs} />
      )}
      {fitsToday && (
        <>
          <Card>
            <Expected job={job} form={form} fit={matchTo?.fit ?? null} onFailure={setFailure} />
          </Card>
          {/* With no label to read, the hair system is picked from the kit below; either way, no pick is kept over. */}
          <LabelRead
            job={job}
            matched={matched}
            form={form}
            read={{ missing, isMissed: needs.at("label") !== null, looked, looking, isFollowed }}
            cannotFit={cannotFit}
            onCode={takeLabel}
            onLook={lookAgain}
            onNoLabel={(none) => {
              takeLabel("");
              setNoLabel(none);
            }}
          />
        </>
      )}
      {/* Every hair system the kit has free where the piece has no label; else only those whose pieces carry none. */}
      {fitsToday && (
        <KitPieces
          choices={noLabel ? freeOf(kitChoices(matched, choice)) : unlabelledOf(kitChoices(matched, choice))}
          stock={stock}
          pick={noLabel}
          warning={noLabel ? labelWarning(matched, form) : null}
          missed={needs.at("pick")}
          onStock={setStock}
        />
      )}
    </StepFrame>
  );
}

export function Piece({ id }: { id: string }) {
  const { loaded, retry, readAgain, refused, queued, finish, closeWith, back } = useStep(id, "piece");

  if (loaded.state === "loading") return <ScreenLoading />;
  if (loaded.state === "failed") {
    return <JobFailed failed={loaded} onRetry={retry} />;
  }
  const finishing = (done: Finish) =>
    "piece" in done ? finish(done.piece) : closeWith(cannotFitClose(done.cannotFit));
  const job = loaded.value;
  return (
    <Fitting
      job={job}
      matchTo={profileToMatch(job, queued)}
      refused={refused}
      listen={{ queued, readAgain }}
      onFinish={finishing}
      onBack={back}
    />
  );
}
