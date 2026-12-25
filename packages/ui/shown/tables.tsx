// The tables the library page's lists show (./lists.tsx): one with everything a table can carry, and what its rows need.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { ReactNode } from "react";
import { Badge } from "../Badge.tsx";
import {
  ChooseRow,
  ChooseHead,
  ChosenActions,
  useChoosingRows,
  type ChosenAction,
  type Choosing,
} from "../ChosenActions.tsx";
import { ExpandedRow, ExpandRows, useOpened } from "../ExpandRows.tsx";
import { classes } from "../classes.ts";
import { columnWidth, FIGURE, RowOpener, SortButton, Table } from "../Table.tsx";
import { SortHeads, TableTotal } from "../TableTools.tsx";
import { useTableView, type Column, type TableView } from "../useTableView.ts";
import { FRAME, LISTS } from "./page-words.ts";
import { nothing } from "./sample.tsx";
import { DAYS, FIELDS, PEOPLE } from "./words.ts";

export interface Payment {
  readonly id: string;
  readonly client: string;
  readonly visit: string;
  readonly rupees: number;
  readonly status: "done" | "attention" | "error";
  readonly day: string;
}

export const PAYMENTS: readonly [Payment, ...Payment[]] = [
  { id: "a", client: PEOPLE.rohan, visit: DAYS.service, rupees: 2000, status: "attention", day: "2026-12-22" },
  { id: "b", client: PEOPLE.karan, visit: DAYS.replacement, rupees: 20_000, status: "done", day: "2026-12-21" },
  { id: "c", client: PEOPLE.rohan, visit: DAYS.service, rupees: 2000, status: "error", day: "2026-12-19" },
];

/** The fewest payments that a list has a search for. */
export const MANY_PAYMENTS: readonly Payment[] = Array.from({ length: 11 }, (_, at) => ({
  ...(PAYMENTS[at % PAYMENTS.length] ?? PAYMENTS[0]),
  id: `many-${String(at)}`,
}));

/** Rupees as the samples write them: these amounts need no paise and no lakhs. */
const rupees = (amount: number) => `Rs.\u00a0${String(amount).replace(/(?=\d{3}$)/, ",")}`;

const COLUMNS: readonly Column<Payment>[] = [
  { label: LISTS.client, sort: (row) => row.client },
  { label: LISTS.visit, choice: (row) => row.visit, all: DAYS.any },
  {
    label: LISTS.amount,
    figure: true,
    width: "amount",
    sort: (row) => row.rupees,
    total: (rows) => rupees(rows.reduce((sum, row) => sum + row.rupees, 0)),
  },
  { label: LISTS.status, width: "state" },
];

/** The same, the first head that sorts gone at every width a sample is drawn at. */
export const GIVING_WAY = COLUMNS.map((column) =>
  column.sort === undefined ? column : { ...column, givesWay: "early" as const },
);

/** A table's view over the payments, handed to what draws it. */
export function WithView({
  rows = PAYMENTS,
  page,
  columns = COLUMNS,
  children,
}: {
  rows?: readonly Payment[];
  page?: number;
  columns?: readonly Column<Payment>[];
  children: (view: TableView<Payment>) => ReactNode;
}) {
  const view = useTableView(rows, columns, {
    search: (row) => row.client,
    ...(page === undefined ? {} : { page }),
  });
  return children(view);
}

const cells = (row: Payment) => (
  <>
    <td>{row.visit}</td>
    <td className={FIGURE}>{rupees(row.rupees)}</td>
    <td>
      <Badge tone={row.status}>{FRAME.badges[row.status]}</Badge>
    </td>
  </>
);

/** The whole table: heads that sort, rows that open, figures, badges and a total. */
export const paymentsTable = (view: TableView<Payment>) => (
  <Table>
    <thead>
      <tr>
        <SortHeads view={view} />
      </tr>
    </thead>
    <tbody>
      {view.shown.map((row) => (
        <tr key={row.id}>
          <th scope="row">
            <RowOpener onOpen={nothing} meta={PEOPLE.area}>
              {row.client}
            </RowOpener>
          </th>
          {cells(row)}
        </tr>
      ))}
    </tbody>
    <TableTotal view={view} />
  </Table>
);

export const DELETE_ACTION: ChosenAction<Payment> = {
  icon: ACTION_ICONS.trash,
  tone: "destructive",
  open: LISTS.delete.open,
  sending: LISTS.delete.sending,
  ask: (rows) => LISTS.delete.ask(rows.map(({ client }) => client)),
  done: LISTS.delete.done,
  notDone: LISTS.delete.notDone,
  reaches: () => true,
  send: () => Promise.resolve({ ok: true }),
  refusal: () => LISTS.delete.refused,
};

/** Rows being chosen, handed to what draws them; the first is ticked. */
export function WithChoosing({ children }: { children: (choosing: Choosing<Payment>) => ReactNode }) {
  const choosing = useChoosingRows(
    PAYMENTS,
    (row) => row.id,
    () => true,
    ["a"],
  );
  return children({ ...choosing, actions: [DELETE_ACTION] });
}

export const choosingTable = (choosing: Choosing<Payment>) => (
  <>
    <ChosenActions choosing={choosing} />
    <Table>
      <thead>
        <tr>
          <ChooseHead choosing={choosing} />
          <th scope="col">{LISTS.client}</th>
          <th scope="col">{LISTS.visit}</th>
          <th scope="col" className={FIGURE}>
            {LISTS.amount}
          </th>
          <th scope="col">{LISTS.status}</th>
        </tr>
      </thead>
      <tbody>
        {PAYMENTS.map((row) => (
          <tr key={row.id}>
            <ChooseRow choosing={choosing} row={row} name={row.client} />
            <th scope="row">{row.client}</th>
            {cells(row)}
          </tr>
        ))}
      </tbody>
    </Table>
  </>
);

/** Orders, both unless told: the first folded, the second unfolded to its pieces. */
export function OrdersTable({ only }: { only?: 0 | 1 }) {
  const opened = useOpened([LISTS.orders[1].name]);
  return (
    <Table fixed>
      <thead>
        <tr>
          <th scope="col">{LISTS.order}</th>
          <th scope="col">{FIELDS.strips}</th>
          <th scope="col" className={FIGURE}>
            {LISTS.amount}
          </th>
        </tr>
      </thead>
      {LISTS.orders
        .filter((_, at) => only === undefined || at === only)
        .map((order) => (
          <ExpandRows
            key={order.name}
            {...opened(order.name)}
            name={order.name}
            cells={
              <>
                <td>{order.meta}</td>
                <td className={FIGURE}>{rupees(order.amount)}</td>
              </>
            }
          >
            {order.pieces.map((piece) => (
              <ExpandedRow
                key={piece.name}
                head={piece.name}
                cells={
                  <>
                    <td>{piece.count}</td>
                    <td />
                  </>
                }
              />
            ))}
          </ExpandRows>
        ))}
    </Table>
  );
}

const heads = (
  <thead>
    <tr>
      <th scope="col">{LISTS.client}</th>
      <th scope="col">{LISTS.status}</th>
    </tr>
  </thead>
);

/** A row of a table, with its head and cell. */
export const oneRow = (
  head: ReactNode,
  cell: ReactNode,
  { rule, look }: { readonly rule?: string | undefined; readonly look?: string | undefined } = {},
) => (
  <Table>
    {heads}
    <tbody>
      <tr className={rule}>
        <th scope="row">{head}</th>
        <td className={look}>{cell}</td>
      </tr>
    </tbody>
  </Table>
);

/** A row of a table whose head is the part itself. */
export const headed = (head: ReactNode) => (
  <Table>
    {heads}
    <tbody>
      <tr>
        {head}
        <td>{LISTS.first.end}</td>
      </tr>
    </tbody>
  </Table>
);

/** A head that sorts its column. */
export const sorted = (direction: "ascending" | "descending") => (
  <Table>
    <thead>
      <tr>
        <th scope="col">{LISTS.client}</th>
        <th scope="col" aria-sort={direction} className={classes(FIGURE, columnWidth("amount"))}>
          <SortButton direction={direction} onSort={nothing}>
            {LISTS.amount}
          </SortButton>
        </th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <th scope="row">{PEOPLE.rohan}</th>
        <td className={FIGURE}>{LISTS.first.end}</td>
      </tr>
    </tbody>
  </Table>
);
