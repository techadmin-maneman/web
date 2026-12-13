// Closing a visit by hand from the console, for work done whose record was lost with the technician's phone before it
// reached us. Ops say how it went, when the work began and ended on the visit's own day, and how they know; and, at a
// consultation and fit in one visit, what the client chose (./CloseVisitChoice.tsx; src/routes/ops/visit-changes.ts).
// No board draws it.

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Drawer } from "@maneman/ui/Drawer";
import { ChoiceGroup, Field, Radio, TextArea } from "@maneman/ui/Field";
import { TimeInput } from "@maneman/ui/TimeInput";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useId, useState } from "react";
import { type CloseAsks, type HandClose } from "../api.ts";
import { clients, CLOSE } from "../content.ts";
import shared from "./visit-dialog.module.css";
import { FormActions } from "@maneman/ui/FormActions";
import form from "@maneman/ui/forms.module.css";
import { FormRefusal, Refusal } from "@maneman/ui/Refusal";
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

function OutcomeChoice({ outcome, onChoose }: { outcome: Outcome; onChoose: (outcome: Outcome) => void }) {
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
  busy: boolean;
  onTime: (time: string) => void;
}) {
  return (
    <Field label={props.label} error={props.error}>
      {(control) => (
        <TimeInput
          {...control}
          value={props.value}
          disabled={props.busy}
          onChange={(event) => {
            props.onTime(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

interface ClosingProps {
  visitId: string;
  date: string;
  onClosed: (outcome: Outcome) => void;
}

function ClosingForm({ visitId, date, asks, onClosed }: ClosingProps & { asks: CloseAsks }) {
  const [outcome, setOutcome] = useState<Outcome>("done");
  const [choice, setChoice] = useState<ClientChoice | null>(null);
  const [started, setStarted] = useState("");
  const [ended, setEnded] = useState("");
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  // A no-show's times are the technician's check-in and its wait.
  const timed = outcome !== "no_show";
  // Only a visit closed as done settles what was fitted: any other is followed up.
  const fit = outcome === "done" ? asks.fit : null;
  const chosen = fit === null ? null : choice;
  const ready =
    (!timed || (started !== "" && ended !== "")) && reason.trim() !== "" && (fit === null || chosen !== null);

  const close = () =>
    once(async () => {
      setFailure(null);
      const answer = await clientsApi.closeVisit(visitId, {
        outcome,
        ...(timed ? { started_at: instantOf(date, started), ended_at: instantOf(date, ended) } : {}),
        ...(chosen === null ? {} : { choice: chosen }),
        reason: reason.trim(),
      });
      if (answer.ok) onClosed(outcome);
      else setFailure({ code: answer.code, fields: answer.fields });
    });

  const timeOf = (box: string) => ({ error: boxError(ERRORS, failure, box), busy });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void close();
      }}
    >
      <OutcomeChoice outcome={outcome} onChoose={setOutcome} />
      {fit !== null && (
        <CloseVisitChoice
          fit={fit}
          choice={choice}
          busy={busy}
          error={boxError(ERRORS, failure, "choice")}
          onChoose={setChoice}
        />
      )}
      <div className={form.fields}>
        {timed && (
          <>
            <WorkTime {...timeOf("started_at")} label={copy.started} value={started} onTime={setStarted} />
            <WorkTime {...timeOf("ended_at")} label={copy.ended} value={ended} onTime={setEnded} />
          </>
        )}
        <Field label={copy.reason} error={boxError(ERRORS, failure, "reason")}>
          {(control) => (
            <TextArea
              {...control}
              className={shared.reason}
              maxLength={REASON_MAX_CHARS}
              value={reason}
              disabled={busy}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <FormActions>
        <SubmitButton busy={busy} disabled={!ready}>
          {busy ? copy.closing : copy.confirm}
        </SubmitButton>
      </FormActions>
      <FormRefusal className={shared.error} errors={ERRORS} failure={failure} boxes={BOXES} />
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
  if (asks.state === "loading") return <p className={shared.note}>{copy.loading}</p>;
  if (asks.state === "loaded") return <ClosingForm {...props} asks={asks.value} />;
  const unreadable = unreadableOf(asks.code);
  return (
    <div>
      <Refusal className={shared.error} said={unreadable.said} />
      {!unreadable.final && (
        <FormActions>
          <Button icon={ACTION_ICONS.refreshCw} variant="outline" size="small" onClick={readAgain}>
            {copy.retry}
          </Button>
        </FormActions>
      )}
    </div>
  );
}

/** The panel ops close one visit by hand in. Closing the panel says whether the visit was closed. */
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
  const [closed, setClosed] = useState<Outcome | null>(null);
  const dismiss = () => {
    onClose(closed !== null);
  };
  return (
    <Drawer titleId="close-visit-title" title={copy.title(name)} close={CLOSE} onDismiss={dismiss}>
      {closed === null ? (
        <Body visitId={visitId} date={date} onClosed={setClosed} />
      ) : (
        <InlineMessage tone="saved">{copy.done[closed]}</InlineMessage>
      )}
    </Drawer>
  );
}
