// A receipt sent, and what becomes of it (./ReceiveForm.tsx): in; refused, the form staying or the order moved on; or
// never answered, when the order is read again to look for it (./lost-receipt.ts) before another can be recorded.

import { useHoldOpen } from "@maneman/ui/hold-open";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import { inTime, mayBeIn } from "../lib/may-be-in.ts";
import { holdAgainst, isReceiptLost, pressOf, rememberReceipt, type Press, type ReceiptSent } from "./lost-receipt.ts";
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
  /**
   * It is in, with the orders after it; null where they could not be read. Over once the drawer shows them. `asSaid` is
   * called as the words are drawn, and never where the drawer has gone.
   */
  readonly onReceived: (orders: Orders | null, said: string, asSaid?: () => void) => Promise<void>;
  /** The step is over, and why: the order can no longer be received, or is to be checked first; `orders` as answered. */
  readonly onMovedOn: (why: string, orders?: Orders | null, asSaid?: () => void) => Promise<void>;
  /** Reads the order again, which the drawer then shows; null where no answer came. What is typed stays. */
  readonly readAgain: () => Promise<{ readonly orders: Orders; readonly order: Order } | null>;
}

/** Whether a receipt never answered is looked for in the order: read now, not read, or read and not there. */
type Look = "reading" | "unread" | "not_in" | null;

type Held = ReturnType<typeof holdAgainst>;
const isAnyIn = ({ found, isUnnamedIn }: Held): boolean => found.length > 0 || isUnnamedIn;

/** Whether what is in is the press's own; with none pressed since, the only one there was, none recorded here after it. */
function isTheOne({ found, isUnnamedIn, isAnyLeft }: Held, press: Press | null): boolean {
  const [first, ...others] = found;
  if (first === undefined || others.length > 0 || isUnnamedIn) return false;
  return press === null ? !isAnyLeft && first.isPassed !== true : first.id === press.id;
}

/**
 * Looks for a receipt never answered wherever its order is read outside the step that sends one, which looks by itself:
 * the order may be full, with no such step left to open. Where the order as opened does not show it, it is read once
 * more. `onIn` is told that it is in, or that an earlier one is to be checked.
 */
export function useFoundReceipt(
  { order, readAgain }: Pick<ReceiveProps, "order" | "readAgain">,
  isReceiving: boolean,
  onIn: (isTheOne: boolean) => void,
): void {
  const isReadAgain = useRef(false);
  useEffect(() => {
    if (isReceiving || !isReceiptLost(order.id)) return;
    const held = holdAgainst(order);
    if (isAnyIn(held)) {
      held.settle();
      onIn(isTheOne(held, null));
    } else if (!isReadAgain.current) {
      isReadAgain.current = true;
      void inTime(readAgain());
    }
  });
}

/**
 * Looks for a receipt never answered, at once where one was left so before this step opened. `look` reads the order
 * again: a receipt found there ends the step, said to be in only where it is the one pressed, or the only one there was,
 * none recorded here since. Any other found is an earlier one, for a person to check before they record what may be the
 * same box. It answers whether none was found, so that a press may go. `heard` says what became of a press answered as in:
 * one in doubt may be in too, or the same one twice, so the order as answered is looked at, or read again without it;
 * false where it could not be read. The drawer is held as it looks, and what is found is forgotten only as it is said.
 */
function useLookFor({ order, onReceived, onMovedOn, readAgain }: ReceiveProps) {
  const [at, setAt] = useState<Look>(() => (isReceiptLost(order.id) ? "reading" : null));
  const pressed = useRef<Press | null>(null);
  const look = async (press = pressed.current): Promise<boolean> => {
    pressed.current = press;
    setAt("reading");
    const now = await inTime(readAgain());
    if (now === null) {
      setAt("unread");
      return false;
    }
    const held = holdAgainst(now.order);
    if (!isAnyIn(held)) {
      held.settle();
      setAt("not_in");
      return true;
    }
    if (isTheOne(held, press)) await onReceived(now.orders, copy.receive.done, held.settle);
    else await onMovedOn(copy.receive.earlierIn, null, held.settle);
    return false;
  };
  const heard = async (press: Press, orders: Orders | null): Promise<boolean> => {
    if (!isReceiptLost(order.id)) {
      await onReceived(orders, copy.receive.done);
      return true;
    }
    const now = orders?.orders.find(({ id }) => id === order.id) ?? (await inTime(readAgain()))?.order;
    const held = now === undefined ? null : holdAgainst(now, press);
    rememberReceipt(order.id, press);
    if (held === null) {
      pressed.current = press;
      setAt("unread");
      return false;
    }
    if (isAnyIn(held)) await onMovedOn(copy.receive.earlierIn, orders, held.settle);
    else await onReceived(orders, copy.receive.done, held.settle);
    return true;
  };
  useHoldOpen(at === "reading");
  const isFirst = useRef(true);
  useEffect(() => {
    if (!isFirst.current) return;
    isFirst.current = false;
    if (isReceiptLost(order.id)) void look();
  });
  return { at, look, heard };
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
  const { at, look, heard } = useLookFor(props);
  const [busy, once] = useOneAtATime();
  const send = (body: ReceiptSent, sendsAs: (checks: readonly Check[]) => boolean) =>
    once(async () => {
      const press = await pressOf(order, body);
      if (isReceiptLost(order.id, press) && !(await look(press))) return;
      setFailure(null);
      setMoved(null);
      const answer = await purchasingApi.receive(order.id, body, press.key);
      if (answer.ok) {
        if (!(await heard(press, answer.body ?? null))) setIsUnsure(true);
        return;
      }
      if (mayBeIn(answer.code)) {
        rememberReceipt(order.id, press);
        setIsUnsure(true);
        setFailure({ code: "unconfirmed" });
        await look(press);
        return;
      }
      setIsUnsure(false);
      const refused = { code: answer.code, fields: answer.fields };
      if (hasMovedOn(answer.code)) {
        const why = errorText(ERRORS, refused);
        const now = await inTime(props.readAgain());
        // Delivered elsewhere since, say: what is typed stays, for a person to choose.
        if (now === null || mayArrive(now.order)) setMoved(why);
        else await props.onMovedOn(why);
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
