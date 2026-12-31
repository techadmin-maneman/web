// A receipt whose answer never came, so it may be in: remembered while the page is open, past the step it was sent from
// (./ReceiveForm.tsx), until a read of its order shows it. Each press has an ID of its own, which its receipt takes, so
// one is never taken for another of the same things.

import type { Sent } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import type { Order } from "./types.ts";

export type ReceiptSent = Sent<paths["/api/purchase-orders/{id}/receipts"]["post"]>;

export interface Press {
  readonly id: string;
  readonly sent: ReceiptSent;
}

/** By its order: each press lost. */
const LOST = new Map<string, readonly Press[]>();
const lostOf = (orderId: string) => LOST.get(orderId) ?? [];

/** Whether a receipt of the order is lost, but for this press. */
export const isReceiptLost = (orderId: string, but?: Press): boolean =>
  lostOf(orderId).some((each) => each.id !== but?.id);

/** What is sent, as a press: the lost one again where it is the same, freight and all. */
export const pressOf = (orderId: string, sent: ReceiptSent): Press =>
  lostOf(orderId).find((each) => JSON.stringify(each.sent) === JSON.stringify(sent)) ?? {
    id: crypto.randomUUID(),
    sent,
  };

export function rememberReceipt(orderId: string, press: Press): void {
  LOST.set(orderId, [...lostOf(orderId).filter((each) => each.id !== press.id), press]);
}

export function forgetReceipt(orderId: string, { id }: Press): void {
  LOST.set(
    orderId,
    lostOf(orderId).filter((each) => each.id !== id),
  );
}

/** The lost presses the order, as read since, has a receipt of. */
export const foundReceipts = (order: Order): readonly Press[] =>
  lostOf(order.id).filter((lost) => order.receipts.some((each) => each.id === lost.id));
