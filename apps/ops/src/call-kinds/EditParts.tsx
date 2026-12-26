// The parts of a kind of call there is one of, each in the drawer its pencil or its row opens (./EditKind.tsx): its
// words, what a call must never do, the score that counts as low, what it is told of the person, and its set up.

import { classes } from "@maneman/ui/classes";
import { Checkbox, ChoiceGroup, Field, NumberInput, Select, TextArea } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import {
  BOOKS,
  DETAIL_GROUPS,
  DETAILS,
  MODELS,
  TEAMS,
  VOICES,
  workedChoices,
  workedWhen,
  type Detail,
} from "@rules/policy/call-kinds.ts";
import { useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { useTyped } from "../lib/Unsaved.tsx";
import { newestShape } from "./came-first.ts";
import { keptText, readable } from "./changed-lines.ts";
import { EditDrawer, type EditProps } from "./EditKind.tsx";
import { listOf } from "./EditList.tsx";
import type { Shape } from "./kinds-api.ts";

const wide = classes(form.field, form.wide);

/** Tells the drawer what is changed in it and not saved yet, for boxes with no part of their own. */
function Typed({ what, typed }: { what: Parameters<typeof useTyped>[0]; typed: string }) {
  useTyped(what, typed);
  return null;
}

type TextPart = "opening_en" | "opening_hi" | "brief";
const TYPED = { opening_en: "en", opening_hi: "hi", brief: "brief" } as const;

function TextBox({ part, typed, type }: { part: TextPart; typed: string; type: (typed: string) => void }) {
  useTyped(TYPED[part], typed);
  return (
    <div className={form.fields}>
      <Field label={copy.texts[part]} className={wide} box={part}>
        {(control) => (
          <TextArea
            {...control}
            rows={part === "brief" ? 18 : 4}
            lang={part === "opening_hi" ? "hi" : undefined}
            value={typed}
            onChange={(event) => {
              type(event.target.value);
            }}
          />
        )}
      </Field>
    </div>
  );
}

export function EditText({ part, ...props }: EditProps & { readonly part: TextPart }) {
  const [typed, type] = useState(() => readable(newestShape(props.kind)[part]));
  return (
    <EditDrawer
      {...props}
      title={copy.texts[part]}
      parts={[part]}
      boxes={[part]}
      change={{ given: () => ({ [part]: keptText(typed) }) }}
    >
      <TextBox part={part} typed={typed} type={type} />
    </EditDrawer>
  );
}

function NeverBox({ typed, type }: { typed: string; type: (typed: string) => void }) {
  useTyped("list", typed);
  return (
    <div className={form.fields}>
      <Field label={copy.scorecard.never} className={wide} box="never">
        {(control) => (
          <TextArea
            {...control}
            rows={3}
            value={typed}
            onChange={(event) => {
              type(event.target.value);
            }}
          />
        )}
      </Field>
    </div>
  );
}

export function EditNever(props: EditProps) {
  const [typed, type] = useState(() => newestShape(props.kind).never.join(", "));
  return (
    <EditDrawer
      {...props}
      title={copy.scorecard.never}
      parts={["never"]}
      boxes={["never"]}
      change={{ given: () => ({ never: listOf(typed) }) }}
    >
      <NeverBox typed={typed} type={type} />
    </EditDrawer>
  );
}

export function EditLow(props: EditProps) {
  const [typed, type] = useState(() => String(newestShape(props.kind).low_below));
  const low = /^\d{1,3}$/.test(typed.trim()) ? Number(typed) : 0;
  return (
    <EditDrawer
      {...props}
      title={copy.scorecard.low}
      parts={["low_below"]}
      boxes={["low_below"]}
      change={low >= 1 && low <= 100 ? { given: () => ({ low_below: low }) } : { wrong: "low_below" }}
    >
      <Typed what="number" typed={typed} />
      <div className={form.fields}>
        <Field label={copy.scorecard.low} className={form.field} box="low_below">
          {(control) => (
            <NumberInput
              {...control}
              value={typed}
              onChange={(event) => {
                type(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
    </EditDrawer>
  );
}

const GROUPS = Object.entries(DETAIL_GROUPS) as [keyof typeof DETAIL_GROUPS, readonly Detail[]][];

export function EditTold(props: EditProps) {
  const [told, setTold] = useState<ReadonlySet<Detail>>(() => new Set(newestShape(props.kind).told));
  return (
    <EditDrawer
      {...props}
      title={copy.told.about}
      parts={["told"]}
      boxes={[]}
      change={{ given: () => ({ told: DETAILS.filter((detail) => told.has(detail)) }) }}
    >
      <Typed what="choices" typed={DETAILS.filter((detail) => told.has(detail)).join()} />
      <div className={form.fields}>
        {GROUPS.map(([group, details]) => (
          <ChoiceGroup key={group} legend={copy.told.groups[group]} className={wide}>
            {details.map((detail) => (
              <Checkbox
                key={detail}
                label={copy.details[detail]}
                checked={told.has(detail)}
                onChange={({ target }) => {
                  setTold(new Set(target.checked ? [...told, detail] : [...told].filter((each) => each !== detail)));
                }}
              />
            ))}
          </ChoiceGroup>
        ))}
      </div>
    </EditDrawer>
  );
}

const SET_UP = ["voice", "model", "books", "worked", "team"] as const;
type SetUp = Pick<Shape, (typeof SET_UP)[number]>;

/** One choice of the set up; `none` is offered while nothing is chosen. */
function Choice<Key extends string>(props: {
  readonly label: string;
  readonly value: Key | null;
  readonly keys: readonly Key[];
  readonly names: Readonly<Record<Key, string>>;
  readonly onChoose: (key: Key) => void;
}) {
  const { label, value, keys, names, onChoose } = props;
  return (
    <Field label={label} className={form.field}>
      {(control) => (
        <Select
          {...control}
          value={value ?? ""}
          onChange={(event) => {
            const chosen = keys.find((key) => key === event.target.value);
            if (chosen !== undefined) onChoose(chosen);
          }}
        >
          {value === null && <option value="">{copy.notChosen}</option>}
          {keys.map((key) => (
            <option key={key} value={key}>
              {names[key]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function EditSetUp(props: EditProps) {
  const [first] = useState<SetUp>(() => newestShape(props.kind));
  const [chosen, setChosen] = useState(first);
  // Only what was chosen here is sent, so a choice somebody else made meanwhile stands beside it.
  const parts = SET_UP.filter((part) => JSON.stringify(chosen[part]) !== JSON.stringify(first[part]));
  const { setUpRows: names } = copy;
  const { finds } = newestShape(props.kind);
  const answers = new Map(workedChoices(finds).map((worked) => [JSON.stringify(worked), worked]));
  return (
    <EditDrawer
      {...props}
      title={copy.setUp.title}
      parts={parts}
      holds={SET_UP}
      boxes={[]}
      change={{ given: () => Object.fromEntries(parts.map((part) => [part, chosen[part]])) }}
    >
      <Typed what="choices" typed={JSON.stringify(SET_UP.map((part) => chosen[part]))} />
      <div className={form.fields}>
        <Choice
          label={names.voice}
          value={chosen.voice}
          keys={VOICES}
          names={copy.voices}
          onChoose={(voice) => {
            setChosen({ ...chosen, voice });
          }}
        />
        <Choice
          label={names.model}
          value={chosen.model}
          keys={MODELS}
          names={copy.models}
          onChoose={(model) => {
            setChosen({ ...chosen, model });
          }}
        />
        <Choice
          label={names.books}
          value={chosen.books}
          keys={BOOKS}
          names={copy.books}
          onChoose={(books) => {
            setChosen({ ...chosen, books });
          }}
        />
        <Choice
          label={copy.parts.worked}
          value={chosen.worked === null ? null : JSON.stringify(chosen.worked)}
          keys={[...answers.keys()]}
          names={Object.fromEntries([...answers].map(([key, worked]) => [key, workedWhen({ worked, finds }) ?? ""]))}
          onChoose={(key) => {
            setChosen({ ...chosen, worked: answers.get(key) ?? null });
          }}
        />
        <Choice
          label={names.team}
          value={chosen.team}
          keys={TEAMS}
          names={copy.teams}
          onChoose={(team) => {
            setChosen({ ...chosen, team });
          }}
        />
      </div>
    </EditDrawer>
  );
}
