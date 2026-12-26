// Closing a visit by hand from the console, for work done whose record was lost with the technician's phone before it
// reached us. Ops say how it went, when the work began and ended on the visit's own day, and how they know; and, at a
// consultation and fit in one visit, what the client chose (./CloseVisitChoice.tsx; src/routes/ops/visit-changes.ts).
// No board draws it.

import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { Drawer } from "@maneman/ui/Drawer";
import { ChoiceGroup, Field, Radio, TextArea } from "@maneman/ui/Field";
import { TimePicker } from "@maneman/ui/TimePicker";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useId, useState } from "react";
import { type CloseAsks, type HandClose } from "../api.ts";
import { clients, CLOSE } from "../content.ts";
import { WAITING_FOR } from "../content/common.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./visit-dialog.module.css";
import { FormActions } from "@maneman/ui/FormActions";
import form from "@maneman/ui/forms.module.css";
import { FormRefusal, Refusal } from "@maneman/ui/Refusal";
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

function OutcomeChoice(props: { outcome: Outcome; busy: boolean; onChoose: (outcome: Outcome) => void }) {
  const { outcome, busy, onChoose } = props;
  const id = useId();
  return (
    <ChoiceGroup legend={copy.outcome} disabled={busy}>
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
  busy: boolean;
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
          disabled={props.busy}
          onTime={props.onTime}
        />
      )}
    </Field>
  );
}

/** What the close still waits for, the first of them as the panel asks it; null once it can be sent. */
function missingOf(waits: { choice: boolean; times: boolean; reason: boolean }): string | null {
  if (waits.choice) return copy.waits.choice;
  if (waits.times) return copy.waits.times;
  return waits.reason ? WAITING_FOR.reason : null;
}

interface ClosingProps {
  visitId: string;
  date: string;
  onClosed: (outcome: Outcome) => void;
  /** The close begun, and answered. */
  onSending: (sending: boolean) => void;
}

/** The close as ops fill it in and send it, its choice asked again where the visit has changed since the panel opened. */
function useClosing({ visitId, date, asks, onClosed, onSending }: ClosingProps & { asks: CloseAsks }) {
  const [fitAsked, setFitAsked] = useState(asks.fit);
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
  const fit = outcome === "done" ? fitAsked : null;
  const chosen = fit === null ? null : choice;
  const missing = missingOf({
    choice: fit !== null && chosen === null,
    times: timed && (started === "" || ended === ""),
    reason: reason.trim() === "",
  });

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
    setFailure(null);
    const answer = await clientsApi.closeVisit(visitId, {
      outcome,
      ...(timed ? { started_at: instantOf(date, started), ended_at: instantOf(date, ended) } : {}),
      ...(chosen === null ? {} : { choice: chosen }),
      reason: reason.trim(),
    });
    if (answer.ok) onClosed(outcome);
    else if (answer.fields.includes("choice")) await askAgain();
    else setFailure({ code: answer.code, fields: answer.fields });
  };

  const close = () =>
    once(async () => {
      onSending(true);
      try {
        await send();
      } finally {
        onSending(false);
      }
    });

  const choose = (next: ClientChoice) => {
    setChoice(next);
    setFailure((last) => (last?.fields?.includes("choice") === true ? null : last));
  };
  return {
    ...{ outcome, setOutcome, fit, choice, choose, timed, started, setStarted, ended, setEnded, reason, setReason },
    ...{ failure, missing, busy, close },
  };
}

function ClosingForm(props: ClosingProps & { asks: CloseAsks }) {
  const closing = useClosing(props);
  const { outcome, fit, failure, missing, busy } = closing;
  const timeOf = (box: string) => ({ error: boxError(ERRORS, failure, box), busy });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void closing.close();
      }}
    >
      <OutcomeChoice outcome={outcome} busy={busy} onChoose={closing.setOutcome} />
      {fit !== null && (
        <CloseVisitChoice
          fit={fit}
          choice={closing.choice}
          busy={busy}
          error={boxError(ERRORS, failure, "choice")}
          onChoose={closing.choose}
        />
      )}
      <div className={form.fields}>
        {closing.timed && (
          <>
            <WorkTime
              {...timeOf("started_at")}
              label={copy.started}
              value={closing.started}
              onTime={closing.setStarted}
            />
            <WorkTime
              {...timeOf("ended_at")}
              label={copy.ended}
              start={closing.started}
              value={closing.ended}
              onTime={closing.setEnded}
            />
          </>
        )}
        <Field label={copy.reason} error={boxError(ERRORS, failure, "reason")}>
          {(control) => (
            <TextArea
              {...control}
              className={shared.reason}
              maxLength={REASON_MAX_CHARS}
              value={closing.reason}
              disabled={busy}
              onChange={(event) => {
                closing.setReason(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <FormActions>
        <CancelButton />
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          busyLabel={copy.closing}
          disabled={missing !== null}
          aria-describedby={describedBy("close-visit-waits", missing !== null)}
        >
          {copy.confirm}
        </Button>
      </FormActions>
      <Missing id="close-visit-waits" what={missing} />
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

/**
 * The panel ops close one visit by hand in. Closing the panel says whether the visit was closed, so it stays open while
 * the close is on its way: neither the cross nor Escape closes it.
 */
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
  const [sending, setSending] = useState(false);
  const dismiss = () => {
    onClose(closed !== null);
  };
  return (
    <Drawer titleId="close-visit-title" title={copy.title(name)} close={sending ? null : CLOSE} onDismiss={dismiss}>
      {closed === null ? (
        <Body visitId={visitId} date={date} onClosed={setClosed} onSending={setSending} />
      ) : (
        <InlineMessage tone="saved">{copy.done[closed]}</InlineMessage>
      )}
    </Drawer>
  );
}
