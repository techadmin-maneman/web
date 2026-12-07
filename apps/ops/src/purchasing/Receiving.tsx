// An order's receipts (docs/decisions/0167-receipts-and-landed-cost.md): each one's lines with what one cost landed;
// receiving more while the order is sent or part received; and closing it short once part received.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Note } from "@maneman/ui/Note";
import { roundRupees } from "@maneman/web-kit/money";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { useAccess } from "../lib/access.ts";
import { lineName } from "./order-words.ts";
import { ReceiveForm } from "./ReceiveForm.tsx";
import type { Order, Orders } from "./types.ts";
import { FormActions } from "@maneman/ui/FormActions";
import { purchasingApi } from "./purchasing-api.ts";

function ReceiptList({ orders, order }: { orders: Orders; order: Order }) {
  const named = (lineId: string) => {
    const line = order.lines.find((each) => each.id === lineId);
    return line === undefined ? "" : lineName(orders, line);
  };
  if (order.receipts.length === 0) return null;
  return (
    <div className={form.group}>
      <h3 className={form.fieldLabel}>{copy.receipts.title}</h3>
      {order.receipts.map((receipt) => (
        <div key={receipt.id}>
          <Note>{copy.receipts.line(shortDate(indiaDate(receipt.received_at)), receipt.supplier_invoice)}</Note>
          {receipt.lines.map((line) => (
            <Note key={`${receipt.id}-${line.po_line_id}`}>
              {copy.receipts.item({
                name: named(line.po_line_id),
                received: line.received,
                damaged: line.damaged,
                failed: line.qc_failed,
                // Whole rupees, as every other amount is: what a unit landed at, freight shared, is never to the paisa.
                landed: roundRupees(line.landed_unit_paise),
              })}
            </Note>
          ))}
        </div>
      ))}
    </div>
  );
}

export function Receiving({
  orders,
  order,
  onChanged,
}: {
  orders: Orders;
  order: Order;
  onChanged: (orders: Orders, said: string) => void;
}) {
  const access = useAccess();
  const [receiving, setReceiving] = useState(false);
  const receivable = order.state === "sent" || order.state === "part_received";
  const close = async () => {
    const answer = await purchasingApi.closeOrder(order.id);
    if (answer.ok) onChanged(answer.body, copy.receive.closed);
  };
  return (
    <>
      <ReceiptList orders={orders} order={order} />
      {receiving ? (
        <ReceiveForm
          orders={orders}
          order={order}
          onReceived={(next, said) => {
            setReceiving(false);
            onChanged(next, said);
          }}
          onCancel={() => {
            setReceiving(false);
          }}
        />
      ) : (
        <FormActions>
          {receivable && access.mayCall("POST /api/purchase-orders/{id}/receipts") && (
            <Button
              icon={ACTION_ICONS.packageCheck}
              variant="primary"
              size="small"
              onClick={() => {
                setReceiving(true);
              }}
            >
              {copy.receive.open}
            </Button>
          )}
          {order.state === "part_received" && access.mayCall("POST /api/purchase-orders/{id}/close") && (
            <Button icon={ACTION_ICONS.packageX} variant="outline" size="small" onClick={() => void close()}>
              {copy.receive.close}
            </Button>
          )}
        </FormActions>
      )}
    </>
  );
}
