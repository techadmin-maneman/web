// Operations · Purchasing (docs/decisions/0166-purchase-orders.md): every open order and the latest settled, each
// opened beneath the list to approve, mark sent, cancel or print; a new order drafted from a supplier's list; what a
// printed order says of us (./Letterhead.tsx); and, on a switch, the claims on suppliers, with the returned pieces to
// settle (./Claims.tsx). The figures over both say what waits on someone (./OrderFigures.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { unread, useLoad, valueOfLoad, type Loaded } from "@maneman/ui/useLoad";
import { useRowPanel } from "@maneman/ui/useRowPanel";
import { useCallback, useEffect, useState } from "react";
import { useTargetRow } from "@maneman/ui/target";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed, PanelMissing } from "@maneman/ui/States";
import { Claims } from "./Claims.tsx";
import { DraftOrder } from "./DraftOrder.tsx";
import { Letterhead } from "./Letterhead.tsx";
import { OrderPanel } from "./OrderPanel.tsx";
import type { Orders, SupplierClaims } from "./types.ts";
import { OrderFigures } from "./OrderFigures.tsx";
import { OrdersTable } from "./OrdersTable.tsx";
import { useShowAsked } from "./order-show.ts";
import { Segmented } from "@maneman/ui/Segmented";
import { Toolbar } from "@maneman/ui/Toolbar";
import { purchasingApi } from "./purchasing-api.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { DrawerButton } from "@maneman/ui/DrawerButton";

const loadOrders = () => purchasingApi.orders();
const loadClaims = () => purchasingApi.claims();

type View = "orders" | "claims";

/** How many claims and returned pieces the claims' view lists. */
function listedIn(claims: Loaded<SupplierClaims>): number {
  const read = valueOfLoad(claims);
  return read === null ? 0 : read.claims.length + read.returns.length;
}

/**
 * An order a link names that the list leaves out: read by itself, and again after each step. Its panel comes into view
 * at once, to say that it is loading, that it did not load, or that there is none to open.
 */
function OlderOrder(props: { id: string; panelId: string; onChanged: (orders: Orders, words: string) => void }) {
  const { id } = props;
  const [loaded, retry, , reread] = useLoad(useCallback(() => purchasingApi.orders({ id }), [id]));
  const order = loaded.state === "loaded" ? loaded.value.orders[0] : undefined;
  if (loaded.state !== "loaded" || order === undefined) {
    return (
      <Panel id={props.panelId} opened titleId="older-order" title={copy.sheet.title}>
        {loaded.state === "loading" && <PanelLoading />}
        {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        {loaded.state === "loaded" && <PanelMissing line={copy.sheet.missing} />}
      </Panel>
    );
  }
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

/** The switch between the orders and the claims, each with how many. */
function Views(props: {
  readonly orders: number;
  readonly claims: number;
  readonly view: View;
  readonly onView: (view: View) => void;
}) {
  return (
    <Toolbar label={copy.show}>
      <Segmented<View>
        label={copy.show}
        options={[
          ["orders", copy.orders, props.orders],
          ["claims", copy.claims.title, props.claims],
        ]}
        value={props.view}
        onChange={props.onView}
      />
    </Toolbar>
  );
}

/** Opens the order a link names (a paid custom order's task, say: rowPath("/purchasing", "order", id)) once loaded. */
function useOrderAsked(loaded: boolean, open: (id: string) => void): void {
  const target = useTargetRow(loaded);
  useEffect(() => {
    if (!loaded || !target?.startsWith(ORDER_ROW)) return;
    open(target.slice(ORDER_ROW.length));
  }, [loaded, target, open]);
}

/** Whether both reads have answered yet, kept from then on: drawn only then, no count moves the switch. */
function useOnce(answered: boolean): boolean {
  const [once, setOnce] = useState(false);
  if (answered && !once) setOnce(true);
  return once;
}

export function PurchasingScreen() {
  const [loaded, retry, setOrders] = useLoad(loadOrders);
  const { open, setOpen, panelId, opener } = useRowPanel();
  const [said, say] = useSaid();
  const access = useAccess();
  const current = loaded.state === "loaded" ? loaded.value : null;
  const mayReadClaims = access.mayCall("GET /api/supplier-claims");
  const [claims, retryClaims, setClaims] = useLoad<SupplierClaims>(mayReadClaims ? loadClaims : unread);
  const drawn = useOnce(current !== null && (!mayReadClaims || claims.state !== "loading"));
  const { show, nth, turnTo } = useShowAsked();
  const view: View = show === "claims" && mayReadClaims ? "claims" : "orders";
  const turn = (next: View) => {
    if (next !== view) turnTo(next === "claims" ? "claims" : null);
  };
  const changed = (next: Orders, words: string) => {
    setOrders(next);
    say(words);
  };
  const opened = current?.orders.find((each) => each.id === open) ?? null;
  useOrderAsked(drawn && current !== null, setOpen);
  return (
    <>
      {(loaded.state === "loading" || (current !== null && !drawn)) && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {current !== null && drawn && (
        <div className={form.screen}>
          {access.mayCall("POST /api/purchase-orders/letterhead") && <Letterhead orders={current} onSaved={changed} />}
          <OrderFigures orders={current.orders} claims={mayReadClaims ? claims : null} />
          {mayReadClaims && (
            <Views orders={current.orders.length} claims={listedIn(claims)} view={view} onView={turn} />
          )}
          {view === "orders" && (
            <Panel titleId="orders" title={copy.orders}>
              <OrdersTable key={nth} orders={current} opener={opener} show={show} />
            </Panel>
          )}
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          {view === "orders" && opened !== null && (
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
          {view === "orders" && opened === null && open !== null && (
            <OlderOrder key={open} id={open} panelId={panelId} onChanged={changed} />
          )}
          {access.mayCall("POST /api/purchase-orders") && (
            <PageActions>
              <DrawerButton icon={ACTION_ICONS.shoppingCart} variant="primary" label={copy.draft.title}>
                {(close) => (
                  <DraftOrder
                    orders={current}
                    onDrafted={(next, words) => {
                      changed(next, words);
                      setOpen(next.orders[0]?.id ?? null);
                      turn("orders");
                      close();
                    }}
                  />
                )}
              </DrawerButton>
            </PageActions>
          )}
          {view === "claims" && <Claims orders={current} loaded={claims} onRetry={retryClaims} onChanged={setClaims} />}
        </div>
      )}
    </>
  );
}
