// A receipt whose answer never came, so it may be in: remembered while the page is open, past the step it was sent from
// (./ReceiveForm.tsx), until a read of its order shows it. Each press has a key of its own, which its receipt's ID is
// made of, so one is never taken for another of the same things.

import { receiptIdOf } from "@rules/lib/receipt-id.ts";
import type { Sent } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import type { Order } from "./types.ts";

export type ReceiptSent = Sent<paths["/api/purchase-orders/{id}/receipts"]["post"]>;

export interface Press {
  readonly key: string;
  /** Its receipt's, once it is in. */
  readonly id: string;
  readonly sent: ReceiptSent;
  /** Whether another of the order's was found in while this one was lost: it may be the same box, recorded again. */
  readonly isPassed?: true;
}

/** By its order: each press lost. */
const LOST = new Map<string, readonly Press[]>();
const lostOf = (orderId: string) => LOST.get(orderId) ?? [];

/** Whether a receipt of the order is lost, but for this press. */
export const isReceiptLost = (orderId: string, but?: Press): boolean =>
  lostOf(orderId).some((each) => each.id !== but?.id);

/** What is sent, as a press: the lost one again where it is the same, freight and all. */
export async function pressOf(orderId: string, sent: ReceiptSent): Promise<Press> {
  const lost = lostOf(orderId).find((each) => JSON.stringify(each.sent) === JSON.stringify(sent));
  if (lost !== undefined) return lost;
  const key = crypto.randomUUID();
  return { key, id: await receiptIdOf(key), sent };
}

export function rememberReceipt(orderId: string, press: Press): void {
  LOST.set(orderId, [...lostOf(orderId).filter((each) => each.id !== press.id), press]);
}

/** Takes a press as in: it is lost no more, and any still lost has been passed by it. */
export function receiptIsIn(orderId: string, { id }: Press): void {
  const others = lostOf(orderId).filter((each) => each.id !== id);
  LOST.set(
    orderId,
    others.map((each) => ({ ...each, isPassed: true })),
  );
}

/** Takes as in the lost presses the order, as read since, has a receipt of, and gives them. */
export function takeFound(order: Order): readonly Press[] {
  const found = lostOf(order.id).filter((lost) => order.receipts.some((each) => each.id === lost.id));
  for (const each of found) receiptIsIn(order.id, each);
  return found;
}
