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
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { MOST_TRIES, type Ask, type FlowStep, type Length } from "@rules/policy/flows.ts";
import { useEffect, useRef, useState } from "react";
import { callSaid as copy } from "../content/call-said.ts";
import { EDITING } from "../content/common.ts";
import { said } from "../content/said.ts";
import list from "../lib/moves.module.css";
import { askOf, keyFor, LATES, missingIn, NEW_ASK, saysLate, saysType, typedOf, type AskTyped } from "./finds.ts";
import { KeySelect } from "./KeySelect.tsx";
import { useTyped } from "./Unsaved.tsx";
import styles from "./step-drawer.module.css";

type Call = Extract<FlowStep, { kind: "call" }>;
/** Keeps a call's words with these in place of its own. */
export type Keep<Part> = (part: Part) => Promise<{ readonly ok: true } | ({ readonly ok: false } & Failure)>;

const TYPES = new Map<string, Ask["type"]>(copy.finds.types.map(([type]) => [type, type]));

/** One answer's boxes in its row: its name and its type, and beneath them the choices of a list. */
function AskBoxes(props: { control: FieldControl; typed: AskTyped; type: (next: AskTyped) => void }) {
  const { control, typed, type } = props;
  useTyped("answer", JSON.stringify(typed));
  return (
    <span className={styles.answer}>
      <TextInput
        {...control}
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
        return answer.ok ? { ok: true, body: null } : answer;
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

function AddRow(props: Adding) {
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
          {...props}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : (
        <Button
          variant="outline"
          size="small"
          icon={ACTION_ICONS.plus}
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

/** What the call finds out; `keep` is null where that only reads. */
export function CallFinds({ asks, used, keep }: Omit<Adding, "keep"> & { readonly keep: Keep<Ask[]> | null }) {
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const refusal = useRef<HTMLDivElement>(null);
  // The drawer's foot stands over the end of the list, so what is said there is brought clear of it.
  useEffect(() => {
    if (refused !== null) refusal.current?.scrollIntoView({ block: "center" });
  }, [refused]);
  if (asks.length === 0 && keep === null) return null;
  const save = async (typed: AskTyped, at: number, key: string): Promise<string | null> => {
    const missing = missingIn(typed);
    if (missing !== null) return copy.errors[missing];
    const answer = await keep?.(asks.with(at, askOf(typed, key)));
    return answer?.ok === false ? errorText(copy.errors, answer) : null;
  };
  const remove = (key: string) =>
    once(async () => {
      setRefused(null);
      const answer = await keep?.(asks.filter((ask) => ask.key !== key));
      // The list is read again by then, so what is said is what it shows.
      const errors = { ...copy.errors, superseded: said.discard.moved };
      if (answer?.ok === false) setRefused(errorText(errors, answer));
    });
  return (
    <section className={classes(form.group, styles.finds)}>
      <h3 className={form.ruleTitle}>{copy.finds.title}</h3>
      <ol className={styles.items}>
        {asks.map((ask, at) => (
          <li key={ask.key} className={keep === null ? undefined : list.item}>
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
              save={(typed) => save(typed, at, ask.key)}
            >
              {(control, typed, type) => <AskBoxes control={control} typed={typed} type={type} />}
            </EditableRow>
            {keep !== null && (
              <span className={list.moves}>
                <IconButton
                  className={list.move}
                  d={ICONS.cross}
                  size="sm"
                  label={copy.finds.remove(ask.name)}
                  title={copy.finds.remove(ask.name)}
                  disabled={busy}
                  onClick={() => void remove(ask.key)}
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
      {keep !== null && <AddRow asks={asks} used={used} keep={keep} />}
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

function TriesBoxes(props: { control: FieldControl; typed: TriesTyped; type: (next: TriesTyped) => void }) {
  const { control, typed, type } = props;
  useTyped("tries", JSON.stringify(typed));
  return (
    <span className={styles.boxes}>
      <span className={styles.pair}>
        <NumberInput
          {...control}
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
  const save = async ({ most, apart }: TriesTyped): Promise<string | null> => {
    const [tries, hours] = [within(most, MOST_TRIES), within(apart, MOST_APART)];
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
      {(control, typed, type) => <TriesBoxes control={control} typed={typed} type={type} />}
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
