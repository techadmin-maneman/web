// Admin · Targets (docs/decisions/0154-targets-and-reporting-access.md): each month's plan, city by city, by measure,
// beneath each measure's name how far the city has come, a line filling towards its target (docs/decisions/0317-
// targets-progress.md). A measure is changed where it reads; an emptied one is taken off. Beneath, every target the
// month holds, to compare.

import { EmptyState } from "@maneman/ui/EmptyState";
import { whoWords } from "../lib/who.ts";
import { Field, Select } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { columnWidth, type ColumnWidth, FIGURE, Table } from "@maneman/ui/Table";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { ProgressLine } from "@maneman/ui/Progress";
import type { Success } from "@maneman/web-kit/api";
import { apiNow } from "@maneman/web-kit/clock";
import { fullMonth, monthInIndia } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import type { paths } from "../api-schema.ts";
import { FigureRow } from "@maneman/ui/RecordRows";
import { targets as copy } from "../content/targets.ts";
import { useAccess } from "../lib/access.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import styles from "./targets.module.css";
import { targetsApi } from "./targets-api.ts";

type Targets = Success<paths["/api/targets"]["get"]>;
type Measure = Targets["measures"][number];
type Progress = Success<paths["/api/targets/progress"]["get"]>["progress"];

/** Below half its target, a line in the accent, as the design marks one behind. */
const BEHIND = 0.5;

/**
 * How far a measure has come, beneath its name: this month's so far, a month gone's in all, and a line filling towards
 * its target where one is set. Acquisition cost has no line, as a cost is better the less of its target it fills.
 */
function ProgressNote(props: { month: string; measure: Measure; actual: number | null; target: number | null }) {
  if (props.actual === null) return null;
  const figure = quantity(props.actual);
  const words =
    props.month === monthInIndia(apiNow()) ? copy.soFar(figure) : copy.inMonth(figure, fullMonth(props.month));
  const share =
    props.target === null || props.target === 0 || props.measure === "cac" ? null : props.actual / props.target;
  return (
    <>
      {words}
      {share !== null && (
        <ProgressLine className={styles.meter} value={share} tone={share < BEHIND ? "accent" : "strong"} />
      )}
    </>
  );
}

/** Each month from the first a target may be set in to the last, in order. */
function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  for (let month = first; month <= last;) {
    months.push(month);
    const [year = 0, number = 1] = month.split("-").map(Number);
    month = number === 12 ? `${String(year + 1)}-01` : `${String(year)}-${String(number + 1).padStart(2, "0")}`;
  }
  return months;
}

function TargetChoice(props: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
}) {
  return (
    <Field label={props.label} labelHidden>
      {(control) => (
        <Select
          {...control}
          pill
          width="choice"
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          {props.options.map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** A city's target for each measure this month, each changed where it reads. */
function CityTargets(props: {
  list: Targets;
  city: string;
  progress: Progress | null;
  onSaved: (list: Targets) => void;
}) {
  const { list, city, onSaved } = props;
  const mayChange = useAccess().mayCall("POST /api/targets");
  const mayRemove = useAccess().mayCall("POST /api/targets/remove");
  const save = (measure: Measure, set: number | null) => async (typed: string) => {
    // A target runs to crores, as Indian figures are written: "1,00,00,000".
    const text = typed.replaceAll(",", "").trim();
    if (text !== "" && !/^\d{1,9}$/.test(text)) return copy.errors.invalid_request;
    const figure = text === "" ? null : Number(text);
    if (figure === null && set === null) return null;
    if (figure === null && !mayRemove) return copy.errors.not_permitted;
    const answer =
      figure === null
        ? await targetsApi.removeTarget({ month: list.month, city, measure })
        : await targetsApi.setTarget({ month: list.month, city, measure, target: figure });
    if (!answer.ok) return errorText(copy.errors, answer);
    onSaved(answer.body);
    return null;
  };
  return (
    <SettingPairs>
      {list.measures.map((measure) => {
        const set = list.targets.find((each) => each.city === city && each.measure === measure)?.target ?? null;
        const actual = props.progress?.find((each) => each.city === city && each.measure === measure)?.actual ?? null;
        return (
          <FigureRow
            key={`${city}/${measure}`}
            label={copy.measures[measure]}
            value={set}
            shown={set === null ? copy.notSet : copy.target(quantity(set))}
            now={set === null ? copy.notSet : quantity(set)}
            note={
              actual === null ? undefined : (
                <ProgressNote month={list.month} measure={measure} actual={actual} target={set} />
              )
            }
            mayChange={mayChange}
            save={save(measure, set)}
          />
        );
      })}
    </SettingPairs>
  );
}

/** The targets' columns by what each holds: the city, the measure, the target and who set it. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = ["short", undefined, "amount", undefined];

/** Every target the month holds, to compare. */
function TargetTable({ list }: { list: Targets }) {
  if (list.targets.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <Table>
      <thead>
        <tr>
          {Object.values(copy.columns).map((column, at) => (
            <th key={column} scope="col" className={columnWidth(WIDTHS[at])}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {list.targets.map((target) => (
          <tr key={`${target.city}/${target.measure}`}>
            <td>{target.city}</td>
            <td>{copy.measures[target.measure]}</td>
            <td className={FIGURE}>{quantity(target.target)}</td>
            <td>{whoWords(target.set_by)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function MonthTargets({ month, onMonth }: { month: string | null; onMonth: (month: string) => void }) {
  const load = useCallback(() => targetsApi.targets(month === null ? {} : { month }), [month]);
  const [loaded, retry] = useLoad(load);
  // How far each city has come is read on its own: a page without it still sets targets.
  const loadProgress = useCallback(() => targetsApi.progress(month === null ? {} : { month }), [month]);
  const [progress] = useLoad(loadProgress);
  const [saved, setSaved] = useState<Targets | null>(null);
  const [city, setCity] = useState<string | null>(null);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const list = saved ?? loaded.value;
  const shown = city ?? list.cities[0] ?? "";
  return (
    <>
      <Toolbar label={copy.title}>
        <TargetChoice
          label={copy.month}
          value={list.month}
          options={monthsBetween(list.first_month, list.last_month).map((each) => [each, fullMonth(each)])}
          onChange={onMonth}
        />
        <TargetChoice
          label={copy.city}
          value={shown}
          options={list.cities.map((each) => [each, each])}
          onChange={setCity}
        />
      </Toolbar>
      <Panel titleId="targets" title={shown}>
        <CityTargets
          list={list}
          city={shown}
          progress={progress.state === "loaded" ? progress.value.progress : null}
          onSaved={setSaved}
        />
      </Panel>
      <Panel titleId="targets-all" title={copy.all}>
        <TargetTable list={list} />
      </Panel>
    </>
  );
}

export function TargetsScreen() {
  const [month, setMonth] = useState<string | null>(null);
  return (
    <div className={form.screen}>
      <MonthTargets key={month ?? "now"} month={month} onMonth={setMonth} />
    </div>
  );
}
