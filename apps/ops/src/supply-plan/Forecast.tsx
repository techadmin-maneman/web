// The forecast on the Supply plan (docs/decisions/0182-the-events-calendar.md): one city at a time, each item's expected
// use in each period of the latest run, with its high case, opening to what makes each figure
// (docs/decisions/0179-demand-forecast.md); and beneath, how right the forecasts before it were.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { Success } from "@maneman/web-kit/api";
import { plainDate } from "@maneman/web-kit/plain-date";
import { addDays, dayMonth, todayInIndia } from "@maneman/web-kit/dates";
import { amountOf, quantity } from "@maneman/web-kit/figures";
import { Panel } from "@maneman/ui/Panel";
import { Field, Select } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { classes } from "@maneman/ui/classes";
import { ExpandedRow, ExpandListRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { columnWidth, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { useCallback, useState } from "react";
import type { paths } from "../api-schema.ts";
import { supplyPlan } from "../content/supply-plan.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { AccuracyPart } from "./Accuracy.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./forecast.module.css";
import { useIsPhone } from "../lib/media.ts";
import { supplyPlanApi } from "./supply-plan-api.ts";
import { apiNow } from "@maneman/web-kit/clock";

type Forecast = Success<paths["/api/stock/forecast"]["get"]>;

const copy = supplyPlan.forecast;
/** "21 Sep", or with its year, of the day `days` after an ISO date. */
export function dayAfter(date: string, days: number, year = false): string {
  const day = addDays(date, days);
  return year ? plainDate(day) : dayMonth(day);
}

type ForecastLine = Forecast["lines"][number];

interface Item {
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly periods: ReadonlyMap<number, ForecastLine>;
}

/** A period still ahead: its place in the run, and its first day as its head says it. */
interface Period {
  readonly at: number;
  readonly from: string;
}

interface Shown {
  readonly items: readonly Item[];
  readonly periods: readonly Period[];
}

const LAYERS = ["booked", "due", "pipeline", "baseline"] as const;

/** Whether the figure rests on this layer: the usual use where it is more than the other three added, else those three. */
function isTaken(line: ForecastLine, layer: (typeof LAYERS)[number]): boolean {
  const usual = line.baseline > line.booked + line.due + line.pipeline;
  return usual === (layer === "baseline");
}

const highOf = (line: ForecastLine | undefined): string | null =>
  line !== undefined && line.high > line.expected ? copy.high(quantity(line.high)) : null;

function PeriodCells({ item, periods }: { readonly item: Item; readonly periods: readonly Period[] }) {
  return periods.map(({ at }) => {
    const line = item.periods.get(at);
    const high = highOf(line);
    return (
      <td key={at} className={FIGURE}>
        {quantity(line?.expected ?? 0)}
        {high !== null && <span className={typeLook("secondary", styles.high)}>{high}</span>}
      </td>
    );
  });
}

function LayerCells(props: {
  readonly item: Item;
  readonly periods: readonly Period[];
  readonly layer: (typeof LAYERS)[number];
}) {
  return props.periods.map(({ at }) => {
    const line = props.item.periods.get(at);
    const taken = line !== undefined && isTaken(line, props.layer);
    return (
      <td key={at} className={classes(FIGURE, !taken && styles.notTaken)}>
        {quantity(line?.[props.layer] ?? 0)}
      </td>
    );
  });
}

function PeriodsTable({ items, periods }: Shown) {
  const opened = useOpened();
  return (
    <TableScroll labelledBy="plan-forecast">
      <Table className={styles.forecast}>
        <thead>
          <tr>
            <th scope="col">{copy.item}</th>
            {periods.map(({ at, from }) => (
              <th key={at} scope="col" className={classes(FIGURE, columnWidth("count"))}>
                {from}
              </th>
            ))}
          </tr>
        </thead>
        {items.map((item) => (
          <ExpandRows
            key={item.code}
            {...opened(item.code)}
            name={keptWhole(item.name)}
            meta={copy.counts(item.unit)}
            cells={<PeriodCells item={item} periods={periods} />}
          >
            {LAYERS.map((layer) => (
              <ExpandedRow
                key={layer}
                head={copy.layers[layer]}
                cells={<LayerCells item={item} periods={periods} layer={layer} />}
              />
            ))}
          </ExpandRows>
        ))}
      </Table>
    </TableScroll>
  );
}

/** A phone's: each item's next period, opening to every period and what makes it. */
function PeriodsList({ items, periods, next }: Shown & { readonly next: Period }) {
  const opened = useOpened();
  return (
    <ListRows label={copy.title} inPanel>
      {items.map((item) => {
        const line = item.periods.get(next.at);
        return (
          <ExpandListRow
            key={item.code}
            {...opened(item.code)}
            title={keptWhole(item.name)}
            meta={copy.period(next.from, highOf(line))}
            end={amountOf(line?.expected ?? 0, item.unit)}
            label={item.name}
          >
            {periods.map(({ at, from }) => {
              const each = item.periods.get(at);
              return (
                <ListRow
                  key={at}
                  title={from}
                  meta={each === undefined ? undefined : copy.made(each)}
                  end={quantity(each?.expected ?? 0)}
                  endTone="plain"
                />
              );
            })}
          </ExpandListRow>
        );
      })}
    </ListRows>
  );
}

function itemsOf(lines: Forecast["lines"]): readonly Item[] {
  return [...Map.groupBy(lines, (line) => line.consumable_code)].flatMap(([code, own]) => {
    const [first] = own;
    if (first === undefined) return [];
    return [{ code, name: first.name, unit: first.unit, periods: new Map(own.map((line) => [line.period, line])) }];
  });
}

function Periods({ forecast, city }: { forecast: Forecast; city: string }) {
  const phone = useIsPhone();
  const { run } = forecast;
  if (run === null) return <EmptyState look="panel" line={copy.none} />;
  if (forecast.lines.length === 0) return <EmptyState look="panel" line={copy.empty(city)} />;
  const ranOn = dayAfter(run.run_on, 0, true);
  // The periods not yet over: one past is no longer a plan.
  const today = todayInIndia(apiNow());
  const periods = Array.from({ length: run.horizon_periods }, (_, at) => at)
    .filter((at) => addDays(run.run_on, (at + 1) * run.period_days) > today)
    .map((at) => ({ at, from: dayAfter(run.run_on, at * run.period_days) }));
  const [next] = periods;
  // Every period over, nothing to show, as with no run or no lines: the panel's own line for nothing.
  if (next === undefined) return <EmptyState look="panel" line={copy.stale(ranOn)} />;
  const items = itemsOf(forecast.lines);
  return (
    <>
      <Note>{copy.note(run.period_days, ranOn)}</Note>
      {phone ? (
        <PeriodsList items={items} periods={periods} next={next} />
      ) : (
        <PeriodsTable items={items} periods={periods} />
      )}
    </>
  );
}

export function ForecastPanel({ cities }: { cities: readonly string[] }) {
  const [city, setCity] = useState(cities[0] ?? "");
  const load = useCallback(() => supplyPlanApi.forecast({ city }), [city]);
  const [loaded, retry] = useLoad(load);
  return (
    <Panel
      titleId="plan-forecast"
      title={copy.title}
      actions={
        <Field label={copy.city} labelHidden>
          {(control) => (
            <Select
              {...control}
              pill
              width="choice"
              value={city}
              onChange={(event) => {
                setCity(event.target.value);
              }}
            >
              {cities.map((each) => (
                <option key={each} value={each}>
                  {each}
                </option>
              ))}
            </Select>
          )}
        </Field>
      }
    >
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Periods forecast={loaded.value} city={city} />}
      <AccuracyPart city={city} />
    </Panel>
  );
}
