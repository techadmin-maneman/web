// How often a call is tried, and how late it may go, each changed where it reads in its drawer (./CallDrawer.tsx).

import { EditableRow } from "@maneman/ui/EditableRow";
import { NumberInput, type FieldControl } from "@maneman/ui/Field";
import { ValueRow } from "@maneman/ui/ValueRow";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { MOST_TRIES } from "@rules/policy/calls.ts";
import type { FlowStep, Length } from "@rules/policy/flows.ts";
import { useState } from "react";
import { callSaid as copy } from "../content/call-said.ts";
import { DRAFT_ROW } from "./draft-row.ts";
import { LATES, MOST_APART, saysLate, within, type TriesTyped } from "./finds.ts";
import { useTyped } from "../lib/Unsaved.tsx";
import styles from "./step-drawer.module.css";

type Call = Extract<FlowStep, { kind: "call" }>;
/** Keeps a call's words with these in place of its own. */
export type Keep<Part> = (part: Part) => Promise<{ readonly ok: true } | ({ readonly ok: false } & Failure)>;

/** A row's control as each of its two boxes takes it: `isSecond` says which of them was refused. */
function controlsOf({ id, ...refused }: FieldControl, isSecond: boolean) {
  return isSecond ? [{ id }, refused] : [{ id, ...refused }, {}];
}

type Tries = Pick<Call, "tries" | "hours_apart">;

interface TriesBoxesProps {
  readonly control: FieldControl;
  readonly typed: TriesTyped;
  readonly type: (next: TriesTyped) => void;
  /** Whether it is the hours apart that were refused, and not the tries. */
  readonly areHours: boolean;
}

export function TriesBoxes({ control, typed, type, areHours }: TriesBoxesProps) {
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
      {...DRAFT_ROW}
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
    <ValueRow
      kind="choice"
      undo={false}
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
