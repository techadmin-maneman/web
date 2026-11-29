// What Activity's log is narrowed to: who, what and the days, in view in the bar above the log, each list a pill and
// the days one period, applied when Show is pressed. A client or a visit is narrowed to from a link to it (../route.ts,
// activityPath), and shown beside them as a filter to take off; pages opened are shown by a box of their own.

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { DateRange } from "@maneman/ui/DateRange";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useState } from "react";
import { activity } from "../content/activity.ts";
import styles from "./narrow.module.css";
import { ACTIONS, ACTOR_KINDS, type Filters } from "./filters.ts";

const copy = activity.filters;

interface Box {
  readonly label: string;
  readonly hint?: string;
  readonly value: string | undefined;
  readonly onChange: (value: string) => void;
}

function TextBox({ label, hint, value, onChange }: Box) {
  return (
    <Field label={label} labelHidden hint={hint}>
      {(control) => (
        <TextInput
          {...control}
          placeholder={label}
          value={value ?? ""}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** One of a list, or any: whose kind of entry, or which action. */
function NarrowChoice({
  label,
  value,
  onChange,
  any,
  options,
}: Box & { any: string; options: readonly [string, string][] }) {
  return (
    <Field label={label} labelHidden>
      {(control) => (
        <Select
          {...control}
          pill
          width="choice"
          value={value ?? ""}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        >
          <option value="">{any}</option>
          {options.map(([option, said]) => (
            <option key={option} value={option}>
              {said}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

const KIND_OPTIONS = ACTOR_KINDS.map((kind): [string, string] => [kind, copy.kinds[kind]]);
const ACTION_OPTIONS = ACTIONS.map((action): [string, string] => [action, activity.actions[action]]);

export function Narrow({ filters, onApply }: { filters: Filters; onApply: (filters: Filters) => void }) {
  const [draft, setDraft] = useState(filters);
  // A filter changed from outside the form, a chip taken off or the pages-opened box, comes into the draft alone: what
  // was chosen and not yet shown stays, and the form, and the keyboard in it, stay where they are.
  const [seen, setSeen] = useState(filters);
  if (seen !== filters) {
    const changed = (Object.keys({ ...seen, ...filters }) as (keyof Filters)[]).filter(
      (name) => seen[name] !== filters[name],
    );
    setSeen(filters);
    setDraft({ ...draft, ...Object.fromEntries(changed.map((name) => [name, filters[name]])) });
  }
  const box = (name: keyof Filters) => ({
    value: draft[name]?.toString(),
    onChange: (value: string) => {
      setDraft({ ...draft, [name]: value === "" ? undefined : value });
    },
  });
  return (
    <form
      className={styles.filters}
      aria-label={copy.label}
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft);
      }}
    >
      <NarrowChoice label={copy.kind} any={copy.kinds.any} options={KIND_OPTIONS} {...box("actor_kind")} />
      <TextBox label={copy.actor} {...box("actor")} />
      <NarrowChoice label={copy.action} any={copy.anyAction} options={ACTION_OPTIONS} {...box("action")} />
      <DateRange
        open
        label={copy.days}
        fromLabel={copy.from}
        toLabel={copy.to}
        from={draft.from ?? ""}
        to={draft.to ?? ""}
        shownFrom={draft.from === undefined ? copy.from : plainDate(draft.from)}
        shownTo={draft.to === undefined ? copy.to : plainDate(draft.to)}
        onFrom={box("from").onChange}
        onTo={box("to").onChange}
      />
      <div className={styles.apply}>
        <SubmitButton icon={ACTION_ICONS.funnel}>{copy.show}</SubmitButton>
        <Button
          icon={ACTION_ICONS.x}
          variant="outline"
          size="small"
          onClick={() => {
            const kept = { person: filters.person, visit: filters.visit, reads: filters.reads };
            setDraft(kept);
            onApply(kept);
          }}
        >
          {copy.clear}
        </Button>
      </div>
    </form>
  );
}
