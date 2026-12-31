// A receipt sent, and what becomes of it (./ReceiveForm.tsx): in; refused, the form staying or the order moved on; or
// never answered, when the order is read again to look for it (./lost-receipt.ts) before another can be recorded.

import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import { whoami } from "../lib/access.ts";
import { inTime, mayBeIn } from "../lib/may-be-in.ts";
import {
  forgetReceipt,
  foundReceipts,
  isReceiptLost,
  isSamePress,
  rememberReceipt,
  type ReceiptSent,
} from "./lost-receipt.ts";
import { hasMovedOn, mayArrive } from "./OrderActs.tsx";
import { purchasingApi } from "./purchasing-api.ts";
import type { Order, Orders } from "./types.ts";

export const ERRORS = copy.receive.errors;

/** The box a line's failed checks are refused by. */
export const POINTS = "qc_failed_points";

/** A check ops make, as the order list names it. */
export type Check = Orders["receipt_checks"][number];

/** Whether the receipt names a check ops no longer make. */
const namesOneGone = (body: ReceiptSent, checks: readonly Check[]): boolean =>
  body.lines.some((line) => line.qc_failed_points?.some((point) => !checks.some((check) => check.id === point)));

export interface ReceiveProps {
  readonly orders: Orders;
  readonly order: Order;
  /** It is in, with the orders after it; null where they could not be read. */
  readonly onReceived: (orders: Orders | null, said: string) => void;
  /** The order, read again since, can no longer be received, and why: the step is over. */
  readonly onMovedOn: (why: string) => void;
  /** Reads the order again, which the drawer then shows; null where no answer came. What is typed stays. */
  readonly readAgain: () => Promise<{ readonly orders: Orders; readonly order: Order } | null>;
}

/** Whether a receipt never answered is looked for in the order: read now, not read, or read and not there. */
type Look = "reading" | "unread" | "not_in" | null;

/**
 * Looks for a receipt never answered, at once where one was left so before this step opened. `look` reads the order
 * again: the receipt found there, its key goes and the step is over, as if it had been answered. With one pressed here,
 * only that one ends it: another lost before may be in, and this one not.
 */
function useLookFor({ order, onReceived, readAgain }: ReceiveProps) {
  const [signedIn] = useLoad(whoami);
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as : null;
  const [at, setAt] = useState<Look>(() => (isReceiptLost(order.id) ? "reading" : null));
  const pressed = useRef<ReceiptSent | null>(null);
  const look = async (sent = pressed.current) => {
    pressed.current = sent;
    setAt("reading");
    const now = await inTime(readAgain());
    if (now === null || me === null) {
      setAt("unread");
      return;
    }
    const found = foundReceipts(now.order, me);
    for (const each of found) forgetReceipt(order.id, each);
    if (!found.some((each) => sent === null || isSamePress(each, sent))) {
      setAt("not_in");
      return;
    }
    onReceived(now.orders, copy.receive.done);
  };
  const isFirst = useRef(true);
  useEffect(() => {
    if (!isFirst.current || signedIn.state === "loading") return;
    isFirst.current = false;
    if (isReceiptLost(order.id)) void look();
  });
  return { at, look };
}

/**
 * Sends the receipt, and what it was refused for. The form asks for what failed as the page last read the checks, so a
 * receipt refused for it finds them changed since: they are read again, and the form drawn with them. `sendsAs` says
 * whether what is typed can be sent with the checks as they now are.
 */
export function useReceipt(props: ReceiveProps) {
  const { order } = props;
  const [failure, setFailure] = useState<Failure | null>(null);
  /** Why the order no longer takes it as it was opened, though it may still be received. */
  const [moved, setMoved] = useState<string | null>(null);
  const [isUnsure, setIsUnsure] = useState(false);
  const [before] = useState(() => new Set(order.receipts.map(({ id }) => id)));
  const { at, look } = useLookFor(props);
  const [busy, once] = useOneAtATime();
  const send = (body: ReceiptSent, sendsAs: (checks: readonly Check[]) => boolean) =>
    once(async () => {
      setFailure(null);
      setMoved(null);
      const answer = await purchasingApi.receive(order.id, body);
      if (answer.ok) {
        forgetReceipt(order.id, body);
        props.onReceived(answer.body ?? null, copy.receive.done);
        return;
      }
      if (mayBeIn(answer.code)) {
        rememberReceipt(order.id, { sent: body, before });
        setIsUnsure(true);
        setFailure({ code: "unconfirmed" });
        await look(body);
        return;
      }
      setIsUnsure(false);
      const refused = { code: answer.code, fields: answer.fields };
      if (hasMovedOn(answer.code)) {
        const why = errorText(ERRORS, refused);
        const now = await inTime(props.readAgain());
        // Delivered elsewhere since, say: what is typed stays, for a person to choose.
        if (now === null || mayArrive(now.order)) setMoved(why);
        else props.onMovedOn(why);
        return;
      }
      if (boxError(ERRORS, refused, POINTS) === null) {
        setFailure(refused);
        return;
      }
      const latest = await props.readAgain();
      // Not to be told to tick a check the form may not have.
      if (latest === null) {
        setFailure({ code: "unknown" });
        return;
      }
      const checks = latest.orders.receipt_checks;
      setFailure(namesOneGone(body, checks) && sendsAs(checks) ? { code: "checks_changed" } : refused);
    });
  /** What a box was refused for is given: its words go, and any other box's stay. */
  const given = (box: string) => {
    if (failure === null || boxError(ERRORS, failure, box) === null) return;
    const fields = failure.fields?.filter((each) => each !== box) ?? [];
    setFailure(fields.length === 0 ? null : { ...failure, fields });
  };
  return { failure, moved, busy, send, given, at, look, isUnsure };
}
