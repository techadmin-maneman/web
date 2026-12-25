// What a kind of call finds out and is scored by, each answer and line in the drawer its row opens (./EditKind.tsx), a
// new one in the drawer its panel's plus does, as a call's answers are given on a flow (../flows/CallFinds.tsx).

import { classes } from "@maneman/ui/classes";
import { Field, Select, TextArea, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { isSame } from "@rules/policy/call-words.ts";
import { LONGEST } from "@rules/policy/call-kind-words.ts";
import { FIND_TYPES } from "@rules/policy/call-kinds.ts";
import { useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { useTyped } from "../lib/Unsaved.tsx";
import { AddDrawer, EditDrawer, type EditProps } from "./EditKind.tsx";
import type { KindGiven, Shape } from "./kinds-api.ts";

const wide = classes(form.field, form.wide);

type Find = Shape["finds"][number];
type Line = Shape["scorecard"][number];

/** What is typed with commas between, each once trimmed and none of them empty. */
export const listOf = (typed: string): string[] =>
  typed
    .split(",")
    .map((each) => each.trim())
    .filter((each) => each !== "");

/**
 * With one in the place of the one it was. Where that has been taken out since it is after the rest, by its old key only
 * while calls go by a version that has it: any other may be known no more, and the API gives it one.
 */
function placed<Each extends { readonly key: string | null }>(
  all: readonly Each[],
  one: Each,
  live: readonly { readonly key: string }[] = [],
): Each[] {
  if (all.some(({ key }) => key === one.key)) return all.map((each) => (each.key === one.key ? one : each));
  const words = (each: Each) => JSON.stringify({ ...each, key: null });
  if (all.some((each) => words(each) === words(one))) return [...all];
  return [...all, live.some(({ key }) => key === one.key) ? one : { ...one, key: null }];
}

interface FindTyped {
  readonly name: string;
  readonly type: Find["type"];
  /** Kept while another type is chosen, so that choosing the list again finds them. */
  readonly choices: string;
}
type FindGiven = NonNullable<KindGiven["finds"]>[number];
const findOf = ({ name, type, choices }: FindTyped, key: string | null): FindGiven =>
  type === "one_of" ? { key, name: name.trim(), type, options: listOf(choices) } : { key, name: name.trim(), type };

/** The box that keeps an answer from being sent; null where none does. */
function findMissing({ name, type, choices }: FindTyped): string | null {
  if (name.trim() === "") return "name";
  return type === "one_of" && listOf(choices).length < 2 ? "choices" : null;
}

function FindBoxes({ typed, type }: { typed: FindTyped; type: (next: FindTyped) => void }) {
  useTyped("answer", JSON.stringify(typed));
  return (
    <div className={form.fields}>
      <Field label={copy.answer.name} className={form.field} box="name">
        {(control) => (
          <TextInput
            {...control}
            maxLength={LONGEST.find}
            value={typed.name}
            onChange={(event) => {
              type({ ...typed, name: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.answer.type} className={form.field}>
        {(control) => (
          <Select
            {...control}
            value={typed.type}
            onChange={(event) => {
              type({ ...typed, type: FIND_TYPES.find((each) => each === event.target.value) ?? typed.type });
            }}
          >
            {(Object.keys(copy.types) as Find["type"][]).map((each) => (
              <option key={each} value={each}>
                {copy.types[each]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {typed.type === "one_of" && (
        <Field label={copy.answer.choices} className={wide} box="choices">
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
  );
}

const FIND_BOXES = ["name", "choices"];

export function EditFind({ find, ...props }: EditProps & { readonly find: Find }) {
  const [typed, type] = useState<FindTyped>({
    name: find.name,
    type: find.type,
    choices: find.type === "one_of" ? find.options.join(", ") : "",
  });
  const missing = findMissing(typed);
  return (
    <EditDrawer
      {...props}
      title={find.name}
      parts={["finds"]}
      itemKey={find.key}
      boxes={FIND_BOXES}
      change={
        missing === null
          ? {
              given: ({ finds }, live) => ({
                finds: placed<FindGiven>(finds, findOf(typed, find.key), live?.finds),
              }),
            }
          : { wrong: missing }
      }
      removing={{
        ...copy.removing.answer,
        change: { given: ({ finds }) => ({ finds: finds.filter(({ key }) => key !== find.key) }) },
      }}
    >
      <FindBoxes typed={typed} type={type} />
    </EditDrawer>
  );
}

export function AddFind(props: EditProps) {
  const [typed, type] = useState<FindTyped>({ name: "", type: "yes_no", choices: "" });
  const added = findOf(typed, null);
  return (
    <AddDrawer
      {...props}
      title={copy.addAnswer}
      boxes={FIND_BOXES}
      missing={findMissing(typed)}
      change={{
        given: ({ finds }) => ({ finds: [...finds, added] }),
        isIn: ({ finds }) =>
          finds.some((find) => JSON.stringify({ ...find, key: null }) === JSON.stringify({ ...added, key: null })),
      }}
    >
      <FindBoxes typed={typed} type={type} />
    </AddDrawer>
  );
}

interface LineTyped {
  readonly question: string;
  readonly yesWhen: string;
}
type LineGiven = NonNullable<KindGiven["scorecard"]>[number];
const lineOf = ({ question, yesWhen }: LineTyped, key: string | null): LineGiven => ({
  key,
  question: question.trim(),
  yes_when: yesWhen.trim(),
});
/** The box that keeps a line from being sent, and why, as a refusal names it; null where none does. */
function lineMissing({ question, yesWhen }: LineTyped): string | null {
  if (question.trim() === "") return "question.question_empty";
  return yesWhen.trim() === "" ? "yes_when.yes_when_empty" : null;
}

function LineBoxes({ typed, type }: { typed: LineTyped; type: (next: LineTyped) => void }) {
  useTyped("line", JSON.stringify(typed));
  return (
    <div className={form.fields}>
      <Field label={copy.line.question} className={wide} box="question">
        {(control) => (
          <TextInput
            {...control}
            maxLength={LONGEST.find}
            value={typed.question}
            onChange={(event) => {
              type({ ...typed, question: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.line.yesWhen} className={wide} box="yes_when">
        {(control) => (
          <TextArea
            {...control}
            rows={3}
            maxLength={LONGEST.yes_when}
            value={typed.yesWhen}
            onChange={(event) => {
              type({ ...typed, yesWhen: event.target.value });
            }}
          />
        )}
      </Field>
    </div>
  );
}

const LINE_BOXES = ["question", "yes_when"];
export function EditLine({ line, ...props }: EditProps & { readonly line: Line }) {
  const [typed, type] = useState<LineTyped>({ question: line.question, yesWhen: line.yes_when });
  const missing = lineMissing(typed);
  return (
    <EditDrawer
      {...props}
      title={line.question}
      parts={["scorecard"]}
      itemKey={line.key}
      boxes={LINE_BOXES}
      change={
        missing === null
          ? {
              given: ({ scorecard }, live) => ({
                scorecard: placed<LineGiven>(scorecard, lineOf(typed, line.key), live?.scorecard),
              }),
            }
          : { wrong: missing }
      }
      removing={{
        ...copy.removing.line,
        change: { given: ({ scorecard }) => ({ scorecard: scorecard.filter(({ key }) => key !== line.key) }) },
      }}
    >
      <LineBoxes typed={typed} type={type} />
    </EditDrawer>
  );
}

export function AddLine(props: EditProps) {
  const [typed, type] = useState<LineTyped>({ question: "", yesWhen: "" });
  const added = lineOf(typed, null);
  return (
    <AddDrawer
      {...props}
      title={copy.addLine}
      boxes={LINE_BOXES}
      missing={lineMissing(typed)}
      change={{
        given: ({ scorecard }) => ({ scorecard: [...scorecard, added] }),
        isIn: ({ scorecard }) =>
          scorecard.some((line) => isSame(line.question, added.question) && line.yes_when === added.yes_when),
      }}
    >
      <LineBoxes typed={typed} type={type} />
    </AddDrawer>
  );
}
