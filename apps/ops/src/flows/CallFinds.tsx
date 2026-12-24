// What a call is to find out, as a branch's conditions are listed (./BranchRows.tsx): each answer changed where it
// reads or taken out, another added beneath; how often the call is tried, and how late it may go.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { AddForm } from "@maneman/ui/AddForm";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Field, NumberInput, Select, TextInput, type FieldControl } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { ChoiceRow } from "@maneman/ui/RecordRows";
import { Refusal } from "@maneman/ui/Refusal";
import { Held } from "@maneman/ui/hold-open";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import type { Ask } from "@rules/policy/flow-asks.ts";
import { MOST_TRIES, type FlowStep, type Length } from "@rules/policy/flows.ts";
import { useContext, useEffect, useRef, useState } from "react";
import { callSaid as copy } from "../content/call-said.ts";
import { EDITING } from "../content/common.ts";
import { said } from "../content/said.ts";
import list from "../lib/moves.module.css";
import {
  askOf,
  inItsBox,
  keyFor,
  LATES,
  missingIn,
  NEW_ASK,
  saysLate,
  saysType,
  typedOf,
  type AskTyped,
} from "./finds.ts";
import { KeySelect } from "./KeySelect.tsx";
import { useTyped } from "./Unsaved.tsx";
import styles from "./step-drawer.module.css";

type Call = Extract<FlowStep, { kind: "call" }>;
/** Keeps a call's words with these in place of its own. */
export type Keep<Part> = (part: Part) => Promise<{ readonly ok: true } | ({ readonly ok: false } & Failure)>;

const TYPES = new Map<string, Ask["type"]>(copy.finds.types.map(([type]) => [type, type]));

/** A row's control as each of its two boxes takes it: `isSecond` says which of them was refused. */
function controlsOf({ id, ...refused }: FieldControl, isSecond: boolean) {
  return isSecond ? [{ id }, refused] : [{ id, ...refused }, {}];
}

interface AskBoxesProps {
  readonly control: FieldControl;
  readonly typed: AskTyped;
  readonly type: (next: AskTyped) => void;
  /** Whether it is the choices that were refused, and not the name. */
  readonly areChoices: boolean;
}

/** One answer's boxes in its row: its name and its type, and beneath them the choices of a list. */
function AskBoxes({ control, typed, type, areChoices }: AskBoxesProps) {
  const [named, listed] = controlsOf(control, areChoices);
  useTyped("answer", JSON.stringify(typed), control.id);
  return (
    <span className={styles.answer}>
      <TextInput
        {...named}
        value={typed.name}
        onChange={(event) => {
          type({ ...typed, name: event.target.value });
        }}
      />
      <Select
        aria-label={copy.finds.type}
        value={typed.type}
        onChange={(event) => {
          type({ ...typed, type: TYPES.get(event.target.value) ?? typed.type });
        }}
      >
        {copy.finds.types.map(([key, words]) => (
          <option key={key} value={key}>
            {words}
          </option>
        ))}
      </Select>
      {typed.type === "one_of" && (
        <TextInput
          {...listed}
          aria-label={copy.finds.choices}
          value={typed.choices}
          onChange={(event) => {
            type({ ...typed, choices: event.target.value });
          }}
        />
      )}
    </span>
  );
}

interface Adding {
  readonly asks: readonly Ask[];
  /** The answers it has had, whose keys no other may take. */
  readonly used: readonly Ask[];
  readonly keep: Keep<Ask[]>;
}

function AddAsk({ asks, used, keep, onDone }: Adding & { readonly onDone: () => void }) {
  const [typed, type] = useState<AskTyped>(NEW_ASK);
  useTyped("answer", JSON.stringify(typed));
  return (
    <AddForm
      title={copy.finds.add}
      words={{ add: copy.finds.add }}
      errors={{ ...copy.errors, superseded: copy.finds.moved }}
      boxes={["name", "choices"]}
      missing={missingIn(typed)}
      send={async () => {
        const answer = await keep([...asks, askOf(typed, keyFor(typed, asks, used))]);
        return answer.ok ? { ok: true, body: null } : inItsBox(answer);
      }}
      onAdded={onDone}
      onCancel={onDone}
    >
      <div className={form.fields}>
        <Field label={copy.finds.name} className={form.field} box="name">
          {(control) => (
            <TextInput
              {...control}
              value={typed.name}
              onChange={(event) => {
                type({ ...typed, name: event.target.value });
              }}
            />
          )}
        </Field>
        <Field label={copy.finds.type} className={form.field}>
          {(control) => (
            <KeySelect
              control={control}
              value={typed.type}
              choices={copy.finds.types}
              onChange={(next) => {
                type({ ...typed, type: TYPES.get(next) ?? typed.type });
              }}
            />
          )}
        </Field>
        {typed.type === "one_of" && (
          <Field label={copy.finds.choices} className={classes(form.field, form.wide)} box="choices">
            {(control) => (
              <TextInput
                {...control}
                value={typed.choices}
                onChange={(event) => {
                  type({ ...typed, choices: event.target.value });
                }}
              />
            )}
          </Field>
        )}
      </div>
    </AddForm>
  );
}

function AddRow(props: Adding & { readonly isHeld: boolean }) {
  const { isHeld, ...adds } = props;
  const [adding, setAdding] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const wasAdding = useRef(false);
  // The button and the form stand in each other's place, so the keyboard goes to whichever has come.
  useEffect(() => {
    if (adding !== wasAdding.current) holder.current?.querySelector<HTMLElement>("input, button")?.focus();
    wasAdding.current = adding;
  }, [adding]);
  return (
    <div className={styles.addCondition} ref={holder}>
      {adding ? (
        <AddAsk
          {...adds}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : (
        <Button
          variant="outline"
          size="small"
          icon={ACTION_ICONS.plus}
          disabled={isHeld}
          onClick={() => {
            setAdding(true);
          }}
        >
          {copy.finds.add}
        </Button>
      )}
    </div>
  );
}

interface OneProps {
  readonly ask: Ask;
  readonly at: number;
  readonly keep: Keep<Ask> | null;
}

/** One answer, changed where it reads. */
function AskRow({ ask, at, keep }: OneProps) {
  const [areChoices, setChoices] = useState(false);
  const save = async (typed: AskTyped): Promise<string | null> => {
    const missing = missingIn(typed);
    setChoices(missing === "choices");
    if (missing !== null) return copy.errors[missing];
    const answer = await keep?.(askOf(typed, ask.key));
    if (answer?.ok !== false) return null;
    const refused = inItsBox(answer);
    setChoices(refused.fields?.[0]?.startsWith("choices.") === true);
    return errorText(copy.errors, refused);
  };
  return (
    <EditableRow<AskTyped>
      item
      className={keep === null ? undefined : list.row}
      label={copy.finds.answer(at + 1)}
      words={EDITING}
      mayChange={keep !== null}
      value={
        <>
          {ask.name}
          <span className={styles.sub}>{saysType(ask)}</span>
        </>
      }
      start={() => typedOf(ask)}
      save={save}
    >
      {(control, typed, type) => <AskBoxes control={control} typed={typed} type={type} areChoices={areChoices} />}
    </EditableRow>
  );
}

/**
 * The keyboard, once an answer is out: on the cross of the one now in its place, or the last, or on Add with none left;
 * on its own cross where it was refused.
 */
function useCrosses(isHeld: boolean) {
  const section = useRef<HTMLElement>(null);
  const pressed = useRef<number | null>(null);
  useEffect(() => {
    if (isHeld || pressed.current === null || section.current === null) return;
    const [at, on] = [pressed.current, document.activeElement];
    pressed.current = null;
    // Anything else pressed meanwhile keeps it.
    if (on !== null && !on.contains(section.current) && !section.current.contains(on)) return;
    const crosses = section.current.querySelectorAll<HTMLElement>("[data-cross]");
    const next = crosses[Math.min(at, crosses.length - 1)];
    // It stands where the last press was, and why that was refused has been brought into view.
    (next ?? section.current.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
  }, [isHeld]);
  return {
    section,
    press: (at: number) => {
      pressed.current = at;
    },
  };
}

/** What the call finds out; `keep` is null where that only reads. */
export function CallFinds({ asks, used, keep }: Omit<Adding, "keep"> & { readonly keep: Keep<Ask[]> | null }) {
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  // Whatever is on its way changes the words these would be kept with.
  const isHeld = useContext(Held) || busy;
  const { section, press } = useCrosses(isHeld);
  const refusal = useRef<HTMLDivElement>(null);
  // The drawer's foot stands over the end of the list, so what is said there is brought clear of it.
  useEffect(() => {
    if (refused !== null) refusal.current?.scrollIntoView({ block: "center" });
  }, [refused]);
  if (asks.length === 0 && keep === null) return null;
  const remove = (key: string, at: number) =>
    once(async () => {
      press(at);
      setRefused(null);
      const answer = await keep?.(asks.filter((ask) => ask.key !== key));
      // The list is read again by then, so what is said is what it shows.
      const errors = { ...copy.errors, superseded: said.discard.moved };
      if (answer?.ok === false) setRefused(errorText(errors, answer));
    });
  return (
    <section ref={section} className={classes(form.group, styles.finds)}>
      <h3 className={form.ruleTitle}>{copy.finds.title}</h3>
      <ol className={styles.items}>
        {asks.map((ask, at) => (
          <li key={ask.key} className={keep === null ? undefined : list.item}>
            <AskRow ask={ask} at={at} keep={keep === null ? null : (next) => keep(asks.with(at, next))} />
            {keep !== null && (
              <span className={list.moves}>
                <IconButton
                  className={list.move}
                  d={ICONS.cross}
                  size="sm"
                  label={copy.finds.remove(ask.name)}
                  title={copy.finds.remove(ask.name)}
                  disabled={isHeld}
                  data-cross=""
                  onClick={() => void remove(ask.key, at)}
                />
              </span>
            )}
          </li>
        ))}
      </ol>
      {refused !== null && (
        <div ref={refusal}>
          <Refusal className={form.error} said={refused} />
        </div>
      )}
      {keep !== null && <AddRow asks={asks} used={used} keep={keep} isHeld={isHeld} />}
    </section>
  );
}

type Tries = Pick<Call, "tries" | "hours_apart">;
interface TriesTyped {
  readonly most: string;
  readonly apart: string;
}
const MOST_APART = 72;
const within = (typed: string, most: number): number | null =>
  /^\d{1,3}$/.test(typed.trim()) && Number(typed) >= 1 && Number(typed) <= most ? Number(typed) : null;

interface TriesBoxesProps {
  readonly control: FieldControl;
  readonly typed: TriesTyped;
  readonly type: (next: TriesTyped) => void;
  /** Whether it is the hours apart that were refused, and not the tries. */
  readonly areHours: boolean;
}

function TriesBoxes({ control, typed, type, areHours }: TriesBoxesProps) {
  const [most, apart] = controlsOf(control, areHours);
  useTyped("tries", JSON.stringify(typed), control.id);
  return (
    <span className={styles.boxes}>
      <span className={styles.pair}>
        <NumberInput
          {...most}
          width="figure"
          value={typed.most}
          onChange={(event) => {
            type({ ...typed, most: event.target.value });
          }}
        />
        <span>{copy.tries.atMost}</span>
      </span>
      <span className={styles.pair}>
        <NumberInput
          {...apart}
          aria-label={copy.tries.apart}
          width="figure"
          value={typed.apart}
          onChange={(event) => {
            type({ ...typed, apart: event.target.value });
          }}
        />
        <span>{copy.tries.hoursApart}</span>
      </span>
    </span>
  );
}

/** How often the call is tried, and how long after a try that reached nobody the next one is due. */
export function TriesRow({ step, keep }: { step: Tries; keep: Keep<Tries> | null }) {
  const [areHours, setHours] = useState(false);
  const save = async ({ most, apart }: TriesTyped): Promise<string | null> => {
    const [tries, hours] = [within(most, MOST_TRIES), within(apart, MOST_APART)];
    setHours(tries !== null && hours === null);
    if (tries === null) return copy.tries.notTries(MOST_TRIES);
    if (hours === null) return copy.tries.notApart(MOST_APART);
    const answer = await keep?.({ tries, hours_apart: hours });
    return answer?.ok === false ? errorText(copy.errors, answer) : null;
  };
  return (
    <EditableRow<TriesTyped>
      label={copy.tries.label}
      words={EDITING}
      mayChange={keep !== null}
      value={copy.tries.value(step.tries, step.hours_apart)}
      start={() => ({ most: String(step.tries), apart: String(step.hours_apart) })}
      save={save}
    >
      {(control, typed, type) => <TriesBoxes control={control} typed={typed} type={type} areHours={areHours} />}
    </EditableRow>
  );
}

/** How long after it is due the call may still go; the flow goes on without it then. */
export function LateRow({ longest, keep }: { longest: Length; keep: Keep<Pick<Call, "longest">> | null }) {
  const now = saysLate(longest);
  const offered = LATES.has(now) ? [...LATES.keys()] : [now, ...LATES.keys()];
  return (
    <ChoiceRow
      label={copy.late.label}
      mayChange={keep !== null}
      value={now}
      choices={offered.map((each) => [each, each])}
      save={async (chosen) => {
        const answer = await keep?.({ longest: LATES.get(chosen) ?? longest });
        return answer?.ok === false ? errorText(copy.errors, answer) : null;
      }}
    />
  );
}
