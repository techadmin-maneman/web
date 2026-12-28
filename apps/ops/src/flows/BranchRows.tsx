// A branch's conditions in its drawer (./StepDrawer.tsx), in the order they are asked, each with where it leads, then
// everyone left. Whoever may changes one where it reads, moves it, takes it off or adds another, as Settings' lists do.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { AddForm } from "@maneman/ui/AddForm";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Field, type FieldControl } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { ReadRow } from "@maneman/ui/RecordRows";
import { Refusal } from "@maneman/ui/Refusal";
import { TextButton } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import type { FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { useEffect, useRef, useState } from "react";
import { DRAFT_ROW } from "./draft-row.ts";
import { drawers as copy, editing as words } from "../content/flow-drawers.ts";
import { useIsPhone } from "../lib/media.ts";
import { Moves } from "../lib/Moves.tsx";
import { useListKeyboard } from "../lib/useListKeyboard.ts";
import list from "../lib/moves.module.css";
import { askChoices, asksFor, keyOf, type Condition } from "./conditions.ts";
import { laterThan, pathLine } from "./drawer-words.ts";
import type { Editing } from "./editing.ts";
import { AfterRow } from "./EditRows.tsx";
import { ON, pathAdded, pathAsks, pathMoved, pathRemoved } from "./flow-edit.ts";
import { pathsOfStep } from "./flow-tree.ts";
import type { FlowPage } from "./flow-view.ts";
import { KeySelect } from "./KeySelect.tsx";
import { isByStart, pathWords, upper, type FlowRead } from "./step-words.ts";
import { useAddedBox } from "./useAddedBox.ts";
import styles from "./step-drawer.module.css";

type Branch = Extract<FlowStep, { kind: "branch" }>;

/** The boxes of a path's conditions, any of which takes someone down it; each by its key, empty until it is chosen. */
function AskBoxes(props: {
  readonly flow: FlowRead;
  readonly control: FieldControl;
  readonly draft: readonly string[];
  readonly type: (next: readonly string[]) => void;
  readonly asks: readonly Condition[];
}) {
  const isPhone = useIsPhone();
  const { flow, control, draft, type, asks } = props;
  const last = useAddedBox<HTMLSpanElement>(draft.length);
  return (
    <span className={styles.boxes}>
      {draft.map((key, at) => (
        <span key={String(at)} className={styles.pair} ref={at === draft.length - 1 ? last : null}>
          <KeySelect
            control={at === 0 ? control : { "aria-label": copy.orIf }}
            value={key}
            choices={askChoices(
              flow,
              asks.filter((asked) => keyOf(asked) === key || !draft.includes(keyOf(asked))),
            )}
            onChange={(next) => {
              type(draft.with(at, next));
            }}
          />
          {draft.length > 1 && (
            <IconButton
              d={ICONS.cross}
              size="small"
              label={words.removeAsk}
              onClick={(event) => {
                // The first box stays whichever goes, and takes the keyboard.
                event.currentTarget.closest("form")?.querySelector("select")?.focus();
                type(draft.toSpliced(at, 1));
              }}
            />
          )}
        </span>
      ))}
      {draft.length < asks.length && !draft.includes("") && (
        <TextButton
          compact={!isPhone}
          onClick={() => {
            type([...draft, ""]);
          }}
        >
          {words.orAnother}
        </TextButton>
      )}
    </span>
  );
}

interface RowProps {
  readonly page: FlowPage;
  readonly step: Branch;
  readonly at: number;
}

function ConditionRow({ page: { flow, tree, editing }, step, at }: RowProps) {
  const { definition } = flow;
  const when = step.paths[at]?.when ?? [];
  const asks = asksFor(flow, step, at);
  const path = pathsOfStep(tree, step.id).find(({ id }) => id === `${step.id}:${String(at)}`);
  const asked = (now: readonly Condition[]): FlowDefinition => pathAsks(definition, step.id, at, [...now]);
  const byStart = isByStart(flow, step);
  const others = [...asks.map((each) => [each]), when.slice(1)].filter((each) => each.length > 0);
  return (
    <EditableRow<readonly string[]>
      item
      className={list.row}
      label={byStart ? copy.when : ([copy.if, copy.orIf][Math.min(at, 1)] ?? "")}
      {...DRAFT_ROW}
      mayChange={!byStart && editing !== null && others.some((each) => editing.allows(asked(each)))}
      value={
        <>
          {pathWords(flow, step, when)}
          {path !== undefined && <span className={styles.sub}>{pathLine(flow, path)}</span>}
        </>
      }
      now={pathWords(flow, step, when)}
      start={() => when.map(keyOf)}
      save={async (draft) => {
        if (draft.includes("")) return words.add.is;
        const now = asked(draft.flatMap((key) => asks.find((each) => keyOf(each) === key) ?? []));
        return editing?.allows(now) === true ? editing.keep(now) : null;
      }}
    >
      {(control, draft, type) => <AskBoxes flow={flow} control={control} draft={draft} type={type} asks={asks} />}
    </EditableRow>
  );
}

/** A path's conditions, and where they lead: On, or to a later step. */
function AddCondition(props: {
  readonly page: FlowPage;
  readonly editing: Editing;
  readonly step: Branch;
  readonly onDone: () => void;
}) {
  const { editing, step, onDone } = props;
  const { flow } = props.page;
  const [typed, type] = useState({ is: "", to: ON });
  const asks = asksFor(flow, step, -1);
  const [first] = asks;
  const asked = asks.find((each) => keyOf(each) === typed.is);
  const leads = [[ON, upper(copy.goesOn)] as const, ...laterThan(flow, step.id)].filter(
    ([to]) => first !== undefined && editing.allows(pathAdded(flow, step.id, { when: [first], to })),
  );
  return (
    <AddForm
      title={words.add.condition}
      words={{ add: words.add.condition }}
      errors={{ ...editing.errors, is: words.add.is }}
      boxes={["is"]}
      missing={asked === undefined ? "is" : null}
      send={() => editing.send(pathAdded(flow, step.id, { when: asked === undefined ? [] : [asked], to: typed.to }))}
      onAdded={onDone}
      onCancel={onDone}
    >
      <div className={form.fields}>
        <Field label={copy.if} className={classes(form.field, form.wide)} box="is">
          {(control) => (
            <KeySelect
              control={control}
              value={typed.is}
              choices={askChoices(flow, asks)}
              onChange={(is) => {
                type({ ...typed, is });
              }}
            />
          )}
        </Field>
        <Field label={copy.then} className={classes(form.field, form.wide)}>
          {(control) => (
            <KeySelect
              control={control}
              value={typed.to}
              choices={leads}
              onChange={(to) => {
                type({ ...typed, to });
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}

/** Another condition, where there is one left to ask and the branch may take it. */
function AddRow({ page, step }: Omit<RowProps, "at">) {
  const { editing, flow } = page;
  const [adding, setAdding] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const wasAdding = useRef(false);
  // The button and the form stand in each other's place, so the keyboard goes to whichever has come.
  useEffect(() => {
    if (adding !== wasAdding.current) holder.current?.querySelector<HTMLElement>("select, button")?.focus();
    wasAdding.current = adding;
  }, [adding]);
  const [first] = asksFor(flow, step, -1);
  if (editing === null || first === undefined || isByStart(flow, step)) return null;
  if (!editing.allows(pathAdded(flow, step.id, { when: [first], to: ON }))) return null;
  return (
    <div className={styles.addCondition} ref={holder}>
      {adding ? (
        <AddCondition
          page={page}
          editing={editing}
          step={step}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          size="small"
          icon={ACTION_ICONS.plus}
          onClick={() => {
            setAdding(true);
          }}
        >
          {words.add.condition}
        </Button>
      )}
    </div>
  );
}

function Conditions({ page, step }: Omit<RowProps, "at">) {
  const { editing, flow } = page;
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const keyboard = useListKeyboard<HTMLOListElement>(busy);
  /** Keeps the flow as a press leaves it; null where it may not be pressed. */
  const press = (now: FlowDefinition) =>
    editing?.allows(now) === true
      ? () =>
          void once(async () => {
            setRefused(null);
            setRefused(await editing.keep(now));
          })
      : null;
  const last = step.paths.length - 1;
  return (
    <>
      <ol {...keyboard} className={styles.items}>
        {step.paths.map(({ when }, at) => {
          const does = {
            onUp: at === 0 ? null : press(pathMoved(flow.definition, step.id, at, -1)),
            onDown: at === last ? null : press(pathMoved(flow.definition, step.id, at, 1)),
            onRemove: last === 0 ? null : press(pathRemoved(flow.definition, step.id, at)),
          };
          const moves = !isByStart(flow, step) && Object.values(does).some((each) => each !== null);
          return (
            <li key={when.map(keyOf).join(" ")} className={moves ? list.item : undefined}>
              <ConditionRow page={page} step={step} at={at} />
              {moves && <Moves words={words.moves(pathWords(flow, step, when))} busy={busy} {...does} />}
            </li>
          );
        })}
      </ol>
      {refused !== null && <Refusal className={form.error} said={refused} />}
    </>
  );
}

export function BranchRows({ page, step }: Omit<RowProps, "at">) {
  const { flow, tree } = page;
  const rest = pathsOfStep(tree, step.id).find(({ id }) => id === `${step.id}:else`);
  const label = rest?.label ?? "";
  const line = rest === undefined ? "" : pathLine(flow, rest);
  return (
    <>
      <Conditions page={page} step={step} />
      <AddRow page={page} step={step} />
      <div className={classes(form.record, styles.after)}>
        {isByStart(flow, step) ? (
          <ReadRow
            label={copy.when}
            value={
              <>
                {label}
                <span className={styles.sub}>{line}</span>
              </>
            }
          />
        ) : (
          <ReadRow label={label === copy.no ? copy.ifNot : label} value={line} />
        )}
        <AfterRow page={page} id={step.id} />
      </div>
    </>
  );
}
