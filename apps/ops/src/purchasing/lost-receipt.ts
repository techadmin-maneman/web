// A receipt whose answer never came, so it may be in: remembered while the page is open, past the step it was sent from
// (./ReceiveForm.tsx), until a read of its order shows it. Pressed again unread, it could bring the same stock in twice.

import type { Sent } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import type { Order } from "./types.ts";

type Receipt = Order["receipts"][number];
export type ReceiptSent = Sent<paths["/api/purchase-orders/{id}/receipts"]["post"]>;

interface Lost {
  readonly sent: ReceiptSent;
  /** The receipts the order had as the step it was first sent from opened: none of them is this one. */
  readonly before: ReadonlySet<string>;
}

/** By its order: the first of its presses, which every later look compares with. */
const LOST = new Map<string, Lost>();

export const isReceiptLost = (orderId: string): boolean => LOST.has(orderId);

export function rememberReceipt(orderId: string, lost: Lost): void {
  if (!LOST.has(orderId)) LOST.set(orderId, lost);
}

export function forgetReceipt(orderId: string): void {
  LOST.delete(orderId);
}

type Line = Pick<
  Receipt["lines"][number],
  "po_line_id" | "received" | "damaged" | "qc_failed" | "lot_code" | "expires_on"
>;

/** What came of each line, in one order whatever theirs, those nothing came of left out. */
const cameIn = (lines: readonly Line[]): string =>
  lines
    .filter((line) => line.received + line.damaged + line.qc_failed > 0)
    .map((line) =>
      JSON.stringify([
        line.po_line_id,
        ...[line.received, line.damaged, line.qc_failed],
        ...[line.lot_code, line.expires_on],
      ]),
    )
    .sort()
    .join();

/** Whether the order, as read since, has the receipt lost: one new to it, by the same person, of the same things. */
export function isReceiptIn(order: Order, by: string): boolean {
  const lost = LOST.get(order.id);
  return (
    lost !== undefined &&
    order.receipts.some(
      (each) =>
        !lost.before.has(each.id) &&
        each.received_by.toLowerCase() === by.toLowerCase() &&
        each.supplier_invoice === lost.sent.supplier_invoice &&
        cameIn(each.lines) === cameIn(lost.sent.lines),
    )
  );
}
