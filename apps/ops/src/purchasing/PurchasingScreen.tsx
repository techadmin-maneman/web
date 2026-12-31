// Operations · Purchasing (docs/decisions/0166-purchase-orders.md): every open order and the latest settled, each
// opened in its drawer to approve, mark sent, cancel or print; a new order drafted from a supplier's list; what a
// printed order says of us (./Letterhead.tsx); and, on a switch, the claims on suppliers, with the returned pieces to
// settle (./Claims.tsx). The figures over both say what waits on someone (./OrderFigures.tsx).

import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { unread, useLoad, valueOfLoad, type Loaded } from "@maneman/ui/useLoad";
import { keepAddress } from "@maneman/ui/page-address";
import { useEffect, useState } from "react";
import { rowId, useTargetRow } from "@maneman/ui/target";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Claims } from "./Claims.tsx";
import { DraftOrder } from "./DraftOrder.tsx";
import { Letterhead } from "./Letterhead.tsx";
import { OrderDrawer } from "./OrderDrawer.tsx";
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

/** The row kind an order's link names: "#order-<id>". */
const ORDER_ROW = rowId("order", "");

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
    // Followed once: the page read again never opens it over what was closed.
    keepAddress(window.location.pathname + window.location.search);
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
  const [open, setOpen] = useState<string | null>(null);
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
  const changed = (next: Orders, words: string | null) => {
    setOrders(next);
    say(words);
  };
  // Back to the order's row as its drawer closes; to the list's title for one no row shows.
  const close = () => {
    const row = rowId("order", open ?? "");
    setOpen(null);
    goOnFrom(() => document.getElementById(row) ?? document.getElementById("orders"));
  };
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
              <OrdersTable key={nth} orders={current} onOpen={setOpen} show={show} />
            </Panel>
          )}
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          {open !== null && (
            <OrderDrawer key={open} id={open} orders={current} onOrders={setOrders} onSaid={say} onClose={close} />
          )}
          {access.mayCall("POST /api/purchase-orders") && (
            <PageActions>
              <DrawerButton variant="primary" label={copy.draft.title}>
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
