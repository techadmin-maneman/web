// Closing a visit by hand from the console, for work done whose record was lost with the technician's phone before it
// reached us. Ops say how it went, when the work began and ended on the visit's own day, and how they know; and, at a
// consultation and fit in one visit, what the client chose (./CloseVisitChoice.tsx; src/routes/ops/visit-changes.ts).
// No board draws it.

import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { ChoiceGroup, Field, Radio, TextArea } from "@maneman/ui/Field";
import { TimePicker } from "@maneman/ui/TimePicker";
import { useMissing } from "@maneman/ui/useMissing";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { useAsk } from "../lib/ask.ts";
import { useCallback, useEffect, useId, useState } from "react";
import { type CloseAsks, type HandClose } from "../api.ts";
import { clients } from "../content.ts";
import { WAITING_FOR } from "../content/common.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./visit-dialog.module.css";
import { ActionBar } from "@maneman/ui/ActionBar";
import form from "@maneman/ui/forms.module.css";
import { Refused, Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { Failed } from "@maneman/ui/States";
import { clientsApi } from "./clients-api.ts";
import { CloseVisitChoice, type ClientChoice } from "./CloseVisitChoice.tsx";

const copy = clients.visits.handClose;

type Outcome = HandClose["outcome"];

const OUTCOMES: readonly Outcome[] = ["done", "partial", "no_show"];

/** "09:20" on an India date, as the instant the API takes. */
const instantOf = (date: string, time: string): string => new Date(`${date}T${time}:00+05:30`).toISOString();

/** A refusal in the console's words, a time the API refused said as the times are. */
const ERRORS = { ...copy.errors, started_at: copy.errors.times, ended_at: copy.errors.times };
const BOXES = ["started_at", "ended_at", "reason", "choice"];

function OutcomeChoice(props: { outcome: Outcome; onChoose: (outcome: Outcome) => void }) {
  const { outcome, onChoose } = props;
  const id = useId();
  return (
    <ChoiceGroup legend={copy.outcome}>
      {OUTCOMES.map((each) => (
        <Radio
          key={each}
          label={copy.outcomes[each]}
          name={`${id}-outcome`}
          checked={outcome === each}
          onChange={() => {
            onChoose(each);
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

/** When the work began or ended, on the visit's day. */
function WorkTime(props: {
  label: string;
  error: string | null;
  value: string;
  /** For the end, when the work began. */
  start?: string;
  onTime: (time: string) => void;
}) {
  return (
    <Field label={props.label} error={props.error}>
      {(control) => (
        <TimePicker
          {...control}
          label={props.label}
          now
          start={props.start}
          value={props.value}
          onTime={props.onTime}
        />
      )}
    </Field>
  );
}

/** The times' words are said once, at the first of the two still empty. */
const endWords = (started: string) => (started === "" ? "" : copy.waits.times);

/** What the close still waits for, by box. */
const needsOf = (at: { choice: boolean; timed: boolean; started: string; ended: string; reason: string }) => ({
  choice: at.choice ? copy.waits.choice : null,
  started_at: at.timed && at.started === "" ? copy.waits.times : null,
  ended_at: at.timed && at.ended === "" ? endWords(at.started) : null,
  reason: at.reason.trim() === "" ? WAITING_FOR.reason : null,
});

interface ClosingProps {
  visitId: string;
  date: string;
  onClosed: (outcome: Outcome) => void;
}

/** The close as ops fill it in and send it, its choice asked again where the visit has changed since the panel opened. */
function useClosing({ visitId, date, asks, onClosed }: ClosingProps & { asks: CloseAsks }) {
  const [fitAsked, setFitAsked] = useState(asks.fit);
  const [outcome, setOutcome] = useState<Outcome>("done");
  const [choice, setChoice] = useState<ClientChoice | null>(null);
  const [started, setStarted] = useState("");
  const [ended, setEnded] = useState("");
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const question = useAsk();
  // A no-show's times are the technician's check-in and its wait.
  const timed = outcome !== "no_show";
  // Only a visit closed as done settles what was fitted: any other is followed up.
  const fit = outcome === "done" ? fitAsked : null;
  const chosen = fit === null ? null : choice;
  const missing = useMissing(
    needsOf({ choice: fit !== null && chosen === null, timed, started, ended, reason }),
    (box) => boxError(ERRORS, failure, box),
  );

  /** The choice was one of those offered as the panel opened, so a visit that refuses it has changed. */
  const askAgain = async () => {
    const now = await clientsApi.closeAsks(visitId);
    if (!now.ok) {
      setFailure({ code: now.code, fields: now.fields });
      return;
    }
    setFitAsked(now.body.fit);
    setChoice(null);
    setFailure(now.body.fit === null ? { code: "settled" } : { code: "invalid_request", fields: ["choice"] });
  };

  const send = async () => {
    const answer = await clientsApi.closeVisit(visitId, {
      outcome,
      ...(timed ? { started_at: instantOf(date, started), ended_at: instantOf(date, ended) } : {}),
      ...(chosen === null ? {} : { choice: chosen }),
      reason: reason.trim(),
    });
    if (answer.ok) onClosed(outcome);
    else if (answer.fields.includes("choice")) {
      await askAgain();
      question.close();
    } else return errorText(ERRORS, answer);
    return null;
  };

  const choose = (next: ClientChoice) => {
    setChoice(next);
    setFailure((last) => (last?.fields?.includes("choice") === true ? null : last));
  };
  return {
    ...{ outcome, setOutcome, fit, choice, choose, timed, started, setStarted, ended, setEnded, reason, setReason },
    ...{ failure, missing, question, send },
  };
}

function ClosingForm(props: ClosingProps & { asks: CloseAsks }) {
  const closing = useClosing(props);
  const { outcome, fit, failure, missing, question } = closing;
  return (
    <form onSubmit={missing.press(question.ask)}>
      <OutcomeChoice outcome={outcome} onChoose={closing.setOutcome} />
      {fit !== null && (
        <CloseVisitChoice fit={fit} choice={closing.choice} error={missing.at("choice")} onChoose={closing.choose} />
      )}
      <div className={form.fields}>
        {closing.timed && (
          <>
            <WorkTime
              error={missing.at("started_at")}
              label={copy.started}
              value={closing.started}
              onTime={closing.setStarted}
            />
            <WorkTime
              error={missing.at("ended_at")}
              label={copy.ended}
              start={closing.started}
              value={closing.ended}
              onTime={closing.setEnded}
            />
          </>
        )}
        <Field label={copy.reason} error={missing.at("reason")}>
          {(control) => (
            <TextArea
              {...control}
              className={shared.reason}
              maxLength={REASON_MAX_CHARS}
              value={closing.reason}
              onChange={(event) => {
                closing.setReason(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <Refused className={shared.error} errors={ERRORS} failed={failure} boxes={BOXES} />
      <ActionBar cancel={<CancelButton />}>
        <Button type="submit" variant="primary">
          {copy.confirm}
        </Button>
      </ActionBar>
      {question.asking && (
        <ConfirmSheet
          act="visit.close"
          title={copy.ask}
          yes={copy.confirm}
          sending={copy.closing}
          onYes={closing.send}
          onNo={question.close}
        />
      )}
    </form>
  );
}

type Read =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly code: string }
  | { readonly state: "loaded"; readonly value: CloseAsks };

/** What the close must say, read when the panel opens. */
function useAsks(visitId: string): readonly [Read, () => void] {
  const [asks, setAsks] = useState<Read>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void clientsApi.closeAsks(visitId).then((answer) => {
      if (!current) return;
      setAsks(answer.ok ? { state: "loaded", value: answer.body } : { state: "failed", code: answer.code });
    });
    return () => {
      current = false;
    };
  }, [visitId, attempt]);

  const readAgain = useCallback(() => {
    setAsks({ state: "loading" });
    setAttempt((count) => count + 1);
  }, []);
  return [asks, readAgain] as const;
}

/** Why what the close asks could not be read, and whether reading it again could help. */
function unreadableOf(code: string): { readonly said: string; readonly final: boolean } {
  const final = code === "not_found" || code === "not_permitted";
  return { said: final || code === "offline" ? errorText(ERRORS, { code }) : copy.unreadable, final };
}

function Body(props: ClosingProps) {
  const [asks, readAgain] = useAsks(props.visitId);
  if (asks.state === "loading") {
    return (
      <p className={typeLook("body", shared.note)} role="status">
        {copy.loading}
      </p>
    );
  }
  if (asks.state === "loaded") return <ClosingForm {...props} asks={asks.value} />;
  const unreadable = unreadableOf(asks.code);
  if (unreadable.final) return <Refusal className={shared.error} said={unreadable.said} />;
  return <Failed className={shared.unread} message={unreadable.said} retry={copy.retry} onRetry={readAgain} />;
}

/** Where ops close one visit by hand: a step of the drawer it stands in, else a drawer of its own. It closes once the visit is, and the message says how. */
export function CloseVisit({
  visitId,
  name,
  date,
  onClose,
}: {
  visitId: string;
  name: string;
  /** The visit's India date, which the times are on. */
  date: string;
  onClose: (closed: boolean) => void;
}) {
  return (
    <DrawerStep
      titleId="close-visit-title"
      title={copy.title(name)}
      onBack={() => {
        onClose(false);
      }}
    >
      <Body
        visitId={visitId}
        date={date}
        onClosed={(outcome) => {
          say({ words: copy.done[outcome] });
          onClose(true);
        }}
      />
    </DrawerStep>
  );
}
