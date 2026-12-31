// Purchase orders as a list: where each is delivered, how much of it has come, and which are late. On Purchasing each
// opens in its drawer; on a supplier's own page, which lists theirs alone, each opens on Purchasing.

import { Badge } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { NoValue } from "@maneman/ui/NoValue";
import { ProgressLine } from "@maneman/ui/Progress";
import { CellDetail, FIGURE, givesWay, RowHead, RowOpener, Table, TableScroll } from "@maneman/ui/Table";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { rowId, rowPath } from "@maneman/ui/target";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { firstShown } from "@maneman/ui/words";
import { indiaDate } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { inCurrency, inCurrencyWhole } from "@maneman/web-kit/money";
import { plainDate } from "@maneman/web-kit/plain-date";
import { purchasing as copy } from "../content/purchasing.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useIsPhone } from "../lib/media.ts";
import { isAwaited, isLate, isOpen } from "./open-orders.ts";
import type { Show } from "./order-show.ts";
import styles from "./orders-table.module.css";
import { inEachCurrency, leavesSomeOut, standingOnes } from "./totals.ts";
import type { Order, Orders } from "./types.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

const isOn = (order: Order): boolean => order.state !== "cancelled";

/** Whether an order has gone to its supplier, so that some of it may have come. */
const wasSent = (order: Order): boolean => isAwaited(order) || order.state === "received" || order.state === "closed";

const itemsIn = ({ lines }: Order): string =>
  copy.itemsIn(lines.filter((line) => line.received >= line.quantity).length, lines.length);

/** How much of an order has come, from 0 to 1, each of its items weighing the same. */
const shareIn = ({ lines }: Order): number =>
  lines.reduce((sum, line) => sum + Math.min(1, line.received / line.quantity), 0) / Math.max(1, lines.length);

const customOf = ({ custom_order: custom }: Order): string | null =>
  custom === null ? null : copy.customFor(custom.number, custom.person_name);

const draftedOn = (order: Order): string => copy.draftedOn(plainDate(indiaDate(order.drafted_at)));

/** An order as its row draws it: `supplier` is null on that supplier's own page. */
interface Named {
  readonly order: Order;
  readonly supplier: string | null;
  readonly place: string;
}

function namedIn(orders: Orders, ofOneSupplier: boolean): readonly Named[] {
  const suppliers = new Map(orders.suppliers.map(({ id, name }) => [id, name]));
  const places = new Map(orders.delivery_places.map(({ id, name }) => [id, name]));
  return orders.orders.map((order) => ({
    order,
    supplier: ofOneSupplier ? null : (suppliers.get(order.supplier_id) ?? order.supplier_id),
    place: places.get(order.delivery_place_id) ?? "",
  }));
}

/** As the table narrows, the place stands beneath the order's number and how much has come beneath its status, then the
 * supplier beneath the number, then the day it is expected. With no supplier to list, what has come keeps its column
 * for longer. */
const PLACE = "early";
const SUPPLIER = "first";
const EXPECTED = "third";
const receivedGives = (ofOneSupplier: boolean) => (ofOneSupplier ? "second" : "early");

const columnsFor = (ofOneSupplier: boolean): readonly Column<Named>[] => {
  const names = copy.columns;
  return [
    { label: names.order, sort: ({ order }) => order.number },
    ...(ofOneSupplier
      ? []
      : [
          {
            label: names.supplier,
            sort: ({ supplier }: Named) => supplier ?? "",
            choice: ({ supplier }: Named) => supplier ?? "",
            width: "amount",
            givesWay: SUPPLIER,
          } satisfies Column<Named>,
        ]),
    {
      label: names.place,
      sort: ({ place }) => place,
      choice: ({ place }) => place,
      width: "amount",
      givesWay: PLACE,
    },
    {
      label: names.state,
      sort: ({ order }) => copy.states[order.state],
      choice: ({ order }) => copy.states[order.state],
      width: "state",
    },
    {
      label: names.received,
      sort: ({ order }) => (wasSent(order) ? shareIn(order) : -1),
      width: "amount",
      givesWay: receivedGives(ofOneSupplier),
    },
    {
      label: names.expected,
      sort: ({ order }) => order.expected_on ?? "",
      choice: ({ order }) => (isLate(order) ? copy.late : copy.notLate),
      width: "amount",
      givesWay: EXPECTED,
    },
    {
      label: names.total,
      sort: ({ order }) => order.total,
      total: (rows) =>
        inEachCurrency(
          standingOnes(rows, ({ order }) => isOn(order)).map(({ order }) => ({
            amount: order.total,
            currency: order.currency,
          })),
        ),
      figure: true,
      width: "amount",
    },
    {
      label: names.drafted,
      sort: ({ order }) => order.drafted_at,
      day: ({ order }) => indiaDate(order.drafted_at),
      beneath: true,
    },
  ];
};

/** The column a figure narrows the list by, and what to. */
const NARROWED: Readonly<Record<Exclude<Show, "claims">, readonly [column: string, value: string]>> = {
  to_approve: [copy.columns.state, copy.states.drafted],
  to_send: [copy.columns.state, copy.states.approved],
  late: [copy.columns.expected, copy.late],
};

function narrowedBy(columns: readonly Column<Named>[], show: Show | null): Readonly<Record<number, string>> {
  if (show === null || show === "claims") return {};
  const [name, value] = NARROWED[show];
  return { [columns.findIndex(({ label }) => label === name)]: value };
}

function Expected({ order }: { readonly order: Order }) {
  if (order.expected_on === null) return <NoValue />;
  if (!isLate(order)) return plainDate(order.expected_on);
  return (
    <span className={styles.late}>
      <Badge tone={STATE_TONES.order.late}>{copy.late}</Badge>
      {plainDate(order.expected_on)}
    </span>
  );
}

function Received({ order }: { readonly order: Order }) {
  if (!wasSent(order)) return <NoValue />;
  return (
    <span className={styles.received}>
      {itemsIn(order)}
      <ProgressLine value={shareIn(order)} />
    </span>
  );
}

const StateBadge = ({ order }: { readonly order: Order }) => (
  <Badge tone={STATE_TONES.order[order.state]}>{copy.states[order.state]}</Badge>
);

/** The day an order is expected, in words, and whether that day has passed. */
const expectedOf = (order: Order): string =>
  dotted(
    isLate(order) ? copy.late : null,
    order.expected_on === null ? null : copy.order.expected(plainDate(order.expected_on)),
  );

const orderPath = (order: Order): string => rowPath("/purchasing", "order", order.id);

type Open = (id: string) => void;

function OrderRow({ row, onOpen }: { readonly row: Named; readonly onOpen: Open | null }) {
  const { order, supplier, place } = row;
  const number = copy.number(order.number);
  const received = receivedGives(supplier === null);
  return (
    <tr>
      <RowHead meta={customOf(order) ?? undefined}>
        {onOpen === null ? (
          <OpsLink className={textLinkLook({ compact: true })} to={orderPath(order)}>
            {number}
          </OpsLink>
        ) : (
          // A link to the order comes to this button, so the keyboard is back on it as the drawer closes.
          <RowOpener
            id={rowId("order", order.id)}
            aria-label={copy.open(number)}
            onOpen={() => {
              onOpen(order.id);
            }}
          >
            {number}
          </RowOpener>
        )}
        <CellDetail>{draftedOn(order)}</CellDetail>
        {supplier !== null && <CellDetail once={SUPPLIER}>{supplier}</CellDetail>}
        <CellDetail once={PLACE}>{place}</CellDetail>
        {order.expected_on !== null && <CellDetail once={EXPECTED}>{expectedOf(order)}</CellDetail>}
      </RowHead>
      {supplier !== null && <td className={classes(givesWay(SUPPLIER), styles.oneLine)}>{supplier}</td>}
      <td className={classes(givesWay(PLACE), styles.oneLine)}>{place}</td>
      <td>
        <StateBadge order={order} />
        {wasSent(order) && <CellDetail once={received}>{itemsIn(order)}</CellDetail>}
      </td>
      <td className={givesWay(received)}>
        <Received order={order} />
      </td>
      <td className={givesWay(EXPECTED)}>
        <Expected order={order} />
      </td>
      <td className={FIGURE}>{inCurrency(order.total, order.currency)}</td>
    </tr>
  );
}

/** As a phone's line has it, its date free to go to the next: kept with it, the two leave the dot after them no room. */
const expectedLoose = (order: Order): string =>
  expectedOf(order).replace(`${copy.columns.expected}\u00a0`, `${copy.columns.expected} `);

/** A phone's line for an order: who it is from, where it goes, what is awaited of it, and what it costs. */
const metaOf = ({ order, supplier, place }: Named): string =>
  dotted(
    supplier,
    place.replaceAll(" ", "\u00a0"),
    customOf(order),
    order.state === "part_received" ? copy.receivedOf(itemsIn(order)) : null,
    isOpen(order) ? expectedLoose(order) : null,
    inCurrencyWhole(order.total, order.currency),
  );

/**
 * The orders, newest first; `onOpen` opens one. Null lists one supplier's orders on its own page, labelled by
 * `labelledBy`: no Supplier, and each order opening on Purchasing. `show` is the figure that opened it, if one did.
 */
export function OrdersTable(props: {
  readonly orders: Orders;
  readonly onOpen: Open | null;
  readonly labelledBy?: string;
  readonly show?: Show | null;
}) {
  const { orders, onOpen, labelledBy = "orders", show = null } = props;
  const phone = useIsPhone();
  const ofOneSupplier = onOpen === null;
  const columns = columnsFor(ofOneSupplier);
  const view = useTableView(namedIn(orders, ofOneSupplier), columns, {
    search: (row) => dotted(copy.number(row.order.number), row.supplier, row.place, customOf(row.order)),
    chosen: narrowedBy(columns, show),
  });
  if (orders.orders.length === 0) return <EmptyState look="panel" line={copy.none} />;
  const totalLabel = leavesSomeOut(view.matched, ({ order }) => isOn(order)) ? copy.totalOn : undefined;
  const top = (
    <>
      {orders.more && <Note>{firstShown(orders.orders.length)}</Note>}
      <Narrowing view={view} label={copy.find} />
    </>
  );
  if (phone) {
    return (
      <>
        {top}
        <ViewRows
          rows={view.shown}
          label={copy.orders}
          row={(row) => {
            const number = copy.number(row.order.number);
            return {
              key: row.order.id,
              title: number,
              meta: metaOf(row),
              end: <StateBadge order={row.order} />,
              rule: isLate(row.order) ? "error" : undefined,
              ...(onOpen === null
                ? { to: orderPath(row.order) }
                : {
                    id: rowId("order", row.order.id),
                    label: copy.open(number),
                    onClick: () => {
                      onOpen(row.order.id);
                    },
                  }),
            };
          }}
        />
        {/* Of the whole list only: a total of one cut short would leave the rest out. */}
        {!orders.more && <ListTotal view={view} label={totalLabel} />}
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      {top}
      <TableScroll labelledBy={labelledBy}>
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((row) => (
              <OrderRow key={row.order.id} row={row} onOpen={onOpen} />
            ))}
          </tbody>
          {!orders.more && <TableTotal view={view} label={totalLabel} />}
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}
