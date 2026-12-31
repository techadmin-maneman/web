// What an order can take now, at the foot of its drawer (./OrderDrawer.tsx): its one next step at the right, and
// cancelling, closing short and printing at the left, each its icon. Approving, marking sent, closing short and
// cancelling ask first, naming the order.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Note } from "@maneman/ui/Note";
import { useLoad } from "@maneman/ui/useLoad";
import { DISMISS } from "@maneman/ui/words";
import { inCurrency } from "@maneman/web-kit/money";
import { purchasing as copy } from "../content/purchasing.ts";
import { useAccess, whoami } from "../lib/access.ts";
import { AskWhy } from "../lib/AskWhy.tsx";
import { totalWords } from "./order-words.ts";
import { purchasingApi } from "./purchasing-api.ts";
import styles from "./purchasing.module.css";
import type { Order } from "./types.ts";

/** The order's own next step: the one main act its drawer offers. */
type Main = "approve" | "send" | "receive";
export type Step = Main | "close" | "cancel";

type Answer = Awaited<ReturnType<typeof purchasingApi.sendOrder>>;

/** Hears an act's answer, with what to say of it once done: null, or why its question stays. */
export type Asks = (sent: Promise<Answer>, said: string) => Promise<string | null>;

const MOVED_ON: ReadonlySet<string> = new Set(["order_state", "same_approver", "not_found"]);
/** Whether an act was refused as the order is no longer as it was asked of. */
export const hasMovedOn = (code: string): boolean => MOVED_ON.has(code);

interface Can {
  readonly main: Main | null;
  readonly steps: readonly Step[];
  /** The person signed in gave the first of two approvals, so the second is someone else's. */
  readonly firstWasMine: boolean;
}

/** Whether any of it may still come. */
export const mayArrive = ({ state }: Order): boolean => state === "sent" || state === "part_received";

/** What the person signed in may do with the order as it stands; `reached`, whether they act where it is delivered. */
export function useCan(order: Order, reached: boolean): Can {
  const access = useAccess();
  const [signedIn] = useLoad(whoami);
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as.toLowerCase() : null;
  const approvedByMe = order.approved_by !== null && order.approved_by.toLowerCase() === me;
  const mayApprove = order.state === "drafted" && access.mayCall("POST /api/purchase-orders/{id}/approve");
  const may: Readonly<Record<Step, boolean>> = {
    approve: mayApprove && !approvedByMe,
    send: order.state === "approved" && access.mayCall("POST /api/purchase-orders/{id}/send"),
    receive: mayArrive(order) && reached && access.mayCall("POST /api/purchase-orders/{id}/receipts"),
    close: order.state === "part_received" && access.mayCall("POST /api/purchase-orders/{id}/close"),
    cancel:
      ["drafted", "approved", "sent"].includes(order.state) && access.mayCall("POST /api/purchase-orders/{id}/cancel"),
  };
  return {
    main: (["approve", "send", "receive"] as const).find((each) => may[each]) ?? null,
    steps: (["approve", "send", "receive", "close", "cancel"] as const).filter((each) => may[each]),
    firstWasMine: mayApprove && approvedByMe,
  };
}

const mainWords = (main: Main, order: Order): string => {
  if (main === "receive") return copy.receive.open;
  if (main === "send") return copy.order.send;
  return order.approved_by === null ? copy.order.approve : copy.order.secondApprove;
};

export function OrderFoot(props: {
  readonly order: Order;
  readonly can: Can;
  readonly onStep: (step: Step) => void;
  readonly onPrint: () => void;
}) {
  const { order, can, onStep } = props;
  const { main } = can;
  const opens = (step: Step) => () => {
    onStep(step);
  };
  return (
    <div className={styles.foot}>
      {can.steps.includes("cancel") && (
        <Button variant="secondary" icon={VERBS.cancelOrder} onClick={opens("cancel")}>
          {copy.order.cancel}
        </Button>
      )}
      {can.steps.includes("close") && (
        <Button variant="secondary" icon={VERBS.stop} onClick={opens("close")}>
          {copy.receive.close}
        </Button>
      )}
      <Button variant="secondary" icon={VERBS.print} onClick={props.onPrint}>
        {copy.order.print}
      </Button>
      {main !== null && (
        <div className={styles.main}>
          <Button key={main} variant="primary" onClick={opens(main)}>
            {mainWords(main, order)}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The question a step asks, in the order's drawer. */
export function AskStep(props: {
  readonly step: Exclude<Step, "receive">;
  readonly order: Order;
  readonly supplier: string;
  readonly acts: Asks;
  readonly onNo: () => void;
}) {
  const { step, order, acts, onNo } = props;
  const number = copy.number(order.number);
  const covers = (
    <>
      <Note>{props.supplier}</Note>
      <Note>{totalWords(order.total - order.gst, order.gst, order.currency)}</Note>
    </>
  );
  switch (step) {
    case "approve":
      return (
        <ConfirmSheet
          act="order.approve"
          title={copy.order.askApprove(number)}
          yes={copy.order.approveTotal(inCurrency(order.total, order.currency))}
          onYes={() => acts(purchasingApi.approveOrder(order.id), copy.order.approved)}
          onNo={onNo}
        >
          {covers}
        </ConfirmSheet>
      );
    case "send":
      return (
        <ConfirmSheet
          act="order.send"
          title={copy.order.askSend(number)}
          yes={copy.order.sendNumber(number)}
          onYes={() => acts(purchasingApi.sendOrder(order.id), copy.order.sent)}
          onNo={onNo}
        >
          {covers}
        </ConfirmSheet>
      );
    case "close":
      return (
        <ConfirmSheet
          act="order.close-short"
          title={copy.receive.askClose(number)}
          yes={copy.receive.close}
          onYes={() => acts(purchasingApi.closeOrder(order.id), copy.receive.closed)}
          onNo={onNo}
        />
      );
    case "cancel":
      return (
        <AskWhy
          act="order.cancel"
          step
          title={copy.order.askCancel(number)}
          yes={copy.order.confirmCancel}
          label={copy.order.reason}
          no={DISMISS.keep}
          tone="danger"
          onYes={(why) => acts(purchasingApi.cancelOrder(order.id, why), copy.order.cancelled)}
          onNo={onNo}
        />
      );
  }
}
