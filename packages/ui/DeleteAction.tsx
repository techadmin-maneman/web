// A Delete button for something added by mistake: pressed, it asks once, and only the second press deletes, a refusal
// said in the caller's words. The question opens on its Cancel, and the keyboard goes back to the button where it is
// kept. In the danger tone it asks before what can be put back, as retiring a package; in the primary tone, before a
// page's main switch. Anything but the primary tone looks dangerous before it is pressed, and a switch that reaches
// everyone can ask for a word typed first.

import { VERBS } from "@maneman/brand/action-icons";
import { useAskFocus } from "./useAskFocus.ts";
import { useOneAtATime } from "./useOneAtATime.ts";
import { Button, type ButtonProps } from "./Button.tsx";
import { classes } from "./classes.ts";
import { CancelButton } from "./CancelButton.tsx";
import { Field, TextInput } from "./Field.tsx";
import { useState } from "react";
import { deleting } from "./words.ts";
import { typeLook } from "./type.ts";
import styles from "./delete-action.module.css";
import { Refusal } from "./Refusal.tsx";

/** What the button, its question and its confirmation say. */
interface DeleteWords {
  readonly open: string;
  readonly label: (name: string) => string;
  readonly warning: (name: string) => string;
  readonly confirm: string;
  readonly sending: string;
  /** Keep it, rather than Cancel, where what is asked is itself a cancelling or a withdrawal. */
  readonly keep?: boolean;
}

type Tone = "destructive" | "danger" | "primary";

type Answer<Body> =
  | { readonly ok: true; readonly body: Body }
  | { readonly ok: false; readonly code: string; readonly fields?: readonly string[] };

/** The question, and the second press that answers it, held back until the word asked for is typed. */
function Asking(props: {
  name: string;
  tone: Tone;
  words: DeleteWords;
  typed: string | undefined;
  sending: boolean;
  disabled: boolean;
  focus: ReturnType<typeof useAskFocus<HTMLButtonElement>>;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [word, setWord] = useState("");
  const waiting = props.typed !== undefined && word.trim().toLowerCase() !== props.typed.toLowerCase();
  const warning = props.words.warning(props.name);
  return (
    <div className={styles.asking} ref={props.focus.question} role="group" aria-label={warning}>
      <p className={typeLook("body", styles.warning)}>{warning}</p>
      {props.typed !== undefined && (
        <Field label={deleting.typeToConfirm(props.typed)} className={styles.typed}>
          {(control) => (
            <TextInput
              {...control}
              compact
              width="figure"
              autoComplete="off"
              value={word}
              onChange={(event) => {
                setWord(event.target.value);
              }}
            />
          )}
        </Field>
      )}
      <div className={styles.actions}>
        <CancelButton
          ref={props.focus.safe}
          keep={props.words.keep === true}
          disabled={props.sending}
          onClick={props.onCancel}
        />
        <Button
          variant={props.tone === "danger" ? "secondary" : props.tone}
          tone={props.tone === "danger" ? "danger" : undefined}
          className={styles.quiet}
          words
          busy={props.sending}
          busyLabel={props.words.sending}
          disabled={props.disabled || waiting}
          onClick={props.onConfirm}
        >
          {props.words.confirm}
        </Button>
      </div>
    </div>
  );
}

/** Closed: its button on a line of its own, or in a table row's line of buttons, sized as theirs are. */
function Opener(props: {
  readonly tone: Tone;
  readonly icon: string | null;
  readonly label: string;
  readonly open: string;
  readonly beside: boolean;
  readonly size: ButtonProps["size"];
  readonly disabled: boolean;
  readonly focus: ReturnType<typeof useAskFocus<HTMLButtonElement>>;
  readonly onOpen: () => void;
}) {
  const button = (
    <Button
      ref={props.focus.opener}
      disabled={props.disabled}
      variant="secondary"
      tone={props.tone === "primary" ? undefined : "danger"}
      size={props.size}
      inRow={props.beside}
      className={classes(styles.quiet, props.beside && styles.beside)}
      icon={props.icon ?? undefined}
      words={props.icon === null}
      aria-label={props.label}
      onClick={props.onOpen}
    >
      {props.open}
    </Button>
  );
  return props.beside ? button : <div className={styles.actions}>{button}</div>;
}

export function DeleteAction<Body>({
  name,
  tone = "destructive",
  words: copy = deleting,
  icon = VERBS.delete,
  beside = false,
  size = "small",
  disabled = false,
  typed,
  send,
  refusal,
  onDeleted,
  onCancel,
  onAsking,
}: {
  /** What is deleted, as the page names it. */
  readonly name: string;
  /** Destructive for what cannot be undone; danger for what can be put back; primary for a page's main switch. */
  readonly tone?: Tone;
  /** Its own words, where what goes is not gone for good, as a member of staff taken off the list. */
  readonly words?: DeleteWords;
  /** Its icon where it is not a deletion: a retirement's archive, a switch's power; null for its words, a withdrawal's. */
  readonly icon?: string | null;
  /** In a row of buttons, a table row's actions or a record's foot: its button in the row's line, not on its own. */
  readonly beside?: boolean;
  /** The usual size beside the Save at a drawer's foot; small anywhere else. */
  readonly size?: ButtonProps["size"];
  /** Both presses wait, as while the rest of its record is on its way. */
  readonly disabled?: boolean;
  /** A word to type before the second press goes, for a switch that reaches everyone. */
  readonly typed?: string;
  readonly send: () => Promise<Answer<Body>>;
  /** Why the API refused, in the page's own words, from its code and the fields it named. */
  readonly refusal: (code: string, fields: readonly string[]) => string;
  readonly onDeleted: (body: Body) => void | Promise<void>;
  /** Where a row's own Delete opened it: it opens asking, and Cancel closes it. */
  readonly onCancel?: () => void;
  /** Told as its question opens and closes, so a row of buttons can step aside for it. */
  readonly onAsking?: (asking: boolean) => void;
}) {
  const [asking, setAskingOnly] = useState(onCancel !== undefined);
  const setAsking = (next: boolean) => {
    setAskingOnly(next);
    onAsking?.(next);
  };
  const [sending, once] = useOneAtATime();
  const [failed, setFailed] = useState<string | null>(null);
  const focus = useAskFocus(asking);
  const press = { tone, disabled, focus };

  const remove = () =>
    once(async () => {
      setFailed(null);
      const answer = await send();
      if (!answer.ok) {
        // A row's own Delete keeps its panel, with the reason and its Cancel; the page's goes back to its button.
        if (onCancel === undefined) setAsking(false);
        setFailed(refusal(answer.code, answer.fields ?? []));
        return;
      }
      await onDeleted(answer.body);
    });

  return (
    <>
      {asking ? (
        <Asking
          {...press}
          name={name}
          words={copy}
          typed={typed}
          sending={sending}
          onConfirm={() => void remove()}
          onCancel={() => {
            setAsking(false);
            onCancel?.();
          }}
        />
      ) : (
        <Opener
          {...press}
          icon={icon}
          label={copy.label(name)}
          open={copy.open}
          beside={beside}
          size={size}
          onOpen={() => {
            setFailed(null);
            setAsking(true);
          }}
        />
      )}
      {failed !== null && <Refusal className={styles.error} said={failed} />}
    </>
  );
}
