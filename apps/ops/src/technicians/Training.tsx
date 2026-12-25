// A technician's training: the day it is expected to end, given when they are added or on their details. In training
// through that day, they take no visit of any kind, and are out of it from the next, or once ops clear the date
// (docs/decisions/0278-a-technician-in-training-takes-no-visits.md).

import { EditableRow } from "@maneman/ui/EditableRow";
import { DateInput, Field, Label } from "@maneman/ui/Field";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { inTraining } from "@rules/policy/training.ts";
import { technicians } from "../content.ts";
import { EDITING } from "../content/common.ts";
import styles from "./technicians.module.css";

const copy = technicians.training;

/** The day a new technician's training is expected to end; left blank, they are not in training. */
export function TrainingField({ value, onChange }: { value: string; onChange: (day: string) => void }) {
  return (
    <Field label={copy.optional}>
      {(control) => (
        <DateInput
          {...control}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** What their training row reads: none, the day it ends, or the day it ended. */
function trainingWords(endsOn: string | null): string {
  if (endsOn === null) return copy.none;
  return inTraining(endsOn, todayInIndia(apiNow())) ? copy.upTo(plainDay(endsOn)) : copy.ended(plainDay(endsOn));
}

/** Their training on their details: the day it is expected to end, changed, or cleared once it is done. */
export function TrainingRow({
  endsOn,
  mayChange,
  save,
}: {
  endsOn: string | null;
  mayChange: boolean;
  save: (endsOn: string | null) => Promise<string | null>;
}) {
  return (
    <EditableRow<string>
      label={copy.label}
      words={EDITING}
      mayChange={mayChange}
      value={trainingWords(endsOn)}
      start={() => endsOn ?? ""}
      save={(typed) => save(typed === "" ? null : typed)}
    >
      {(control, typed, type) => (
        // The row's name says Training; over the box, which day it asks for, as a price's boxes say theirs.
        <span className={styles.trainingBox}>
          <Label htmlFor={control.id}>{copy.until}</Label>
          <DateInput
            {...control}
            aria-label={copy.until}
            value={typed}
            onChange={(event) => {
              type(event.target.value);
            }}
          />
        </span>
      )}
    </EditableRow>
  );
}
