// How right the forecast was, beneath it on the Supply plan (docs/decisions/0183-forecast-accuracy.md): the city's last
// measured periods, and each item across them, the furthest off first.

import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import type { Success } from "@maneman/web-kit/api";
import { quantity } from "@maneman/web-kit/figures";
import { EmptyState } from "@maneman/ui/EmptyState";
import { BarChart } from "@maneman/ui/BarChart";
import { ViewRows } from "@maneman/ui/ListRow";
import { classes } from "@maneman/ui/classes";
import { columnWidth, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { useCallback } from "react";
import type { paths } from "../api-schema.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan } from "../content/supply-plan.ts";
import { useIsPhone } from "../lib/media.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { dayAfter } from "./Forecast.tsx";
import { RowHead } from "@maneman/ui/RowHead";
import { supplyPlanApi } from "./supply-plan-api.ts";
import styles from "./forecast.module.css";
import plan from "./supply-plan.module.css";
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

/** What a period, or an item, was forecast and used, each after its column's name, those measured. */
function metaOf(of: Accuracy["items"][number] | Accuracy["periods"][number]): string {
  const [, expected, used, , bias, within] = copy.periodColumns;
  const said = (column: string | undefined, figure: string | null) =>
    column === undefined || figure === null ? null : copy.said(column, figure);
  return dotted(
    said(expected, quantity(of.expected)),
    said(used, quantity(of.actual)),
    said(bias, of.bias_percent === null ? null : copy.bias(of.bias_percent)),
    "within_high_percent" in of
      ? said(within, of.within_high_percent === null ? null : copy.percent(of.within_high_percent))
      : null,
  );
}

/** What a phone's list is of, over its rows. */
const PhoneHead = ({ title }: { title: string }) => (
  <div className={classes(plan.groupLine, plan.phoneGroup)}>
    <span className={plan.groupTitle}>{title}</span>
  </div>
);

function PhoneLists({ accuracy }: { accuracy: Accuracy }) {
  const [, , , offBy = ""] = copy.periodColumns;
  const endOf = (value: number | null) => (value === null ? undefined : copy.said(offBy, copy.percent(value)));
  return (
    <>
      <PhoneHead title={copy.byPeriod} />
      <ViewRows
        rows={accuracy.periods}
        label={copy.byPeriod}
        row={(each) => ({
          key: each.period_start,
          title: dayAfter(each.period_start, 0, true),
          meta: metaOf(each),
          end: endOf(each.error_percent),
        })}
      />
      <PhoneHead title={copy.byItem} />
      <ViewRows
        rows={accuracy.items}
        label={copy.byItem}
        row={(each) => ({
          key: each.consumable_code,
          title: keptWhole(each.name),
          meta: metaOf(each),
          end: endOf(each.error_percent),
        })}
      />
    </>
  );
}

function Measured({ accuracy }: { accuracy: Accuracy }) {
  const phone = useIsPhone();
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
      {phone ? <PhoneLists accuracy={accuracy} /> : <DeskTables accuracy={accuracy} />}
    </>
  );
}

function DeskTables({ accuracy }: { accuracy: Accuracy }) {
  return (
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
  );
}

export function AccuracyPart({ city }: { city: string }) {
  const load = useCallback(() => supplyPlanApi.accuracy({ city }), [city]);
  const [loaded, retry] = useLoad(load);
  return (
    <>
      <h3 className={classes(typeLook("card", form.ruleTitle), styles.accuracy)}>{copy.title}</h3>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Measured accuracy={loaded.value} />}
    </>
  );
}
