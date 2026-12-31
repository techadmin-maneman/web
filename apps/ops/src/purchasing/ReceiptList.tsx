// An order's receipts (docs/decisions/0167-receipts-and-landed-cost.md): each one's lines with what one cost landed, and
// where Books stands with its bill (0168-bills-in-books.md).

import { Note } from "@maneman/ui/Note";
import { roundRupees } from "@maneman/web-kit/money";
import { indiaDate } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { purchasing as copy } from "../content/purchasing.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { BooksBadge } from "../lib/BooksBadge.tsx";
import { lineName } from "./order-words.ts";
import type { Order, Orders } from "./types.ts";

export function ReceiptList({ orders, order }: { orders: Orders; order: Order }) {
  const named = (lineId: string) => {
    const line = order.lines.find((each) => each.id === lineId);
    return line === undefined ? "" : lineName(orders, line);
  };
  if (order.receipts.length === 0) return null;
  return (
    <div className={form.group}>
      <h3 className={typeLook("secondary", classes(strong, form.fieldLabel))}>{copy.receipts.title}</h3>
      {order.receipts.map((receipt) => (
        <div key={receipt.id}>
          <Note>
            {copy.receipts.line(plainDay(indiaDate(receipt.received_at)), receipt.supplier_invoice)}{" "}
            <BooksBadge books={receipt.books} refused={receipt.books_refused} />
          </Note>
          {receipt.lines.map((line) => (
            <Note key={`${receipt.id}-${line.po_line_id}`}>
              {copy.receipts.item({
                name: named(line.po_line_id),
                received: line.received,
                damaged: line.damaged,
                failed: line.qc_failed,
                // Whole rupees, as every other amount is: what a unit landed at, freight shared, is never to the paisa.
                landed: line.landed_unit_paise === null ? null : roundRupees(line.landed_unit_paise),
              })}
            </Note>
          ))}
        </div>
      ))}
    </div>
  );
}
