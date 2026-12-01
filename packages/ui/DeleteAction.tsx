// A Delete button for something added by mistake: pressed, it asks once, and only the second press deletes, a refusal
// said in the caller's words. In the danger tone it asks before what can be put back, as retiring a package; in the
// primary tone, before a page's main switch. Anything but the primary tone looks dangerous before it is pressed, and a
// switch that reaches everyone can ask for a word typed first.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useOneAtATime } from "./useOneAtATime.ts";
import { Button } from "./Button.tsx";
import { classes } from "./classes.ts";
import { CancelButton } from "./CancelButton.tsx";
import { Field, TextInput } from "./Field.tsx";
import { useEffect, useRef, useState } from "react";
import { deleting } from "./words.ts";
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

type Answer<Body> = { readonly ok: true; readonly body: Body } | { readonly ok: false; readonly code: string };

/** The question, and the second press that answers it, held back until the word asked for is typed. */
function Asking(props: {
  name: string;
  tone: Tone;
  icon: string;
  words: DeleteWords;
  typed: string | undefined;
  sending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [word, setWord] = useState("");
  const waiting = props.typed !== undefined && word.trim().toLowerCase() !== props.typed.toLowerCase();
  const question = useRef<HTMLDivElement>(null);
  // Asked at the foot of a long record, its answer may open below the fold: it is brought into view.
  useEffect(() => {
    question.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div className={styles.asking} ref={question}>
      <p className={styles.warning}>{props.words.warning(props.name)}</p>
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
        <Button
          variant={props.tone}
          size="small"
          className={styles.quiet}
          icon={props.icon}
          disabled={props.sending || waiting}
          onClick={props.onConfirm}
        >
          {props.sending ? props.words.sending : props.words.confirm}
        </Button>
        <CancelButton keep={props.words.keep === true} disabled={props.sending} onClick={props.onCancel} />
      </div>
    </div>
  );
}

/** Closed: its button on a line of its own, or in a table row's line of buttons, sized as theirs are. */
function Opener(props: {
  readonly tone: Tone;
  readonly icon: string;
  readonly label: string;
  readonly open: string;
  readonly beside: boolean;
  readonly onOpen: () => void;
}) {
  const button = (
    <Button
      variant={props.tone === "primary" ? "outline" : "danger"}
      size={props.beside ? "compact" : "small"}
      className={classes(styles.quiet, props.beside && styles.beside)}
      icon={props.icon}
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
  icon = ACTION_ICONS.trash,
  beside = false,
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
  /** Its icon where it is not a deletion: a retirement's archive, a switch's power. */
  readonly icon?: string;
  /** In a row of buttons, a table row's actions or a record's foot: its button in the row's line, not on its own. */
  readonly beside?: boolean;
  /** A word to type before the second press goes, for a switch that reaches everyone. */
  readonly typed?: string;
  readonly send: () => Promise<Answer<Body>>;
  /** Why the API refused, in the page's own words. */
  readonly refusal: (code: string) => string;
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

  const remove = () =>
    once(async () => {
      setFailed(null);
      const answer = await send();
      if (!answer.ok) {
        // A row's own Delete keeps its panel, with the reason and its Cancel; the page's goes back to its button.
        if (onCancel === undefined) setAsking(false);
        setFailed(refusal(answer.code));
        return;
      }
      await onDeleted(answer.body);
    });

  return (
    <>
      {asking ? (
        <Asking
          name={name}
          tone={tone}
          icon={icon}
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
          tone={tone}
          icon={icon}
          label={copy.label(name)}
          open={copy.open}
          beside={beside}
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
