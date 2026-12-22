// Operations · Purchasing (docs/decisions/0166-purchase-orders.md): every open order and the latest settled, each
// opened beneath the list to approve, mark sent, cancel or print; a new order drafted from a supplier's list; what a
// printed order says of us (./Letterhead.tsx); the claims on suppliers, with the returned pieces to settle
// (./Claims.tsx); and each supplier's scorecard.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { plainDate } from "@maneman/web-kit/plain-date";
import { indiaDate } from "@maneman/web-kit/dates";
import { Panel } from "@maneman/ui/Panel";
import { EmptyState } from "@maneman/ui/EmptyState";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { useLoad } from "@maneman/ui/useLoad";
import { useRowPanel, type RowOpener } from "@maneman/ui/useRowPanel";
import { inCurrency } from "@maneman/web-kit/money";
import { useCallback, useEffect } from "react";
import { rowPath, useTargetRow } from "@maneman/ui/target";
import { firstShown } from "@maneman/ui/words";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Claims } from "./Claims.tsx";
import { DraftOrder } from "./DraftOrder.tsx";
import { Letterhead } from "./Letterhead.tsx";
import { OrderPanel } from "./OrderPanel.tsx";
import { SupplierScores } from "./SupplierScores.tsx";
import type { Orders } from "./types.ts";
import { RowHead } from "@maneman/ui/RowHead";
import { purchasingApi } from "./purchasing-api.ts";
import { inEachCurrency, leavesSomeOut, standingOnes } from "./totals.ts";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { DrawerButton } from "@maneman/ui/DrawerButton";

const loadOrders = () => purchasingApi.orders();

/** Drafted or approved is ours to move on; sent or part received is on its way; received and closed are done. */
const STATE_TONES: Readonly<Record<Orders["orders"][number]["state"], BadgeTone>> = {
  drafted: "attention",
  approved: "attention",
  sent: "neutral",
  part_received: "warning",
  received: "done",
  closed: "done",
  cancelled: "neutral",
};

type Order = Orders["orders"][number];

const isOn = (order: Order): boolean => order.state !== "cancelled";

const expectedOf = (order: Order) => (order.expected_on === null ? <NoValue /> : plainDate(order.expected_on));

/** As the table narrows, the day an order is expected stands beneath the day it was drafted, then its supplier beneath
 * its number. */
const EXPECTED = "early";
const SUPPLIER = "first";

/** The orders' columns; no Supplier where `supplierOf` is null, as one supplier's own page lists its orders. */
function columnsFor(supplierOf: ((id: string) => string) | null): readonly Column<Order>[] {
  const [order, supplier, drafted, state, total, expected] = copy.columns;
  return [
    { label: order, sort: (row) => row.number },
    ...(supplierOf === null
      ? []
      : [
          {
            label: supplier,
            sort: (row: Order) => supplierOf(row.supplier_id),
            choice: (row: Order) => supplierOf(row.supplier_id),
            width: "amount",
            givesWay: SUPPLIER,
          } satisfies Column<Order>,
        ]),
    { label: drafted, sort: (row) => row.drafted_at, day: (row) => indiaDate(row.drafted_at), width: "short" },
    {
      label: state,
      sort: (row) => copy.states[row.state],
      choice: (row) => copy.states[row.state],
      width: "state",
    },
    {
      label: total,
      sort: (row) => row.total,
      total: (rows) =>
        inEachCurrency(standingOnes(rows, isOn).map((row) => ({ amount: row.total, currency: row.currency }))),
      figure: true,
      width: "amount",
    },
    { label: expected, sort: (row) => row.expected_on ?? "", width: "short", givesWay: EXPECTED },
  ];
}

/** An order's row; on a supplier's own page (no `opener`) its number opens it here, on Purchasing. */
function OrderRow({ row, supplier, opener }: { row: Order; supplier: string | null; opener: RowOpener | null }) {
  return (
    <tr>
      <RowHead
        meta={
          row.custom_order === null ? undefined : copy.customFor(row.custom_order.number, row.custom_order.person_name)
        }
      >
        {opener === null ? (
          <OpsLink className={textLinkLook({ compact: true })} to={rowPath("/purchasing", "order", row.id)}>
            {copy.number(row.number)}
          </OpsLink>
        ) : (
          <TextButton compact aria-label={copy.open(copy.number(row.number))} {...opener(row.id)}>
            {copy.number(row.number)}
          </TextButton>
        )}
        {supplier !== null && <CellDetail once={SUPPLIER}>{supplier}</CellDetail>}
      </RowHead>
      {supplier !== null && <td className={givesWay(SUPPLIER)}>{supplier}</td>}
      <td>
        {plainDate(indiaDate(row.drafted_at))}
        <CellDetail once={EXPECTED} name={copy.columns[5]}>
          {expectedOf(row)}
        </CellDetail>
      </td>
      <td>
        <Badge tone={STATE_TONES[row.state]}>{copy.states[row.state]}</Badge>
      </td>
      <td className={FIGURE}>{inCurrency(row.total, row.currency)}</td>
      <td className={givesWay(EXPECTED)}>{expectedOf(row)}</td>
    </tr>
  );
}

/**
 * The orders, newest first; `opener` opens one beneath. Null lists one supplier's orders on its own page, labelled by
 * `labelledBy`: no Supplier column, and each number opening its order on Purchasing.
 */
export function OrdersTable({
  orders,
  opener,
  labelledBy = "orders",
}: {
  orders: Orders;
  opener: RowOpener | null;
  labelledBy?: string;
}) {
  const nameOf = (id: string) => orders.suppliers.find((each) => each.id === id)?.name ?? id;
  const supplierOf = opener === null ? null : nameOf;
  const view = useTableView(orders.orders, columnsFor(supplierOf), {
    search: (row) =>
      `${copy.number(row.number)} ${supplierOf === null ? "" : supplierOf(row.supplier_id)} ${
        row.custom_order === null ? "" : copy.customFor(row.custom_order.number, row.custom_order.person_name)
      }`,
  });
  if (orders.orders.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      {orders.more && <Note>{firstShown(orders.orders.length)}</Note>}
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy={labelledBy}>
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((row) => (
              <OrderRow
                key={row.id}
                row={row}
                supplier={supplierOf === null ? null : supplierOf(row.supplier_id)}
                opener={opener}
              />
            ))}
          </tbody>
          {/* Of the whole list only: a total of one cut short would leave the rest out. */}
          {!orders.more && (
            <TableTotal view={view} label={leavesSomeOut(view.matched, isOn) ? copy.totalOn : undefined} />
          )}
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** An order a link names that the list, cut short, leaves out: read by itself, and again after each step. */
function OlderOrder(props: { id: string; panelId: string; onChanged: (orders: Orders, words: string) => void }) {
  const { id } = props;
  const [loaded, retry, , reread] = useLoad(useCallback(() => purchasingApi.orders({ id }), [id]));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const [order] = loaded.value.orders;
  if (order === undefined) return null;
  return (
    <OrderPanel
      id={props.panelId}
      orders={loaded.value}
      order={order}
      onChanged={async (next, words) => {
        await reread();
        props.onChanged(next, words);
      }}
      onRead={reread}
    />
  );
}

/** The row kind an order's link names: "#order-<id>". */
const ORDER_ROW = "order-";

export function PurchasingScreen() {
  const [loaded, retry, setOrders] = useLoad(loadOrders);
  const { open, setOpen, panelId, opener } = useRowPanel();
  const [said, say] = useSaid();
  const access = useAccess();
  const current = loaded.state === "loaded" ? loaded.value : null;
  const drafted = current?.orders.filter((each) => each.state === "drafted").length ?? 0;
  useHeaderSub(drafted === 0 ? undefined : copy.toApprove(drafted));
  const changed = (next: Orders, words: string) => {
    setOrders(next);
    say(words);
  };
  const opened = current?.orders.find((each) => each.id === open) ?? null;
  // A link to one order (a paid custom order's task, say: rowPath("/purchasing", "order", id)) opens it once loaded.
  const loadedOrders = current !== null;
  const target = useTargetRow(loadedOrders);
  useEffect(() => {
    if (!loadedOrders || !target?.startsWith(ORDER_ROW)) return;
    setOpen(target.slice(ORDER_ROW.length));
  }, [loadedOrders, target, setOpen]);
  return (
    <>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {current !== null && (
        <div className={form.screen}>
          {access.mayCall("POST /api/purchase-orders/letterhead") && <Letterhead orders={current} onSaved={changed} />}
          <Panel titleId="orders" title={copy.orders}>
            <OrdersTable orders={current} opener={opener} />
            {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          </Panel>
          {opened !== null && (
            <OrderPanel
              key={opened.id}
              id={panelId}
              orders={current}
              order={opened}
              onChanged={(next, words) => {
                changed(next, words);
                return Promise.resolve();
              }}
              onRead={(next) => {
                setOrders(next);
                return Promise.resolve();
              }}
            />
          )}
          {opened === null && open !== null && current.more && (
            <OlderOrder key={open} id={open} panelId={panelId} onChanged={changed} />
          )}
          {access.mayCall("POST /api/purchase-orders") && (
            <PageActions>
              <DrawerButton icon={ACTION_ICONS.shoppingCart} primary label={copy.draft.title}>
                {(close) => (
                  <DraftOrder
                    orders={current}
                    onDrafted={(next, words) => {
                      changed(next, words);
                      setOpen(next.orders[0]?.id ?? null);
                      close();
                    }}
                  />
                )}
              </DrawerButton>
            </PageActions>
          )}
          {access.mayCall("GET /api/supplier-claims") && <Claims orders={current} />}
          {access.mayCall("GET /api/supplier-scorecard") && <SupplierScores />}
        </div>
      )}
    </>
  );
}
