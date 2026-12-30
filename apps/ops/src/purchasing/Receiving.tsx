// An order's receipts (docs/decisions/0167-receipts-and-landed-cost.md): each one's lines with what one cost landed,
// and where Books stands with its bill (0168-bills-in-books.md);
// receiving more while the order is sent or part received; and closing it short once part received. Their buttons stand
// with the order's other steps (./OrderPanel.tsx).

import { Button } from "@maneman/ui/Button";
import { Note } from "@maneman/ui/Note";
import { Drawer } from "@maneman/ui/Drawer";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { roundRupees } from "@maneman/web-kit/money";
import { indiaDate } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { purchasing as copy } from "../content/purchasing.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { useAccess } from "../lib/access.ts";
import { BooksBadge } from "../lib/BooksBadge.tsx";
import { whyRefused, useAsk } from "../lib/ask.ts";
import { lineName } from "./order-words.ts";
import { ReceiveForm } from "./ReceiveForm.tsx";
import type { Order, Orders } from "./types.ts";
import { purchasingApi } from "./purchasing-api.ts";

function ReceiptList({ orders, order }: { orders: Orders; order: Order }) {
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

/** Receive, and close short, where the order can be and the person may. */
export function ReceiveButtons({
  order,
  reached,
  onReceive,
  onClosed,
}: {
  order: Order;
  /** The caller acts where the order is delivered; elsewhere they may see it but not receive it. */
  reached: boolean;
  onReceive: () => void;
  onClosed: (orders: Orders, said: string) => void;
}) {
  const access = useAccess();
  const receivable = order.state === "sent" || order.state === "part_received";
  const { asking, ask, close } = useAsk();
  return (
    <>
      {receivable && reached && access.mayCall("POST /api/purchase-orders/{id}/receipts") && (
        <Button variant="primary" size="small" onClick={onReceive}>
          {copy.receive.open}
        </Button>
      )}
      {order.state === "part_received" && access.mayCall("POST /api/purchase-orders/{id}/close") && (
        <>
          <Button words variant="secondary" size="small" onClick={ask}>
            {copy.receive.close}
          </Button>
          {asking && (
            <ConfirmSheet
              act="order.close-short"
              title={copy.receive.askClose(copy.number(order.number))}
              yes={copy.receive.close}
              onYes={() =>
                whyRefused(copy.errors, purchasingApi.closeOrder(order.id), ({ body }) => {
                  close();
                  onClosed(body, copy.receive.closed);
                })
              }
              onNo={close}
            />
          )}
        </>
      )}
    </>
  );
}

/** What the order has received, and the form to receive more while it is open. */
export function Receiving(props: {
  orders: Orders;
  order: Order;
  receiving: boolean;
  onDone: () => void;
  onChanged: (orders: Orders, said: string) => void;
  /** The orders read again while the form is open. */
  onRead: (orders: Orders) => Promise<void>;
}) {
  const { orders, order, onDone } = props;
  const supplier = orders.suppliers.find((each) => each.id === order.supplier_id)?.name ?? order.supplier_id;
  return (
    <>
      <ReceiptList orders={orders} order={order} />
      {props.receiving && (
        <Drawer wide title={copy.receive.open} sub={`${copy.number(order.number)} · ${supplier}`} onClose={onDone}>
          <ReceiveForm
            orders={orders}
            order={order}
            onReceived={(next, said) => {
              onDone();
              props.onChanged(next, said);
            }}
            onRead={props.onRead}
            onCancel={onDone}
          />
        </Drawer>
      )}
    </>
  );
}
