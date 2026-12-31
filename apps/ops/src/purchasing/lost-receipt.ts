// A receipt whose answer never came, so it may be in: remembered while the page is open, past the step it was sent from
// (./ReceiveForm.tsx), until a read of its order shows it. Each press has a key of its own, which its receipt's ID is
// made of, so one is never taken for another of the same things.

import { isOfPress, receiptIdOf } from "@rules/lib/receipt-id.ts";
import type { Sent } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import type { Order } from "./types.ts";

export type ReceiptSent = Sent<paths["/api/purchase-orders/{id}/receipts"]["post"]>;

export interface Press {
  readonly key: string;
  /** Its receipt's, once it is in. */
  readonly id: string;
  readonly sent: ReceiptSent;
  /** The receipts its order had as it was first pressed, and in each read since. */
  readonly seen: ReadonlySet<string>;
  /** Whether another of the order's was found in while this one was lost: it may be the same box, recorded again. */
  readonly isPassed?: true;
  /** Whether that other may be this very one: sent under its key, a further box could be answered as the one in. */
  readonly isSpent?: true;
}

/** By its order: each press lost. */
const LOST = new Map<string, readonly Press[]>();
const lostOf = (orderId: string) => LOST.get(orderId) ?? [];

/** Whether a receipt of the order is lost, but for this press. */
export const isReceiptLost = (orderId: string, but?: Press): boolean =>
  lostOf(orderId).some((each) => each.id !== but?.id);

/** What is sent, as a press: the lost one again where it is the same, freight and all, and its key may still go. */
export async function pressOf(order: Order, sent: ReceiptSent): Promise<Press> {
  const lost = lostOf(order.id).find(
    (each) => each.isSpent !== true && JSON.stringify(each.sent) === JSON.stringify(sent),
  );
  if (lost !== undefined) return lost;
  const key = crypto.randomUUID();
  return { key, id: await receiptIdOf(key), sent, seen: idsOf(order) };
}

const idsOf = ({ receipts }: Order): ReadonlySet<string> => new Set(receipts.map(({ id }) => id));

/** Lost again, it is still as it was first pressed. */
export function rememberReceipt(orderId: string, press: Press): void {
  const lost = lostOf(orderId);
  if (!lost.some(({ id }) => id === press.id)) LOST.set(orderId, [...lost, press]);
}

/** What an order shows of the presses lost. */
interface Held {
  /** Those it has a receipt of. */
  readonly found: readonly Press[];
  /**
   * Whether it has another, new to one of them, that names no press, as another version of the API writes one while a
   * release is made: it may be any of theirs.
   */
  readonly isUnnamedIn: boolean;
  /** Whether any is still lost. */
  readonly isAnyLeft: boolean;
  /**
   * Lets go those found, and marks those still lost as passed by them. Called only as what was found is said on screen:
   * until then every look finds it again.
   */
  readonly settle: () => void;
}

/**
 * Holds the order, as read since, against each press lost, and one `answered` as in. Where the order has none named by
 * the press answered, one that names none is that press's own.
 */
export function holdAgainst(order: Order, answered?: Press): Held {
  const ids = idsOf(order);
  const isLeft = ({ id }: Press) => id !== answered?.id && !ids.has(id);
  const inDoubt = lostOf(order.id);
  const found = inDoubt.filter(({ id }) => id !== answered?.id && ids.has(id));
  const unnamed = [...ids].filter((id) => !isOfPress(id) && inDoubt.some(({ seen }) => !seen.has(id)));
  const isUnnamedIn = unnamed.length > (answered !== undefined && !ids.has(answered.id) ? 1 : 0);
  const isPassed = answered !== undefined || found.length > 0 || isUnnamedIn;
  const settle = () => {
    const left = lostOf(order.id).filter(isLeft);
    LOST.set(
      order.id,
      left.map((each) => ({
        ...each,
        seen: new Set([...each.seen, ...ids]),
        ...(isPassed ? { isPassed } : {}),
        ...(isUnnamedIn ? { isSpent: true } : {}),
      })),
    );
  };
  return { found, isUnnamedIn, isAnyLeft: inDoubt.some(isLeft), settle };
}
