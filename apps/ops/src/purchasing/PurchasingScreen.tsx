// Operations · Purchasing (docs/decisions/0166-purchase-orders.md): every open order and the latest settled, each
// opened beneath the list to approve, mark sent, cancel or print; a new order drafted from a supplier's list; what a
// printed order says of us (./Letterhead.tsx); and, on a switch, the claims on suppliers, with the returned pieces to
// settle (./Claims.tsx). The figures over both say what waits on someone (./OrderFigures.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { Panel } from "@maneman/ui/Panel";
import { unread, useLoad, valueOfLoad, type Loaded } from "@maneman/ui/useLoad";
import { useRowPanel } from "@maneman/ui/useRowPanel";
import { useEffect, useState } from "react";
import { useTargetRow } from "@maneman/ui/target";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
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

/** The row kind an order's link names: "#order-<id>". */
const ORDER_ROW = "order-";

/** The row kind a claim's link names, from its supplier's page: "#claim-<id>". */
const CLAIM_ROW = "#claim-";

/** The view shown: the one the address asks for, then as the switch was last turned, until a figure is followed. */
function useView(mayReadClaims: boolean) {
  const asked = useShowAsked();
  const [turned, turn] = useState<{ readonly view: View; readonly nth: number } | null>(null);
  const [toClaim] = useState(() => window.location.hash.startsWith(CLAIM_ROW));
  const askedView: View = asked.show === "claims" || (asked.nth === 0 && toClaim) ? "claims" : "orders";
  const view = turned?.nth === asked.nth ? turned.view : askedView;
  const show = (next: View) => {
    turn({ view: next, nth: asked.nth });
  };
  return { asked, view: mayReadClaims ? view : ("orders" as const), show };
}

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

export function PurchasingScreen() {
  const [loaded, retry, setOrders] = useLoad(loadOrders);
  const { open, setOpen, panelId, opener } = useRowPanel();
  const [said, say] = useSaid();
  const access = useAccess();
  const current = loaded.state === "loaded" ? loaded.value : null;
  const mayReadClaims = access.mayCall("GET /api/supplier-claims");
  const [claims] = useLoad<SupplierClaims>(mayReadClaims ? loadClaims : unread);
  const nothingYet = current !== null && current.orders.length === 0 && listedIn(claims) === 0;
  const { asked, view, show } = useView(mayReadClaims);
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
          {!nothingYet && <OrderFigures orders={current.orders} claims={mayReadClaims ? claims : null} />}
          {mayReadClaims && !nothingYet && (
            <Views orders={current.orders.length} claims={listedIn(claims)} view={view} onView={show} />
          )}
          {view === "orders" && (
            <Panel titleId="orders" title={copy.orders}>
              <OrdersTable key={asked.nth} orders={current} opener={opener} show={asked.show} />
            </Panel>
          )}
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
          {view === "orders" && opened !== null && (
            <OrderPanel
              key={opened.id}
              id={panelId}
              orders={current}
              order={opened}
              onChanged={changed}
              onRead={setOrders}
            />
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
                      show("orders");
                      close();
                    }}
                  />
                )}
              </DrawerButton>
            </PageActions>
          )}
          {view === "claims" && <Claims orders={current} />}
        </div>
      )}
    </>
  );
}
