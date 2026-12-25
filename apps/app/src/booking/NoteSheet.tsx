// Add a note: while self-serve booking is on, the client's note goes on the visit itself, and the
// technician reads it on the client's card (POST /api/appointments/:id/note).
// Should the app be told booking is with ops after all, the note goes to them on WhatsApp, as it did before.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { CLIENT_NOTE_MAX_CHARS } from "@rules/policy/client-notes.ts";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Sheet } from "@maneman/ui/Sheet";
import { useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { ActionWithMissing } from "../frame/ActionWithMissing.tsx";
import { booking, missing, note as copy } from "../content.ts";
import { whatsappWith } from "../lib/whatsapp.ts";
import { useSession } from "../session.ts";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import styles from "./booking.module.css";
import { Field, TextArea } from "@maneman/ui/Field";

type Step =
  | { readonly kind: "writing" }
  | { readonly kind: "saved" }
  | { readonly kind: "with_ops" }
  | { readonly kind: "failed" };

/** The box for what they write. */
function Words({ text, onText }: { text: string; onText: (text: string) => void }) {
  return (
    <Field className={styles.noteField} label={copy.label}>
      {(control) => (
        <TextArea
          {...control}
          count
          required
          maxLength={CLIENT_NOTE_MAX_CHARS}
          value={text}
          onChange={(event) => {
            onText(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

export function NoteSheet(props: {
  visitId: string;
  /** "Imran": who reads it, when the visit has a technician. */
  technician: string | null;
  /** The note the client left on the visit before, which the sheet opens with; null for none. */
  initial: string | null;
  /** The message to ops on WhatsApp, should the app not be able to keep the note. */
  message: string;
  /** Told the note as it was kept, so the visit's card shows it at once. */
  onSaved?: (note: string) => void;
  onClose: () => void;
}) {
  const { offline } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const formId = useId();
  const [text, setText] = useState(props.initial ?? "");
  const [step, setStep] = useState<Step>({ kind: "writing" });
  const [busy, once] = useOneAtATime();

  const close = () => dialog.current?.close();

  const save = () =>
    once(async () => {
      const answer = await api.note(props.visitId, text.trim());
      if (answer.ok) {
        setStep({ kind: "saved" });
        props.onSaved?.(answer.body.note);
      } else setStep({ kind: answer.code === "ops_assisted" ? "with_ops" : "failed" });
    });

  const writing = props.initial === null ? copy.title(props.technician) : copy.yours(props.technician);
  const title = { writing, saved: copy.saved, with_ops: copy.withOps, failed: copy.failed }[step.kind];
  const toOps = (
    <ButtonLink variant="secondary" size="control" href={whatsappWith(`${props.message}${text.trim()}`)} rel="noopener">
      {copy.whatsapp}
    </ButtonLink>
  );
  const foot = {
    writing: (
      <div>
        <ActionWithMissing
          id="note-words"
          type="submit"
          form={formId}
          className={styles.across}
          busy={busy}
          held={offline}
          missing={text.trim() === "" ? missing.noteWords : null}
        >
          {busy ? copy.saving : copy.save}
        </ActionWithMissing>
      </div>
    ),
    saved: (
      <Button variant="secondary" size="control" onClick={close}>
        {booking.close}
      </Button>
    ),
    with_ops: toOps,
    failed: toOps,
  }[step.kind];

  return (
    <Sheet ref={dialog} title={title} closeLabel={booking.close} held={busy} foot={foot} onClose={props.onClose}>
      {step.kind === "writing" && (
        <form
          id={formId}
          className={classes(styles.sheet, styles.noteForm)}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Words text={text} onText={setText} />
          {offline && (
            <p className={typeLook("body", styles.offlineLine)} role="status">
              {copy.offline}
            </p>
          )}
        </form>
      )}
    </Sheet>
  );
}
