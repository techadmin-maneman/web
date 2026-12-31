// A receipt whose answer never came, so it may be in: remembered while the page is open, past the step it was sent from
// (./ReceiveForm.tsx), until a read of its order shows it. Pressed again unread, it could bring the same stock in twice.

import type { Sent } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import { purchasingApi } from "./purchasing-api.ts";
import type { Order } from "./types.ts";

type Receipt = Order["receipts"][number];
export type ReceiptSent = Sent<paths["/api/purchase-orders/{id}/receipts"]["post"]>;

interface Lost {
  readonly sent: ReceiptSent;
  /** The receipts the order had as the step it was first sent from opened: none of them is this one. */
  readonly before: ReadonlySet<string>;
}

/** By its order: each receipt lost, which every later look compares with. */
const LOST = new Map<string, readonly Lost[]>();
const lostOf = (orderId: string) => LOST.get(orderId) ?? [];

export const isReceiptLost = (orderId: string): boolean => lostOf(orderId).length > 0;

/** Whether two presses sent the same, freight and all. */
export const isSamePress = (one: ReceiptSent, other: ReceiptSent): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/** Pressed again and lost again, it is still the first press that is looked for. */
export function rememberReceipt(orderId: string, lost: Lost): void {
  const isIn = lostOf(orderId).some((each) => isSamePress(each.sent, lost.sent));
  if (!isIn) LOST.set(orderId, [...lostOf(orderId), lost]);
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

const isSame = (one: Pick<Receipt, "supplier_invoice"> & { readonly lines: readonly Line[] }, sent: ReceiptSent) =>
  one.supplier_invoice === sent.supplier_invoice && cameIn(one.lines) === cameIn(sent.lines);

/** Forgets a receipt that is in, and each other lost one of the same things: the same again is a delivery of its own. */
export function forgetReceipt(orderId: string, sent: ReceiptSent): void {
  for (const lost of lostOf(orderId)) if (isSame(lost.sent, sent)) purchasingApi.letGoReceipt(orderId, lost.sent);
  LOST.set(
    orderId,
    lostOf(orderId).filter((lost) => !isSame(lost.sent, sent)),
  );
}

/** The lost receipts the order, as read since, has: each new to it, by the same person, of the same things. */
export const foundReceipts = (order: Order, by: string): readonly ReceiptSent[] =>
  lostOf(order.id).flatMap(({ sent, before }) =>
    order.receipts.some(
      (each) => !before.has(each.id) && each.received_by.toLowerCase() === by.toLowerCase() && isSame(each, sent),
    )
      ? [sent]
      : [],
  );
