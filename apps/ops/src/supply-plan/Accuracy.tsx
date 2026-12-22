// How right the forecast was, beneath it on the Supply plan (docs/decisions/0183-forecast-accuracy.md): the city's last
// measured periods, and each item across them, the furthest off first.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { Success } from "@maneman/web-kit/api";
import { quantity } from "@maneman/web-kit/figures";
import { EmptyState } from "@maneman/ui/EmptyState";
import { BarChart } from "@maneman/ui/BarChart";
import { classes } from "@maneman/ui/classes";
import { columnWidth, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { useCallback } from "react";
import type { paths } from "../api-schema.ts";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan } from "../content/supply-plan.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { dayAfter } from "./Forecast.tsx";
import { RowHead } from "@maneman/ui/RowHead";
import { supplyPlanApi } from "./supply-plan-api.ts";
import styles from "./forecast.module.css";
import { NoValue } from "@maneman/ui/NoValue";

type Accuracy = Success<paths["/api/stock/forecast-accuracy"]["get"]>;

const copy = supplyPlan.accuracy;

/** "18%" and "+4%", or NoValue where nothing was used to measure by. */
const percentOf = (value: number | null) => (value === null ? <NoValue /> : copy.percent(value));
const biasOf = (value: number | null) => (value === null ? <NoValue /> : copy.bias(value));

function Head({ columns }: { columns: readonly string[] }) {
  return (
    <thead>
      <tr>
        {columns.map((column, index) => (
          <th key={column} scope="col" className={index === 0 ? undefined : classes(FIGURE, columnWidth("count"))}>
            {column}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Measured({ accuracy }: { accuracy: Accuracy }) {
  if (accuracy.periods.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <BarChart
        label={copy.chart}
        outOf={100}
        bars={accuracy.periods.map((period) => ({
          key: period.period_start,
          label: dayAfter(period.period_start, 0, true),
          value: period.error_percent ?? 0,
          shown: percentOf(period.error_percent),
        }))}
      />
      <TableScroll labelledBy="plan-forecast">
        <Table>
          <Head columns={copy.periodColumns} />
          <tbody>
            {accuracy.periods.map((period) => (
              <tr key={period.period_start}>
                <RowHead>{dayAfter(period.period_start, 0, true)}</RowHead>
                <td className={FIGURE}>{quantity(period.expected)}</td>
                <td className={FIGURE}>{quantity(period.actual)}</td>
                <td className={FIGURE}>{percentOf(period.error_percent)}</td>
                <td className={FIGURE}>{biasOf(period.bias_percent)}</td>
                <td className={FIGURE}>{percentOf(period.within_high_percent)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <Table>
          <Head columns={copy.itemColumns} />
          <tbody>
            {accuracy.items.map((item) => (
              <tr key={item.consumable_code}>
                <RowHead>{keptWhole(item.name)}</RowHead>
                <td className={FIGURE}>{quantity(item.expected)}</td>
                <td className={FIGURE}>{quantity(item.actual)}</td>
                <td className={FIGURE}>{percentOf(item.error_percent)}</td>
                <td className={FIGURE}>{biasOf(item.bias_percent)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </>
  );
}

export function AccuracyPart({ city }: { city: string }) {
  const load = useCallback(() => supplyPlanApi.accuracy({ city }), [city]);
  const [loaded, retry] = useLoad(load);
  return (
    <>
      <h3 className={classes(form.ruleTitle, styles.accuracy)}>{copy.title}</h3>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Measured accuracy={loaded.value} />}
    </>
  );
}
