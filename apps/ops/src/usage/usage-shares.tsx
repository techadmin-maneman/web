// What the Usage page's parts share: the read's rows, several of them added up, each share worked out as the API
// works out one's (src/policy/stock-usage.ts), and a table's heads.

import { NoValue } from "@maneman/ui/NoValue";
import { SortHeads } from "@maneman/ui/TableTools";
import { type TableView } from "@maneman/ui/useTableView";
import type { Success } from "@maneman/web-kit/api";
import { sumOf } from "@maneman/web-kit/figures";
import type { paths } from "../api-schema.ts";
import { usage as copy } from "../content/usage.ts";

export type Usage = Success<paths["/api/stock/usage"]["get"]>;
export type Technician = Usage["technicians"][number];
export type Item = Technician["items"][number];
export type Place = Usage["places"][number];

/** "+30%" and "12%", or NoValue where there is nothing to measure by. */
export const overOf = (percent: number | null) => (percent === null ? <NoValue /> : copy.over(percent));
export const percentOf = (percent: number | null) => (percent === null ? <NoValue /> : copy.percent(percent));

export const expectedBy = (rows: readonly Technician[]) => sumOf(rows, (row) => row.expected_value);
export const overBy = (row: Technician) => row.used_value - row.expected_value;
export function overShare(rows: readonly Technician[]): string | null {
  const expected = expectedBy(rows);
  return expected <= 0 ? null : copy.over(Math.round((100 * sumOf(rows, overBy)) / expected));
}

export const lostBy = (rows: readonly Place[]) => sumOf(rows, (row) => row.lost_value);
export function lostShare(rows: readonly Place[]): string | null {
  const left = sumOf(rows, (row) => row.left_value);
  return left <= 0 ? null : copy.percent(Math.round((1000 * lostBy(rows)) / left) / 10);
}

/** A table's heads that sort, with nothing of its own beside them. */
export function SortedHead<Row>({ view }: { view: TableView<Row> }) {
  return (
    <thead>
      <tr>
        <SortHeads view={view} />
      </tr>
    </thead>
  );
}
