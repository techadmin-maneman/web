// One value of a record or a setting on a line of its own (docs/decisions/0314-change-everywhere-and-forms-in-a-grid.md):
// its name, its value as words, and Change, which opens a step (./DrawerStep.tsx): in the drawer the row stands in, or a
// drawer over its page. The step holds the value's box, focused, what the value is now, and Cancel and Save at its foot.
// Enter or Save keeps the change, "Saved" is said at the foot of the window with Undo (./Messages.tsx), and the keyboard
// goes back to Change. A refusal is said under the box, the step still open. For a person who may only look, the row
// reads without Change.
//
//   <EditableRow label={copy.length} value={`${minutes} min`} words={EDITING} start={() => String(minutes)}
//     save={(typed) => saveLength(typed)}>
//     {(control, typed, type) => <NumberInput {...control} width="area" value={typed} onChange={…} />}
//   </EditableRow>
//
// `save` answers null once the change is kept, the words of why it was not, or HANDED_ON where a question of its own
// asks first: the step closes then, saying nothing. Undo calls it again with what the box opened with, unless `undo`
// says how else, or that there is none. Both send before they wait for anything (packages/web-kit/putting-back.ts).

import { VERBS } from "@maneman/brand/action-icons";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { isFocusFree } from "./arrival.ts";
import { AskFirst } from "./ask-first.ts";
import { Button } from "./Button.tsx";
import { CancelButton } from "./CancelButton.tsx";
import { Fact } from "./DescriptionList.tsx";
import { FormFoot } from "./drawer-inside.tsx";
import { DrawerStep } from "./DrawerStep.tsx";
import { describedBy, errorLook } from "./field-frame.tsx";
import { BoxUnit, type FieldControl } from "./Field.tsx";
import { CloseDrawer, Held } from "./hold-open.ts";
import { goToMarked, goToUnread } from "./marked.ts";
import { NoValue } from "./NoValue.tsx";
import { savesFresh, sayKept, type PutBack } from "./one-undo.ts";
import { useRereadOnChange } from "./Refusal.tsx";
import { typeLook } from "./type.ts";
import { useOneAtATime } from "./useOneAtATime.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import styles from "./editable-row.module.css";

/** The words a row says, in each app's own. */
export interface EditingWords {
  /** The button that opens a value, read with its name: "Change". */
  readonly change: string;
  readonly save: string;
  readonly saved: string;
  /** Before the value as it stands, under its box: "Now". */
  readonly now: string;
}

/** What `save` answers when a question of its own asks before anything is kept: the step closes, saying nothing. */
export const HANDED_ON = Symbol("handed on");

type Saves<Draft> = (draft: Draft) => Promise<string | null | typeof HANDED_ON>;

/**
 * How what was saved is put back, where `save` with the old value would not: null, or false, for no Undo. Asked once it
 * is kept, with what was saved and what the box opened with.
 */
export type Undo<Draft> = false | ((saved: Draft, was: Draft) => PutBack | null) | undefined;

interface EditableRowProps<Draft> {
  readonly label: string;
  /** The value as it reads: "90 minutes", "Rs. 2,200 from 1 Nov". */
  readonly value: ReactNode;
  /** The value as the step's Now says it, where the row says more beside it, as what it was before. */
  readonly now?: ReactNode;
  /** A line beneath its name as it reads, as how far a target has come. */
  readonly note?: ReactNode;
  readonly words: EditingWords;
  /** False for a person who may only look. */
  readonly mayChange?: boolean;
  /** What the box holds as it opens: the value as it stands. */
  readonly start: () => Draft;
  /** Keeps the change: null once kept, the words of why not, or HANDED_ON where a question of its own asks first. */
  readonly save: Saves<Draft>;
  /** What the box opens with is not kept yet, so Save sends it as it is: a price with another to come. */
  readonly isNew?: boolean;
  readonly undo?: Undo<Draft>;
  /** Its value comes only by the read its save waits for: where that fails, what the row shows is not what is kept. */
  readonly rereads?: boolean | undefined;
  /** Its box is a search: room on a phone for what it finds. */
  readonly tall?: boolean | undefined;
  /** The box, or boxes, given the control's ids, the draft and the way to change it. */
  readonly children: (control: FieldControl, draft: Draft, setDraft: (next: Draft) => void) => ReactNode;
  /** What the figure counts, in its box: "minutes". */
  readonly unit?: string | undefined;
  /** The row's id, which a link to it names. */
  readonly id?: string | undefined;
  /** Opened already, its box holding `start`: as a line opens on an earlier wording chosen from its history. */
  readonly opened?: boolean;
  readonly className?: string | undefined;
  /** An item of a list, as a checklist's: its name above its words, and Change at the row's end. */
  readonly item?: boolean | undefined;
  /** A way on from a value that only reads, at the row's end where Change would stand: a link to see more. */
  readonly action?: ReactNode;
}

const boxesOf = (form: HTMLFormElement | null) => [
  ...(form?.querySelectorAll<HTMLElement>("input, select, textarea") ?? []),
];

/** The first box takes the keyboard, what is typed in it and the place in it as they were. */
function focusBox(form: HTMLFormElement | null): void {
  boxesOf(form)[0]?.focus();
}

/** As a step opens: the words of a box that stands alone are selected too, to type over. */
function openBox(form: HTMLFormElement | null): void {
  focusBox(form);
  const [box, ...others] = boxesOf(form);
  if (others.length === 0 && (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement)) box.select();
}

/** The box a refusal marks takes the keyboard from Save, and why is brought into view: a step's foot may hide it. */
function goToRefusal(form: HTMLFormElement | null, line: HTMLElement | null): void {
  const marked = form?.querySelector('[aria-invalid="true"]') ?? null;
  if (form !== null && marked !== null && !marked.contains(document.activeElement)) goToMarked(form);
  line?.scrollIntoView({ block: "nearest" });
}

/** What puts a value back, by the row as it was at the press: one drawn again for another record gives nothing to it. */
function putsBack<Draft>(save: Saves<Draft>, undo: Undo<Draft>, was: Draft, saved: Draft): PutBack | null {
  if (undo === false) return null;
  if (undo !== undefined) return undo(saved, was);
  return async () => {
    const why = await save(was);
    return why === HANDED_ON ? null : why;
  };
}

const isUnchanged = (was: unknown, draft: unknown) => JSON.stringify(was) === JSON.stringify(draft);

interface Step<Draft> {
  /** What its box opened with. */
  readonly was: Draft;
  readonly draft: Draft;
  readonly isNew: boolean;
  /** What it opened with is older than what is kept, so nothing goes back to it. */
  readonly isStale: boolean;
}

/** A row's state: its step while it is open, what was refused, and the focus as it goes. */
function useEditing<Draft>(props: EditableRowProps<Draft>) {
  const { label, words, start, save, undo, rereads = false, mayChange = true, opened = false } = props;
  const begun = (isNew: boolean, last: { readonly was: Draft } | null = null): Step<Draft> => {
    const was = start();
    const isStale = last !== null && isUnchanged(last.was, was);
    return { was, draft: was, isNew: isNew || isStale, isStale };
  };
  const [step, setStep] = useState(() => (opened && mayChange ? begun(true) : null));
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const changeButton = useRef<HTMLButtonElement>(null);
  const reading = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  // What the row showed as the last save kept was pressed: opening with it again, the read after that save has failed.
  const left = useRef<{ readonly was: Draft } | null>(null);
  // The draft last sent from the step that is open: sent again, it goes under the key it had.
  const tried = useRef<{ readonly draft: Draft } | null>(null);
  const isOpen = step !== null;

  const close = () => {
    returning.current = true;
    setRefusal(null);
    setStep(null);
  };
  // Change takes the keyboard back, or the row where its value may no longer be changed.
  useEffect(() => {
    if (!isOpen && returning.current) (changeButton.current ?? reading.current)?.focus();
    returning.current = false;
  }, [isOpen]);

  const keep = () =>
    once(async () => {
      // Enter in a box sends its form with no Save there to press.
      if (step === null || !mayChange) return;
      const { was, draft, isNew, isStale } = step;
      // What was refused may have been kept, its answer lost: the old value typed again is then sent.
      if (!isNew && refusal === null && isUnchanged(was, draft)) {
        close();
        return;
      }
      setRefusal(null);
      const kept = sayKept(label, words.saved);
      const isAgain = tried.current !== null && isUnchanged(tried.current.draft, draft);
      tried.current = { draft };
      const why = await (isAgain ? save(draft) : savesFresh(() => save(draft)));
      if (why !== null && why !== HANDED_ON) {
        setRefusal(why);
        return;
      }
      close();
      if (why === HANDED_ON) return;
      left.current = rereads ? { was: start() } : null;
      const back = isStale ? null : putsBack(save, undo, was, draft);
      const putBack = async () => {
        const refused = (await back?.()) ?? null;
        if (refused === null) left.current = null;
        return refused;
      };
      kept(back === null ? null : putBack);
    });
  return {
    step,
    refusal,
    busy,
    mayChange,
    changeButton,
    reading,
    open: () => {
      setRefusal(null);
      tried.current = null;
      setStep(begun(props.isNew === true, left.current));
    },
    /** Nothing while it sends, as what is typed then would go with the step. */
    type: (draft: Draft) => {
      if (!busy) setStep((now) => now && { ...now, draft });
    },
    close,
    keep,
  };
}

/** The row as it reads: a fact (./DescriptionList.tsx) with Change at its end for a person who may change it. */
function ReadingRow(props: {
  readonly label: string;
  readonly item?: boolean | undefined;
  readonly note?: ReactNode;
  readonly value: ReactNode;
  readonly words: EditingWords;
  /** What Change does; null for a person who may only look. */
  readonly onOpen: (() => void) | null;
  readonly changeButton?: RefObject<HTMLButtonElement | null>;
  /** The row itself, which takes the keyboard where it has no Change to give it back to. */
  readonly place?: RefObject<HTMLDivElement | null>;
  readonly id?: string | undefined;
  readonly className?: string | undefined;
  readonly action?: ReactNode;
}) {
  // What its drawer has on its way may change the value its box would open with.
  const isHeld = useContext(Held);
  const valueId = useId();
  const change = props.onOpen !== null && (
    <Button
      ref={props.changeButton}
      variant="secondary"
      size="small"
      icon={VERBS.change}
      aria-label={`${props.words.change} ${props.label}`}
      aria-describedby={valueId}
      disabled={isHeld}
      onClick={props.onOpen}
    >
      {props.words.change}
    </Button>
  );
  const isPlain = props.action === undefined && props.onOpen === null;
  return (
    <Fact
      ref={props.place}
      tabIndex={props.place !== undefined && props.onOpen === null ? -1 : undefined}
      className={props.className}
      id={props.id}
      over={props.item}
      term={
        <span className={styles.naming}>
          <span>{props.label}</span>
          {props.note !== undefined && <span className={typeLook("secondary")}>{props.note}</span>}
        </span>
      }
      details={<span id={valueId}>{isEmpty(props.value) ? <NoValue /> : props.value}</span>}
      action={
        isPlain ? undefined : (
          <span className={styles.acts}>
            {props.action}
            {change}
          </span>
        )
      }
    />
  );
}

/** What the step does as it is left: in a drawer that asks before typed words are lost, it asks, in the step's foot. */
function useWaysOut(form: RefObject<HTMLFormElement | null>, close: () => void) {
  const asks = useContext(AskFirst);
  const closeDrawer = useContext(CloseDrawer);
  const closes = useRef(close);
  useLayoutEffect(() => {
    closes.current = close;
  });
  const stands = asks?.stands;
  useLayoutEffect(
    () =>
      stands?.({
        close: () => {
          closes.current();
        },
        resume: () => {
          requestAnimationFrame(() => {
            focusBox(form.current);
          });
        },
      }),
    [stands, form],
  );
  if (asks === null || closeDrawer === null) return { question: null, onBack: close, onClose: undefined };
  return {
    question: asks.question,
    onBack: () => {
      asks.leave(close);
    },
    onClose: closeDrawer,
  };
}

const isEmpty = (value: ReactNode) => value === undefined || value === null || value === "";

/** The step: the value's box, why a change was refused, the value now, and Cancel and Save at its foot. */
function EditStep<Draft>(
  props: Pick<EditableRowProps<Draft>, "label" | "words" | "unit" | "tall" | "children"> & {
    readonly now: ReactNode;
    readonly draft: Draft;
    readonly row: ReturnType<typeof useEditing<Draft>>;
  },
) {
  const { label, words, row } = props;
  const { mayChange, busy, refusal } = row;
  const id = useId();
  const ids = { form: `${id}-form`, box: `${id}-box`, error: `${id}-error`, now: `${id}-now` };
  const form = useRef<HTMLFormElement>(null);
  const ways = useWaysOut(form, row.close);
  useRereadOnChange(refusal);
  useEffect(() => {
    openBox(form.current);
  }, []);
  useEffect(() => {
    if (refusal !== null) goToRefusal(form.current, document.getElementById(ids.error));
  }, [refusal, ids.error]);
  // As Save goes, its value no longer theirs to change, the box takes the keyboard it had.
  useEffect(() => {
    if (mayChange) return;
    if (isFocusFree() || document.activeElement?.getAttribute("form") === ids.form) focusBox(form.current);
  }, [mayChange, ids.form]);
  const control: FieldControl = {
    id: ids.box,
    "aria-describedby": describedBy(refusal === null ? null : ids.error, ids.now),
    "aria-invalid": refusal === null ? undefined : true,
  };
  return (
    <DrawerStep title={label} onBack={ways.onBack} onClose={ways.onClose} busy={busy} tall={props.tall}>
      <form
        id={ids.form}
        ref={form}
        // The step says what will not hold in its own words, under the box, rather than the browser in a bubble.
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!goToUnread(event.currentTarget)) void row.keep();
        }}
      >
        <VisuallyHidden>
          <label htmlFor={ids.box}>{label}</label>
        </VisuallyHidden>
        <div className={styles.boxes}>
          <BoxUnit value={props.unit}>{props.children(control, props.draft, row.type)}</BoxUnit>
        </div>
        {refusal !== null && (
          <p className={errorLook} id={ids.error} role="alert">
            {refusal}
          </p>
        )}
        <div className={typeLook("secondary", styles.now)} id={ids.now}>
          {words.now} {isEmpty(props.now) ? <NoValue /> : props.now}
        </div>
        <FormFoot form={ids.form}>
          <CancelButton disabled={busy} onClick={row.close} />
          <Button
            variant="primary"
            type="submit"
            form={ids.form}
            busy={busy}
            disabled={!mayChange}
            // Gone, its place is kept, or a second press would land on Cancel.
            className={mayChange ? undefined : styles.gone}
          >
            {words.save}
          </Button>
        </FormFoot>
      </form>
      {ways.question}
    </DrawerStep>
  );
}

export function EditableRow<Draft>(props: EditableRowProps<Draft>) {
  const { label, value, now = value, words } = props;
  const row = useEditing(props);
  return (
    <>
      <ReadingRow
        label={label}
        item={props.item}
        note={props.note}
        value={value}
        words={words}
        onOpen={row.mayChange ? row.open : null}
        changeButton={row.changeButton}
        place={row.reading}
        id={props.id}
        className={props.className}
        action={props.action}
      />
      {/* One already open keeps what is typed in it though the value may no longer be changed: it then has Cancel alone. */}
      {row.step !== null && (
        <EditStep {...{ label, words, now, row }} unit={props.unit} tall={props.tall} draft={row.step.draft}>
          {props.children}
        </EditStep>
      )}
    </>
  );
}
