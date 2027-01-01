// Add a note: while self-serve booking is on, the client's note goes on the visit itself, and the
// technician reads it on the client's card (POST /api/appointments/:id/note).
// Should the app be told booking is with ops after all, the note goes to them on WhatsApp, as it did before.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { CLIENT_NOTE_MAX_CHARS } from "@rules/policy/client-notes.ts";
import { Button } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import { say, type Undo } from "@maneman/ui/say";
import { Sheet } from "@maneman/ui/Sheet";
import { useId, useState } from "react";
import { api, pressedBy } from "../api.ts";
import { booking, missing, note as copy } from "../content.ts";
import { whatsappWith } from "../lib/whatsapp.ts";
import { WhatsAppButton } from "../lib/WhatsAppButton.tsx";
import { useSession } from "../session.ts";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import styles from "./booking.module.css";
import { Field, TextArea } from "@maneman/ui/Field";
import { useMissing } from "@maneman/ui/useMissing";
import { SAID } from "@maneman/ui/words";

/** Why the note was not kept: this visit's go to ops, or anything else. */
const refusal = (code: string): string => (code === "ops_assisted" ? copy.withOps : copy.failed);

/**
 * Puts the note before back, and tells its visit's card so. One tried again may have landed: it is the same note. Nothing
 * is written or said once the page is no longer theirs who saved it.
 */
const putBack =
  (visitId: string, before: string, onSaved: (note: string) => void, isTheirs: () => boolean): Undo =>
  async () => {
    if (!isTheirs()) return null;
    const answer = await api.note(visitId, before);
    if (!isTheirs()) return null;
    if (answer.ok) {
      onSaved(answer.body.note);
      return null;
    }
    if (answer.code === "ops_assisted") return copy.withOps;
    return { words: copy.failed, undo: putBack(visitId, before, onSaved, isTheirs) };
  };

/** The box for what they write. */
function Words({ text, error, onText }: { text: string; error: string | null; onText: (text: string) => void }) {
  return (
    <Field label={copy.label} error={error}>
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
  /** Told the note as it now stands, saved or put back, so the visit's card shows it at once. */
  onSaved: (note: string) => void;
  onClose: () => void;
}) {
  const { offline } = useSession();
  const formId = useId();
  const [text, setText] = useState(props.initial ?? "");
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const needs = useMissing({ words: text.trim() === "" ? missing.noteWords : null });

  const save = () =>
    once(async () => {
      const isTheirs = pressedBy();
      const answer = await api.note(props.visitId, text.trim());
      if (!isTheirs()) return;
      if (!answer.ok) {
        setRefused(refusal(answer.code));
        return;
      }
      // Off the page by its owner: one still held as the browser closes it is opened again.
      props.onClose();
      props.onSaved(answer.body.note);
      say({
        words: SAID.saved,
        undo: props.initial === null ? undefined : putBack(props.visitId, props.initial, props.onSaved, isTheirs),
      });
    });

  return (
    <Sheet
      title={props.initial === null ? copy.title(props.technician) : copy.yours(props.technician)}
      closeLabel={booking.close}
      held={busy}
      foot={
        <div className={styles.foot}>
          {refused !== null && <Refusal said={refused} />}
          <Button variant="primary" size="action" type="submit" form={formId} busy={busy} disabled={offline}>
            {busy ? copy.saving : copy.save}
          </Button>
          {refused !== null && (
            <WhatsAppButton href={whatsappWith(`${props.message}${text.trim()}`)}>{copy.whatsapp}</WhatsAppButton>
          )}
        </div>
      }
      onClose={props.onClose}
    >
      <form
        id={formId}
        className={classes(styles.sheet, styles.noteForm)}
        noValidate
        onSubmit={(event) => {
          setRefused(null);
          needs.press(save)(event);
        }}
      >
        <Words text={text} error={needs.at("words")} onText={setText} />
        {offline && (
          <p className={typeLook("body", styles.offlineLine)} role="status">
            {copy.offline}
          </p>
        )}
      </form>
    </Sheet>
  );
}
