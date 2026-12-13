// Stock's movements: what moved, where, why and by whom, sorted and narrowed on the page. The latest come with the
// stock itself; those of the days chosen are asked of the API
// (docs/decisions/0392-rows-deleted-together-totals-and-periods.md).

import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { ANY_DAY, someDays, useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useState } from "react";
import type { Stock, StockMovements } from "../api.ts";
import { firstShown } from "../content/common.ts";
import { stock as copy } from "../content/stock.ts";
import { useDaysAsked, type Days } from "../lib/days-asked.ts";
import { recordedBy } from "../lib/who.ts";
import { skuOf } from "./holdings.ts";
import { stockApi } from "./stock-api.ts";
import { placeName } from "./StockForm.tsx";
import styles from "./stock.module.css";

const words = copy.movements;
type Movement = Stock["movements"][number];

/** The movements of the days chosen; null while none are, as the latest came with the stock. */
const movementsOf = async (days: Days) =>
  days.from === undefined && days.to === undefined ? { ok: true as const, body: null } : stockApi.movements(days);

/** The stock with the places these movements name that it does not hold, so each still says where it was. */
function naming(stock: Stock, read: StockMovements | null): Stock {
  if (read === null) return stock;
  const held = new Set([...stock.places, ...stock.other_places].map((place) => place.id));
  return { ...stock, other_places: [...stock.other_places, ...read.other_places.filter(({ id }) => !held.has(id))] };
}

/** A movement's item, place, reason and who made it, as the table says them. */
const saying = (stock: Stock) => ({
  item: (row: Movement) =>
    stock.consumables.find((each) => each.code === row.consumable_code)?.name ?? row.consumable_code,
  place: (row: Movement) => placeName(stock, row.place_id),
  why: (row: Movement) => words.reasons[row.reason],
  who: (row: Movement) => (row.reason === "used" ? placeName(stock, row.by) : recordedBy(row.by)),
});

/** As the table narrows, who made a movement stands beneath why. */
const WHO = "first";

function columnsFor({ item, place, why, who }: ReturnType<typeof saying>): readonly Column<Movement>[] {
  const [when, what, where, change, reason, by] = words.columns;
  return [
    { label: when, sort: (row) => row.at, day: (row) => indiaDate(row.at), width: "amount" },
    { label: what, sort: item, choice: item },
    { label: where, sort: place, choice: place, width: "amount" },
    { label: change, sort: (row) => row.quantity, width: "count" },
    { label: reason, sort: why, choice: why, width: "state" },
    { label: by, sort: who, givesWay: WHO },
  ];
}

function MovementsTable({ stock, view }: { stock: Stock; view: TableView<Movement> }) {
  const { item, place, why, who } = saying(stock);
  return (
    <>
      <TableScroll labelledBy="stock-movements">
        <Table controls>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((movement, index) => (
              <tr key={`${movement.at}-${String(index)}`}>
                <td>
                  {shortDate(indiaDate(movement.at))}, {indiaClock(movement.at)}
                </td>
                <td>{keptWhole(item(movement))}</td>
                <td>{place(movement)}</td>
                {/* What left a place in the error's red, as the redesign draws it. */}
                <td className={classes(FIGURE, movement.quantity < 0 && styles.taken)}>
                  {words.change(movement.quantity, skuOf(stock, movement.consumable_code))}
                </td>
                <td>
                  {why(movement)}
                  <CellDetail once={WHO}>{who(movement)}</CellDetail>
                </td>
                <td className={givesWay(WHO)}>{who(movement)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

export function Movements(props: { stock: Stock }) {
  const [period, setPeriod] = useState(ANY_DAY);
  const [loaded, retry] = useDaysAsked(period, movementsOf);
  const read = loaded.state === "loaded" ? loaded.value : null;
  const asked = someDays(period);
  const stock = naming(props.stock, read);
  const rows = asked ? (read?.movements ?? []) : stock.movements;
  const said = saying(stock);
  const view = useTableView(rows, columnsFor(said), {
    search: (row) => [said.item(row), said.place(row), said.why(row), said.who(row)].join(" "),
    sorted: { column: 0, direction: "descending" },
    period: { chosen: period, choose: setPeriod },
  });
  return (
    <Panel titleId="stock-movements" title={asked ? words.ofPeriod : words.title}>
      {!asked && rows.length === 0 ? (
        <EmptyState look="panel" line={words.none} />
      ) : (
        <>
          <Narrowing view={view} label={words.narrow} />
          {asked && loaded.state === "loading" && <PanelLoading />}
          {asked && loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
          {(!asked || read !== null) && <MovementsTable stock={stock} view={view} />}
          {read?.more === true && <Note>{firstShown(read.movements.length)}</Note>}
        </>
      )}
    </Panel>
  );
}
