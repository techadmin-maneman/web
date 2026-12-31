// What waits on someone in Purchasing, over its lists: the orders to approve, to send and late, and the claims still
// open. Each figure opens those it counts (./order-show.ts).

import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { NoValue } from "@maneman/ui/NoValue";
import { states } from "@maneman/ui/words";
import type { Loaded } from "@maneman/ui/useLoad";
import { purchasing as copy } from "../content/purchasing.ts";
import { useAccess } from "../lib/access.ts";
import { isAwaited, isLate, isOpenClaim } from "./open-orders.ts";
import { showPath, type Show } from "./order-show.ts";
import type { Order, SupplierClaims } from "./types.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

/** Each figure in its badge's colour. */
const TONES = {
  to_approve: STATE_TONES.order.waits,
  to_send: STATE_TONES.order.waits,
  late: STATE_TONES.order.late,
  claims: STATE_TONES.claim.open,
} as const satisfies Record<Show, unknown>;

function Figure({ show, count, note = "" }: { readonly show: Show; readonly count: number; readonly note?: string }) {
  return (
    <StatTile
      label={copy.figures[show]}
      value={count}
      tone={count === 0 ? "plain" : TONES[show]}
      note={note}
      to={showPath(show)}
    />
  );
}

function ClaimsFigure({ claims }: { readonly claims: Loaded<SupplierClaims> }) {
  const label = copy.figures.claims;
  if (claims.state === "loading") return <StatTile label={label} value={null} note="" to={showPath("claims")} />;
  if (claims.state === "failed") {
    return <StatTile label={label} value={<NoValue />} note={states.failed} to={showPath("claims")} />;
  }
  const { claims: all, returns } = claims.value;
  return (
    <Figure
      show="claims"
      count={all.filter(isOpenClaim).length}
      note={returns.length === 0 ? "" : copy.figures.toSettle(returns.length)}
    />
  );
}

export function OrderFigures(props: {
  readonly orders: readonly Order[];
  /** Null for someone who may not read the claims, who gets no figure of them. */
  readonly claims: Loaded<SupplierClaims> | null;
}) {
  const { orders, claims } = props;
  const access = useAccess();
  const count = (keep: (order: Order) => boolean) => orders.filter(keep).length;
  return (
    <StatTiles>
      {access.mayCall("POST /api/purchase-orders/{id}/approve") && (
        <Figure show="to_approve" count={count((each) => each.state === "drafted")} />
      )}
      {access.mayCall("POST /api/purchase-orders/{id}/send") && (
        <Figure show="to_send" count={count((each) => each.state === "approved")} />
      )}
      <Figure show="late" count={count(isLate)} note={copy.figures.onTheirWay(count(isAwaited))} />
      {claims !== null && <ClaimsFigure claims={claims} />}
    </StatTiles>
  );
}
