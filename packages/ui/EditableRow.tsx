// One value of a record or a setting on a line of its own (docs/decisions/0314-change-everywhere-and-forms-in-a-grid.md):
// its name, its value as words, and Change. On a page Change opens the value's box in a small dialog of its own; in a
// drawer, where no dialog opens over it, the box opens in the row's place. Either way the box is focused as it opens,
// Enter or Save keeps the change, Escape or Cancel puts it back (./ask-first.ts), and focus returns to Change. One value saves at a
// time: "Saved" shows beside it, and a refusal shows under the box in its own words, the box still open. For a person
// who may only look, the row reads without Change.
//
//   <EditableRow label={copy.length} value={`${minutes} min`} words={EDITING} start={() => String(minutes)}
//     save={(typed) => saveLength(typed)}>
//     {(control, typed, type) => <NumberInput {...control} width="figure" value={typed} onChange={…} />}
//   </EditableRow>
//
// `save` answers null once the change is kept, the words of why it was not, or HANDED_ON where a question of its own
// asks first: the box closes then, saying nothing.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useContext, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { StackedRows } from "./stacked-rows.ts";
import { AskFirst } from "./ask-first.ts";
import { ChangeInDialog } from "./change-in-dialog.ts";
import { Dialog } from "./Dialog.tsx";
import { Held } from "./hold-open.ts";
import { Button } from "./Button.tsx";
import { InlineMessage } from "./InlineMessage.tsx";
import { classes } from "./classes.ts";
import type { FieldControl } from "./Field.tsx";
import { useOneAtATime } from "./useOneAtATime.ts";
import { typeLook } from "./type.ts";
import styles from "./editable-row.module.css";

/** The words a row says, in each app's own. */
export interface EditingWords {
  /** The button that opens a value, read with its name: "Change". */
  readonly change: string;
  readonly save: string;
  readonly cancel: string;
  readonly saved: string;
  /** Before the value as it stands, in a setting's dialog: "Now". */
  readonly now?: string;
}

/** What `save` answers when a question of its own asks before anything is kept: the box closes, saying nothing. */
export const HANDED_ON = Symbol("handed on");

/** How long "Saved" stays beside the value, in milliseconds. */
const SAVED_FOR = 4000;

interface EditableRowProps<Draft> {
  readonly label: string;
  /** The value as it reads: "90 minutes", "Rs. 2,200 from 1 Nov". */
  readonly value: ReactNode;
  /** The value as the dialog's Now says it, where the row says more beside it, as what it was before. */
  readonly now?: ReactNode;
  /** A line beneath its name as it reads, as how far a target has come. */
  readonly note?: ReactNode;
  readonly words: EditingWords;
  /** False for a person who may only look. */
  readonly mayChange?: boolean;
  /** What the box holds as it opens: the value as it stands. */
  readonly start: () => Draft;
  /** Keeps the change: null once kept, the words of why not, or HANDED_ON where a question of its own asks first. */
  readonly save: (draft: Draft) => Promise<string | null | typeof HANDED_ON>;
  /** The box, or boxes, given the control's ids, the draft and the way to change it. */
  readonly children: (control: FieldControl, draft: Draft, setDraft: (next: Draft) => void) => ReactNode;
  /** What the figure counts, after the box: "minutes". */
  readonly unit?: string | undefined;
  /** The row's id, which a link to it names. */
  readonly id?: string | undefined;
  /** Opened already, its box holding `start`: as a line opens on an earlier wording chosen from its history. */
  readonly opened?: boolean;
  readonly className?: string | undefined;
  /** Its name above its value, as rows two to a row stand; inside SettingPairs it is, unless told otherwise. */
  readonly stacked?: boolean;
  /** An item of a list, as a checklist's, on a page too: its name above its words, and Change at the row's end. */
  readonly item?: boolean;
  /** A way on from a value that only reads, at the row's end where Change would stand: a link to see more. */
  readonly action?: ReactNode;
}

const focusBox = (form: HTMLFormElement | null) => form?.querySelector<HTMLElement>("input, select, textarea")?.focus();

/** Gives an open box the keyboard as Save goes from beside it, but never from another row's box. */
function useKeyboardKept(form: RefObject<HTMLFormElement | null>, editing: boolean, mayChange: boolean) {
  // Followed, as a button that goes loses the keyboard to the page, which does not say whose it was.
  const wasHere = useRef(false);
  useEffect(() => {
    if (!editing) return;
    const follow = ({ target }: FocusEvent) => {
      wasHere.current = target instanceof Node && form.current?.contains(target) === true;
    };
    document.addEventListener("focusin", follow);
    return () => {
      document.removeEventListener("focusin", follow);
    };
  }, [form, editing]);
  useEffect(() => {
    if (wasHere.current) focusBox(form.current);
  }, [form, mayChange]);
}

/** A row's state: the draft while its box is open, what was refused, whether it just saved, and the focus between. */
function useEditing<Draft>(
  start: () => Draft,
  save: (draft: Draft) => Promise<string | null | typeof HANDED_ON>,
  opened: boolean,
  mayChange: boolean,
) {
  const [draft, setDraft] = useState<Draft | null>(() => (opened && mayChange ? start() : null));
  const [refusal, setRefusal] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, once] = useOneAtATime();
  const changeButton = useRef<HTMLButtonElement>(null);
  const reading = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const returning = useRef(false);
  const askFirst = useContext(AskFirst);
  const editing = draft !== null;

  const close = () => {
    returning.current = true;
    setRefusal(null);
    setDraft(null);
  };
  useKeyboardKept(form, editing, mayChange);
  // Opened, the box takes the keyboard; closed, Change takes the keyboard back, or the row where its value may no longer
  // be changed.
  useEffect(() => {
    if (editing) {
      focusBox(form.current);
      return;
    }
    if (returning.current) (changeButton.current ?? reading.current)?.focus();
    returning.current = false;
  }, [editing]);
  // Escape puts the value back, but not while a save is on its way: what it answers is never lost.
  useEffect(() => {
    const editor = form.current;
    if (!editing || editor === null) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (!busy) askFirst(editor, close);
    };
    editor.addEventListener("keydown", escape);
    return () => {
      editor.removeEventListener("keydown", escape);
    };
  }, [editing, busy, askFirst]);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => {
      setSaved(false);
    }, SAVED_FOR);
    return () => {
      clearTimeout(timer);
    };
  }, [saved]);

  const open = () => {
    setRefusal(null);
    setSaved(false);
    setDraft(start());
  };
  const keep = () =>
    once(async () => {
      // Enter in a box sends its form with no Save there to press.
      if (draft === null || !mayChange) return;
      // What was refused is put right, or is refused again.
      setRefusal(null);
      const why = await save(draft);
      if (why === HANDED_ON) {
        close();
        return;
      }
      if (why !== null) {
        setRefusal(why);
        return;
      }
      setSaved(true);
      close();
    });
  /** Cancel, Escape or the dialog dismissed: the value put back, once any save on its way has answered. */
  const dismiss = () => {
    if (!busy) close();
  };
  return { draft, setDraft, refusal, saved, busy, changeButton, reading, form, open, dismiss, keep, mayChange };
}

/** A row's name is as large as its value; an item's stands small above its words. */
const nameLook = (item = false) => typeLook(item ? "secondary" : "body", styles.label);

/**
 * The row as it reads: its name, its value, and Change for a person who may change it, "Saved" beside once a change
 * is kept. On a page it is drawn as the redesign draws a setting, the value and Change at the row's end; in a drawer
 * its name stands quiet in its column and Change at the row's end. `children` is Change's dialog, where it has one.
 */
function ReadingRow(props: {
  readonly label: string;
  readonly item?: boolean;
  readonly note?: ReactNode;
  readonly value: ReactNode;
  readonly words: EditingWords;
  /** What Change does; null for a person who may only look. */
  readonly onOpen: (() => void) | null;
  readonly saved: boolean;
  readonly changeButton?: RefObject<HTMLButtonElement | null>;
  /** The row itself, which takes the keyboard where it has no Change to give it back to. */
  readonly place?: RefObject<HTMLDivElement | null>;
  readonly id?: string | undefined;
  readonly className?: string | undefined;
  readonly action?: ReactNode;
  readonly children?: ReactNode;
}) {
  const onPage = useContext(ChangeInDialog);
  // What its drawer has on its way may change the value its box would open with.
  const isHeld = useContext(Held);
  const valueId = useId();
  return (
    <div
      ref={props.place}
      tabIndex={props.place !== undefined && props.onOpen === null ? -1 : undefined}
      className={classes(styles.row, onPage && styles.setting, props.className)}
      id={props.id}
      data-roomed=""
    >
      {props.note === undefined ? (
        <span className={nameLook(props.item)}>{props.label}</span>
      ) : (
        <span className={styles.naming}>
          <span className={nameLook(props.item)}>{props.label}</span>
          <span className={typeLook("secondary", styles.note)}>{props.note}</span>
        </span>
      )}
      <span className={styles.reading}>
        <span id={valueId} className={typeLook("body", styles.shown)}>
          {props.value}
        </span>
        {props.saved && (
          <InlineMessage tone="saved" className={styles.saved}>
            {props.words.saved}
          </InlineMessage>
        )}
        {props.action !== undefined && <span className={styles.change}>{props.action}</span>}
        {props.onOpen !== null && (
          <Button
            ref={props.changeButton}
            variant="secondary"
            size="small"
            className={styles.change}
            icon={ACTION_ICONS.pencil}
            aria-label={`${props.words.change} ${props.label}`}
            aria-describedby={valueId}
            disabled={isHeld}
            onClick={props.onOpen}
          >
            {props.words.change}
          </Button>
        )}
      </span>
      {props.children}
    </div>
  );
}

type Editing<Draft> = ReturnType<typeof useEditing<Draft>>;

interface OpenProps<Draft> {
  readonly label: string;
  readonly value: ReactNode;
  readonly words: EditingWords;
  readonly unit: string | undefined;
  readonly row: Editing<Draft>;
  readonly children: EditableRowProps<Draft>["children"];
}

/** The box's ids, and its refusal's, for the control a row's children are given. */
function useControl(refused: boolean): { readonly control: FieldControl; readonly errorId: string } {
  const boxId = useId();
  const errorId = useId();
  return {
    errorId,
    control: {
      id: boxId,
      "aria-describedby": refused ? errorId : undefined,
      "aria-invalid": refused ? true : undefined,
    },
  };
}

/** Save; gone where the value may no longer be changed, its place kept, or a second press would land on Cancel. */
const Save = <Draft,>({ row, words }: { row: Editing<Draft>; words: EditingWords }) => (
  <Button
    variant="primary"
    size="small"
    type="submit"
    busy={row.busy}
    disabled={!row.mayChange}
    className={row.mayChange ? undefined : styles.gone}
    icon={ACTION_ICONS.check}
  >
    {words.save}
  </Button>
);

/** The row opened in place: its box beside its name, Save and Cancel, and why a change was refused beneath. */
function InlineEditing<Draft>(
  props: OpenProps<Draft> & { readonly id?: string; readonly className?: string; readonly item: boolean },
) {
  const { row, words, unit } = props;
  const { control, errorId } = useControl(row.refusal !== null);
  if (row.draft === null) return null;
  return (
    <form
      ref={row.form}
      className={classes(styles.row, styles.editing, props.className)}
      data-roomed=""
      id={props.id}
      // The row says what will not hold in its own words, under the box, rather than the browser in a bubble.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void row.keep();
      }}
    >
      <label className={nameLook(props.item)} htmlFor={control.id}>
        {props.label}
      </label>
      <span className={styles.edit}>
        <span className={styles.boxes}>
          {props.children(control, row.draft, row.setDraft)}
          {unit !== undefined && <span className={typeLook("body", styles.unit)}>{unit}</span>}
        </span>
        <span className={styles.actions}>
          <Save row={row} words={words} />
          <Button variant="secondary" size="small" disabled={row.busy} icon={ACTION_ICONS.x} onClick={row.dismiss}>
            {words.cancel}
          </Button>
        </span>
        {row.refusal !== null && (
          <InlineMessage tone="error" id={errorId} className={styles.refusal}>
            {row.refusal}
          </InlineMessage>
        )}
      </span>
    </form>
  );
}

/** Change's dialog: the setting's box under its name, why a change was refused, the value now, Cancel and Save. */
function ChangeDialog<Draft>({ label, value, words, unit, row, children }: OpenProps<Draft>) {
  const titleId = useId();
  const { control, errorId } = useControl(row.refusal !== null);
  if (row.draft === null) return null;
  return (
    <Dialog labelledBy={titleId} className={styles.dialog} canClose={!row.busy} onDismiss={row.dismiss}>
      <form
        ref={row.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void row.keep();
        }}
      >
        <h2 id={titleId} className={typeLook("section", styles.dialogTitle)}>
          <label htmlFor={control.id}>{label}</label>
        </h2>
        <span className={styles.boxes}>
          {children(control, row.draft, row.setDraft)}
          {unit !== undefined && <span className={typeLook("body", styles.unit)}>{unit}</span>}
        </span>
        {row.refusal !== null && (
          <InlineMessage tone="error" id={errorId} className={styles.refusal}>
            {row.refusal}
          </InlineMessage>
        )}
        {words.now !== undefined && (
          <p className={typeLook("secondary", styles.now)}>
            {words.now}: {value}
          </p>
        )}
        <span className={styles.dialogActions}>
          <Button variant="secondary" size="small" disabled={row.busy} icon={ACTION_ICONS.x} onClick={row.dismiss}>
            {words.cancel}
          </Button>
          <Save row={row} words={words} />
        </span>
      </form>
    </Dialog>
  );
}

export function EditableRow<Draft>({
  label,
  value,
  now,
  note,
  words,
  mayChange = true,
  start,
  save,
  children,
  unit,
  id,
  className,
  opened = false,
  stacked: asked,
  item = false,
  action,
}: EditableRowProps<Draft>) {
  const inPairs = useContext(StackedRows);
  const onPage = useContext(ChangeInDialog);
  // Name above value only in a drawer's pairs, or for a list's item: on a page every row stands one to a line, as a
  // setting does.
  const look = classes(!onPage && (asked ?? inPairs) && styles.stacked, item && styles.item, className);
  const row = useEditing(start, save, opened, mayChange);

  // A box already open keeps what is typed in it, and why it was refused, though the value may no longer be changed: it
  // then has Cancel alone.
  if (onPage || row.draft === null) {
    return (
      <ReadingRow
        label={label}
        item={item}
        note={note}
        value={value}
        words={words}
        onOpen={mayChange ? row.open : null}
        saved={row.saved}
        changeButton={row.changeButton}
        place={row.reading}
        id={id}
        className={look}
        action={action}
      >
        {onPage && (mayChange || row.draft !== null) && (
          <ChangeDialog label={label} value={now ?? value} words={words} unit={unit} row={row}>
            {children}
          </ChangeDialog>
        )}
      </ReadingRow>
    );
  }

  return (
    <InlineEditing label={label} value={value} words={words} unit={unit} row={row} id={id} className={look} item={item}>
      {children}
    </InlineEditing>
  );
}

/**
 * A value changed somewhere bigger than its row, as an address in a drawer: it reads, and opens from its Change, as an
 * EditableRow's does, so every row of a record is changed the one way.
 */
export function OpenRow(props: {
  readonly label: string;
  readonly value: ReactNode;
  readonly words: EditingWords;
  readonly mayChange: boolean;
  readonly onOpen: () => void;
  /** The row's own id, for what gives the keyboard back to it. */
  readonly id?: string | undefined;
}) {
  const stacked = useContext(StackedRows);
  return (
    <ReadingRow
      label={props.label}
      value={props.value}
      words={props.words}
      onOpen={props.mayChange ? props.onOpen : null}
      saved={false}
      id={props.id}
      className={classes(stacked && styles.stacked)}
    />
  );
}
