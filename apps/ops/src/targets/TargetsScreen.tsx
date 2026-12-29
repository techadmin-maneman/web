// Admin · Targets (docs/decisions/0154-targets-and-reporting-access.md): each month's plan, city by city, by measure,
// beneath each measure's name how far the city has come, a line filling towards its target (docs/decisions/0317-
// targets-progress.md). A measure is changed where it reads; an emptied one is taken off. Beneath, every target the
// month holds, to compare.

import { EmptyState } from "@maneman/ui/EmptyState";
import { whoWords } from "../lib/who.ts";
import { Field, Select } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { SettingPairs, ValueRow } from "@maneman/ui/ValueRow";
import { columnWidth, type ColumnWidth, FIGURE, Table } from "@maneman/ui/Table";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { ProgressLine } from "@maneman/ui/Progress";
import type { Success } from "@maneman/web-kit/api";
import { apiNow } from "@maneman/web-kit/clock";
import { fullMonth, monthInIndia } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { withoutCommas } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useLayoutEffect, useState } from "react";
import type { paths } from "../api-schema.ts";
import { targets as copy } from "../content/targets.ts";
import { useAccess } from "../lib/access.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import form from "@maneman/ui/forms.module.css";
import styles from "./targets.module.css";
import { targetsApi } from "./targets-api.ts";

type Targets = Success<paths["/api/targets"]["get"]>;
type Measure = Targets["measures"][number];
type Progress = Success<paths["/api/targets/progress"]["get"]>["progress"];

/** Below half its target, a line in amber, as one behind. */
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
  const save = (measure: Measure) => async (typed: string) => {
    // A target runs to crores, as Indian figures are written: "1,00,00,000".
    const text = withoutCommas(typed).trim();
    if (text !== "" && !/^\d{1,9}$/.test(text)) return copy.errors.invalid_request;
    const figure = text === "" ? null : Number(text);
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
          <ValueRow
            kind="figure"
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
            save={save(measure)}
            // One not set before is removed again, by who may.
            undo={set === null && !mayRemove ? false : undefined}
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

const cityOf = (list: Targets, city: string | null) => city ?? list.cities[0] ?? "";

/** The month and the city whose targets are shown. */
function Choices(props: {
  list: Targets;
  month: string;
  city: string | null;
  onMonth: (month: string) => void;
  onCity: (city: string) => void;
}) {
  const { list } = props;
  return (
    <Toolbar label={copy.title}>
      <TargetChoice
        label={copy.month}
        value={props.month}
        options={monthsBetween(list.first_month, list.last_month).map((each) => [each, fullMonth(each)])}
        onChange={props.onMonth}
      />
      <TargetChoice
        label={copy.city}
        value={cityOf(list, props.city)}
        options={list.cities.map((each) => [each, each])}
        onChange={props.onCity}
      />
    </Toolbar>
  );
}

/** One month's targets, and `onRead` with them as they come. */
function MonthTargets(props: {
  month: string | null;
  city: string | null;
  before: string;
  onRead: (list: Targets) => void;
}) {
  const { month, city, onRead } = props;
  const load = useCallback(() => targetsApi.targets(month === null ? {} : { month }), [month]);
  const [loaded, retry, setSaved] = useLoad(load);
  // How far each city has come is read on its own: a page without it still sets targets.
  const loadProgress = useCallback(() => targetsApi.progress(month === null ? {} : { month }), [month]);
  const [progress] = useLoad(loadProgress);
  const list = loaded.state === "loaded" ? loaded.value : null;
  useLayoutEffect(() => {
    if (list !== null) onRead(list);
  }, [list, onRead]);
  if (loaded.state !== "loaded") {
    if (props.before === "") return <PanelWaits loaded={loaded} onRetry={retry} shape="page" />;
    return (
      <Panel titleId="targets" title={props.before}>
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const shown = cityOf(loaded.value, city);
  return (
    <>
      <Panel titleId="targets" title={shown}>
        <CityTargets
          list={loaded.value}
          city={shown}
          progress={progress.state === "loaded" ? progress.value.progress : null}
          onSaved={setSaved}
        />
      </Panel>
      <Panel titleId="targets-all" title={copy.all}>
        <TargetTable list={loaded.value} />
      </Panel>
    </>
  );
}

export function TargetsScreen() {
  const [month, setMonth] = useState<string | null>(null);
  const [city, setCity] = useState<string | null>(null);
  // The choices stay as another month is read, so nothing above the figures moves, and one that failed can be left.
  const [list, setList] = useState<Targets | null>(null);
  return (
    <div className={form.screen}>
      {list !== null && (
        <Choices
          list={list}
          month={month ?? list.month}
          city={city}
          onMonth={(next) => {
            setCity(null);
            setMonth(next);
          }}
          onCity={setCity}
        />
      )}
      <MonthTargets
        key={month ?? "now"}
        month={month}
        city={city}
        before={list === null ? "" : cityOf(list, city)}
        onRead={setList}
      />
    </div>
  );
}
