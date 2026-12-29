// Stock's movements: what moved, where, why and by whom, sorted and narrowed on the page. The latest come with the
// stock itself; those of the days chosen are asked of the API
// (docs/decisions/0392-rows-deleted-together-totals-and-periods.md).

import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { ANY_DAY, someDays, useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { indiaDate } from "@maneman/web-kit/dates";
import { amountsWhole, dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime } from "@maneman/web-kit/plain-date";
import { useState } from "react";
import type { Stock, StockMovements } from "../api.ts";
import { firstShown } from "../content/common.ts";
import { stock as copy } from "../content/stock.ts";
import { useDaysAsked, type Days } from "../lib/days-asked.ts";
import { useIsPhone } from "../lib/media.ts";
import { recordedBy } from "../lib/who.ts";
import { skuOf } from "./holdings.ts";
import { stockApi } from "./stock-api.ts";
import { placeName } from "./StockForm.tsx";
import styles from "./stock.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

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

/** What the table and the phone's list say of a movement. */
const saying = (stock: Stock) => ({
  item: (row: Movement) =>
    stock.consumables.find((each) => each.code === row.consumable_code)?.name ?? row.consumable_code,
  place: (row: Movement) => placeName(stock, row.place_id),
  when: (row: Movement) => dayTime(row.at),
  change: (row: Movement) => words.change(row.quantity, skuOf(stock, row.consumable_code)),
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

interface Drawn {
  readonly said: ReturnType<typeof saying>;
  readonly view: TableView<Movement>;
}

const keyOf = ({ at }: Movement, index: number): string => `${at}-${String(index)}`;

function MovementsTable({ said, view }: Drawn) {
  const { item, place, why, who } = said;
  return (
    <TableScroll labelledBy="stock-movements">
      <Table controls>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((movement, index) => (
            <tr key={keyOf(movement, index)}>
              <td>{said.when(movement)}</td>
              <td>{keptWhole(item(movement))}</td>
              <td>{place(movement)}</td>
              {/* What left a place in the error's red, as the redesign draws it. */}
              <td className={classes(FIGURE, movement.quantity < 0 && styles.taken)}>{said.change(movement)}</td>
              <td>
                {why(movement)}
                {movement.note !== null && <CellDetail>{movement.note}</CellDetail>}
                <CellDetail once={WHO}>{who(movement)}</CellDetail>
              </td>
              <td className={givesWay(WHO)}>{who(movement)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** Each a row, what changed at its end; who used it is said once, being the place it came out of. */
function PhoneList({ said, view }: Drawn) {
  return (
    <ListRows label={words.title} inPanel>
      {view.shown.map((movement, index) => {
        const place = said.place(movement);
        const who = said.who(movement);
        return (
          <ListRow
            key={keyOf(movement, index)}
            title={keptWhole(dotsKept(said.item(movement)))}
            meta={dotted(said.when(movement), place, said.why(movement), movement.note, who === place ? null : who)}
            end={amountsWhole(said.change(movement))}
            endTone={movement.quantity < 0 ? STATE_TONES.stock.taken : "plain"}
            endFigure
          />
        );
      })}
    </ListRows>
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
    search: (row) => [said.item(row), said.place(row), said.why(row), said.who(row), row.note ?? ""].join(" "),
    sorted: { column: 0, direction: "descending" },
    period: { chosen: period, choose: setPeriod },
  });
  const List = useIsPhone() ? PhoneList : MovementsTable;
  return (
    <Panel titleId="stock-movements" title={asked ? words.ofPeriod : words.title}>
      {!asked && rows.length === 0 ? (
        <EmptyState look="panel" line={words.none} />
      ) : (
        <>
          <Narrowing view={view} label={words.narrow} />
          {asked && loaded.state === "loading" && <PanelLoading />}
          {asked && loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
          {(!asked || read !== null) && (
            <>
              <List said={said} view={view} />
              <TableEnd view={view} />
            </>
          )}
          {read?.more === true && <Note>{firstShown(read.movements.length)}</Note>}
        </>
      )}
    </Panel>
  );
}
