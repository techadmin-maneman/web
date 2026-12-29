// Dispute this charge (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md): the client says, in their words,
// why a missed visit's charge is wrong, once a charge, and ops refund or uphold it. It takes the note sheet's frame.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { DISPUTE_REASON_MAX_CHARS } from "@rules/policy/no-show.ts";
import { Button } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { Sheet } from "@maneman/ui/Sheet";
import { useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { booking, dispute as copy, missing } from "../content.ts";
import { classes } from "@maneman/ui/classes";
import styles from "./booking.module.css";
import { Field, TextArea } from "@maneman/ui/Field";
import { useMissing } from "@maneman/ui/useMissing";

/** The box for what they write. */
function Words(props: { text: string; error: string | null; onText: (text: string) => void }) {
  return (
    <Field label={copy.label} error={props.error}>
      {(control) => (
        <TextArea
          {...control}
          count
          required
          maxLength={DISPUTE_REASON_MAX_CHARS}
          value={props.text}
          onChange={(event) => {
            props.onText(event.target.value);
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
  /** The days to dispute passed while the sheet was open: there is nothing more to send. */
  const [isLate, setIsLate] = useState(false);
  const [isRefused, setIsRefused] = useState(false);
  const disputed = useRef(false);
  const [busy, once] = useOneAtATime();
  const needs = useMissing({ why: text.trim() === "" ? missing.disputeWhy : null });

  const close = () => dialog.current?.close();

  const send = () =>
    once(async () => {
      const answer = await api.dispute(props.visitId, text.trim());
      if (answer.ok || answer.code === "already_disputed") {
        disputed.current = true;
        close();
        say({ words: answer.ok ? copy.sent : copy.already });
      } else if (answer.code === "dispute_window_closed") setIsLate(true);
      else setIsRefused(true);
    });

  const foot = isLate ? (
    <Button variant="secondary" size="control" onClick={close}>
      {booking.close}
    </Button>
  ) : (
    <div className={styles.foot}>
      {isRefused && <Refusal said={copy.failed} />}
      <Button variant="primary" size="action" type="submit" form={formId} busy={busy}>
        {busy ? copy.sending : copy.send}
      </Button>
    </div>
  );

  return (
    <Sheet
      ref={dialog}
      title={isLate ? copy.closed : copy.title}
      closeLabel={booking.close}
      held={busy}
      foot={foot}
      onClose={() => {
        props.onClose(disputed.current || isLate);
      }}
    >
      {!isLate && (
        <form
          id={formId}
          className={classes(styles.sheet, styles.noteForm)}
          noValidate
          onSubmit={(event) => {
            setIsRefused(false);
            needs.press(send)(event);
          }}
        >
          <Words text={text} error={needs.at("why")} onText={setText} />
        </form>
      )}
    </Sheet>
  );
}
