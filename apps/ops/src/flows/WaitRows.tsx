// A wait's rows in its drawer (./StepDrawer.tsx): how long it is and from when, and where someone goes whose time had
// come already.

import { EditableRow } from "@maneman/ui/EditableRow";
import { NumberInput, Select, type FieldControl } from "@maneman/ui/Field";
import { ReadRow } from "@maneman/ui/RecordRows";
import { TimePicker } from "@maneman/ui/TimePicker";
import form from "@maneman/ui/forms.module.css";
import { inDaytime } from "@rules/policy/flow-daytime.ts";
import type { FlowStep } from "@rules/policy/flows.ts";
import { EDITING } from "../content/common.ts";
import { drawers as copy, editing as words } from "../content/flow-drawers.ts";
import { steps } from "../content/flows.ts";
import { ifPast, skipsToNext } from "./drawer-words.ts";
import type { Editing } from "./editing.ts";
import { AfterRow, PickRow, type Pick } from "./EditRows.tsx";
import { pastPick, typedOf, waitEndsAt, waitOf, type IfPast, type Unit } from "./flow-edit.ts";
import { otherWay } from "./flow-tree.ts";
import type { FlowPage, FlowView } from "./flow-view.ts";
import { countedWords, endsAt, waitLength } from "./step-words.ts";
import { countsFrom, lengthSet, MOST, unitsWith, type LengthDraft } from "./wait-length.ts";
import styles from "./step-drawer.module.css";

type Wait = Extract<FlowStep, { kind: "wait" }>;

/** The boxes of a wait's length: how many, of what, and from when where that is asked. */
export function LengthBoxes(props: {
  readonly control: FieldControl;
  readonly draft: LengthDraft;
  readonly type: (next: LengthDraft) => void;
  readonly units: readonly Unit[];
  /** What it may count from, in words; empty for one that waits for something to happen. */
  readonly from: readonly string[];
}) {
  const { control, draft, type, units, from } = props;
  return (
    <span className={styles.boxes}>
      <span className={styles.pair}>
        <NumberInput
          {...control}
          width="figure"
          value={draft.many}
          onChange={(event) => {
            type({ ...draft, many: event.target.value });
          }}
        />
        <Select
          aria-label={words.unit}
          value={draft.unit}
          onChange={(event) => {
            const unit = units.find((each) => each === event.target.value);
            if (unit !== undefined) type({ ...draft, unit });
          }}
        >
          {units.map((unit) => (
            <option key={unit} value={unit}>
              {steps.units[unit][1]}
            </option>
          ))}
        </Select>
      </span>
      {from.length > 0 && (
        <Select
          aria-label={words.countedFrom}
          width="area"
          value={draft.from}
          onChange={(event) => {
            type({ ...draft, from: event.target.value });
          }}
        >
          {from.map((what, at) => (
            <option key={what} value={String(at)}>
              {what}
            </option>
          ))}
        </Select>
      )}
    </span>
  );
}

function LengthRow({ flow, step, editing }: { flow: FlowView; step: Wait; editing: Editing | null }) {
  const typed = typedOf(flow, step);
  const shown = waitLength(flow, step);
  if (editing === null || typed === null) return <ReadRow label={copy.waitsFor} value={shown} />;
  // Whether it may be changed at all is asked of a change that could not be the one it has.
  const other = waitOf(flow, editing.release, step.id, { ...typed, many: typed.many === MOST ? 1 : typed.many + 1 });
  if (!editing.allows(other)) return <ReadRow label={copy.waitsFor} value={shown} />;
  const { all, at } = countsFrom(flow, step);
  return (
    <EditableRow<LengthDraft>
      label={copy.waitsFor}
      words={EDITING}
      value={shown}
      start={() => ({ many: String(typed.many), unit: typed.unit, from: String(at) })}
      save={async (draft) => {
        const now = lengthSet(flow, editing.release, step, draft);
        if (typeof now === "string") return now;
        return editing.allows(now) ? editing.keep(now) : null;
      }}
    >
      {(control, draft, type) => (
        <LengthBoxes
          control={control}
          draft={draft}
          type={type}
          units={unitsWith(typed.unit)}
          from={all.map((counted) => countedWords(flow, step.id, counted))}
        />
      )}
    </EditableRow>
  );
}

/** The time of day a wait in days ends, which is as its day begins while it has none. */
function TimeRow({ flow, step, editing }: { flow: FlowView; step: Wait; editing: Editing | null }) {
  if ("events" in step.until || !("days" in step.until.by)) return null;
  const { at } = step.until;
  const shown = at === undefined ? null : steps.fromHour(endsAt(step) ?? "");
  const set = (time: string | null) => waitEndsAt(flow.definition, step.id, time);
  const mayChange = editing?.allows(set(at === FIRST ? null : FIRST)) === true;
  if (!mayChange) return shown === null ? null : <ReadRow label={copy.time} value={shown} />;
  return (
    <EditableRow<string>
      label={copy.time}
      words={EDITING}
      value={shown ?? copy.noTime}
      start={() => at ?? ""}
      save={async (typed) => {
        if (typed !== "" && inDaytime(typed) !== typed) return words.daytime;
        const now = set(typed === "" ? null : typed);
        return editing.allows(now) ? editing.keep(now) : null;
      }}
    >
      {(control, typed, type) => <TimePicker {...control} label={copy.time} value={typed} onTime={type} />}
    </EditableRow>
  );
}
/** The first hour a wait may end at. */
const FIRST = inDaytime("00:00");

const PASTS = [
  ["on", copy.goesStraightOn],
  ["skip", copy.skips],
  ["end", copy.leaves],
] as const satisfies readonly (readonly [IfPast, string])[];

/** Which of the three a wait does now; none of them for one whose time past leads to steps of its own, or past the next wait. */
function pastNow(flow: FlowView, step: Wait): IfPast | "other" {
  const to = otherWay(step);
  if (to === null) return "on";
  const kind = flow.definition.steps.find(({ id }) => id === to)?.kind;
  if (kind === "end") return "end";
  return kind === "wait" && skipsToNext(flow, step) ? "skip" : "other";
}

function PastRow({ page, step }: { page: FlowPage; step: Wait }) {
  const { flow } = page;
  const shown = ifPast(flow, step);
  if (shown === null) return null;
  const picks = PASTS.map(([past, said]): Pick => [past, said, pastPick(flow.definition, step, past)]);
  const value = pastNow(flow, step);
  // One that names where it goes is as long as a sentence.
  const isLong = value === "other";
  return <PickRow page={page} label={copy.ifPast} wholeLine={isLong} value={value} shown={shown} picks={picks} />;
}

export function WaitRows({ page, step }: { page: FlowPage; step: Wait }) {
  const { flow, editing } = page;
  return (
    <div className={form.record}>
      <LengthRow flow={flow} step={step} editing={editing} />
      <TimeRow flow={flow} step={step} editing={editing} />
      <PastRow page={page} step={step} />
      <AfterRow page={page} id={step.id} />
      {flow.in_it !== null && <ReadRow label={copy.waitingNow} value={copy.clients(flow.waiting[step.id] ?? 0)} />}
    </div>
  );
}
