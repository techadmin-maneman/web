// A Delete button for something added by mistake: pressed, it asks (./ConfirmSheet.tsx), and only the answer deletes, a
// refusal said in the question in the caller's words. Destructive is for what cannot be undone, and its answer is red; the
// danger tone asks before what can be put back, as retiring a package, and the primary one before a page's main switch.
// All but the primary look dangerous before they are pressed, and a switch that reaches everyone can ask for a word typed
// first.

import { VERBS } from "@maneman/brand/action-icons";
import { useState } from "react";
import type { Act } from "./asks.ts";
import { Button, type ButtonProps } from "./Button.tsx";
import { classes } from "./classes.ts";
import { ConfirmSheet } from "./ConfirmSheet.tsx";
import { askedIn, deleting, DISMISS } from "./words.ts";
import styles from "./delete-action.module.css";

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

/** Its button on a line of its own, or in a table row's line of buttons, sized as theirs are. */
function Opener(props: {
  readonly tone: Tone;
  readonly icon: string | null;
  readonly label: string;
  readonly open: string;
  readonly beside: boolean;
  readonly size: ButtonProps["size"];
  readonly disabled: boolean;
  readonly onOpen: () => void;
}) {
  const button = (
    <Button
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
  act,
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
  /** Which act it asks of (./asks.ts). */
  readonly act?: Act;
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
  const [title, body] = askedIn(copy.warning(name));

  const remove = async () => {
    const answer = await send();
    if (!answer.ok) return refusal(answer.code, answer.fields ?? []);
    await onDeleted(answer.body);
    setAsking(false);
    return null;
  };

  return (
    <>
      {onCancel === undefined && (
        <Opener
          tone={tone}
          disabled={disabled}
          {...{ icon, beside, size }}
          label={copy.label(name)}
          open={copy.open}
          onOpen={() => {
            setAsking(true);
          }}
        />
      )}
      {asking && (
        <ConfirmSheet
          act={act}
          title={title}
          body={body}
          yes={copy.confirm}
          sending={copy.sending}
          no={copy.keep === true ? DISMISS.keep : DISMISS.cancel}
          typed={typed}
          tone={tone === "destructive" ? "danger" : "plain"}
          ready={!disabled}
          onYes={remove}
          onNo={() => {
            setAsking(false);
            onCancel?.();
          }}
        />
      )}
    </>
  );
}
