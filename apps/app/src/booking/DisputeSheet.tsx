// Dispute this charge (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md): the client says, in their words,
// why a missed visit's charge is wrong, once a charge, and ops refund or uphold it. It takes the note sheet's frame.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { DISPUTE_REASON_MAX_CHARS } from "@rules/policy/no-show.ts";
import { Button } from "@maneman/ui/Button";
import { Sheet } from "@maneman/ui/Sheet";
import { useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { ActionWithMissing } from "../frame/ActionWithMissing.tsx";
import { booking, dispute as copy, missing } from "../content.ts";
import { classes } from "@maneman/ui/classes";
import styles from "./booking.module.css";
import { Field, TextArea } from "@maneman/ui/Field";

type Step = "writing" | "sent" | "already" | "closed" | "failed";

/** The refusals the sheet answers in words of its own; any other is "failed". */
const REFUSALS: Readonly<Record<string, Step>> = { already_disputed: "already", dispute_window_closed: "closed" };

/** The box for what they write. */
function Words({ text, onText }: { text: string; onText: (text: string) => void }) {
  return (
    <Field className={styles.noteField} label={copy.label}>
      {(control) => (
        <TextArea
          {...control}
          count
          required
          maxLength={DISPUTE_REASON_MAX_CHARS}
          value={text}
          onChange={(event) => {
            onText(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

export function DisputeSheet(props: { visitId: string; onClose: (disputed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const formId = useId();
  const [text, setText] = useState("");
  const [step, setStep] = useState<Step>("writing");
  const [busy, once] = useOneAtATime();

  const close = () => dialog.current?.close();

  const send = () =>
    once(async () => {
      const answer = await api.dispute(props.visitId, text.trim());
      if (answer.ok) setStep("sent");
      else setStep(REFUSALS[answer.code] ?? "failed");
    });

  const foot = {
    writing: (
      <div>
        <ActionWithMissing
          id="dispute-why"
          type="submit"
          form={formId}
          className={styles.across}
          busy={busy}
          missing={text.trim() === "" ? missing.disputeWhy : null}
        >
          {busy ? copy.sending : copy.send}
        </ActionWithMissing>
      </div>
    ),
    failed: (
      <Button
        variant="secondary"
        size="control"
        onClick={() => {
          setStep("writing");
        }}
      >
        {copy.tryAgain}
      </Button>
    ),
    done: (
      <Button variant="secondary" size="control" onClick={close}>
        {booking.close}
      </Button>
    ),
  };

  return (
    <Sheet
      ref={dialog}
      title={step === "writing" ? copy.title : copy[step]}
      closeLabel={booking.close}
      held={busy}
      foot={step === "writing" || step === "failed" ? foot[step] : foot.done}
      onClose={() => {
        props.onClose(step !== "writing" && step !== "failed");
      }}
    >
      {step === "writing" && (
        <form
          id={formId}
          className={classes(styles.sheet, styles.noteForm)}
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Words text={text} onText={setText} />
        </form>
      )}
    </Sheet>
  );
}
