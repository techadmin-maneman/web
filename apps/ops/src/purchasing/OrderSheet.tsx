// A purchase order as it prints (docs/decisions/0166-purchase-orders.md), for ops to send to the supplier themselves:
// its number and date, us as the letterhead says, the supplier, where to deliver, each line by the supplier's own
// code with its quantity in SKUs and packs, its price and GST, the total, the payment terms and who approved it. It
// prints as soon as it is drawn, alone.

import { indiaDate } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Mark } from "@maneman/ui/Mark";
import { Table } from "@maneman/ui/Table";
import { inCurrency } from "@maneman/web-kit/money";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { purchasing as copy } from "../content/purchasing.ts";
import { lineName, totalWords } from "./order-words.ts";
import type { Order, Orders } from "./types.ts";
import styles from "./order-sheet.module.css";

const sheet = copy.sheet;

/**
 * Who the order is from, as the letterhead ops set says, and where it is delivered: a hub's or stockroom's own
 * address, else the letterhead's. Nothing until the letterhead is set.
 */
function FromUs({ letterhead, deliverTo }: { letterhead: Orders["letterhead"]; deliverTo: string | null }) {
  if (letterhead === null) return null;
  return (
    <>
      <p>
        {sheet.from}: {letterhead.legal_name}
        {letterhead.cin !== null && ` · ${sheet.cin(letterhead.cin)}`}
        {letterhead.gstin !== null && ` · ${sheet.gstin(letterhead.gstin)}`}
      </p>
      {letterhead.registered_office !== null && (
        <p className={styles.sheetAddress}>
          {sheet.registeredOffice}: {letterhead.registered_office}
        </p>
      )}
      <p className={styles.sheetAddress}>
        {sheet.deliverTo}: {deliverTo ?? letterhead.deliver_to}
      </p>
    </>
  );
}

/** Calls `onPrinted` once the browser's print is done; the print opens as the sheet is drawn. */
function usePrintOnce(onPrinted: () => void) {
  const done = useRef(onPrinted);
  const printed = useRef(false);
  useEffect(() => {
    if (printed.current) return;
    printed.current = true;
    window.addEventListener(
      "afterprint",
      () => {
        done.current();
      },
      { once: true },
    );
    window.print();
  }, []);
}

export function OrderSheet({ orders, order, onPrinted }: { orders: Orders; order: Order; onPrinted: () => void }) {
  usePrintOnce(onPrinted);
  const supplier = orders.suppliers.find((each) => each.id === order.supplier_id);
  const consumable = (code: string) => orders.consumables.find((each) => each.code === code);
  const columns = order.gst > 0 ? sheet.columns.toSpliced(-1, 0, sheet.gst) : sheet.columns;
  const listed = (code: string) => supplier?.items.find((each) => each.consumable_code === code);
  const place = orders.delivery_places.find((each) => each.id === order.delivery_place_id);
  return createPortal(
    <div id="order-sheet" className={styles.sheet}>
      <Mark className={styles.sheetMark} />
      <h1 className={styles.sheetTitle}>
        {sheet.title} {copy.number(order.number)}
      </h1>
      <p>
        {sheet.date}: {plainDate(indiaDate(order.drafted_at))}
        {order.expected_on !== null && ` · ${copy.order.expected(plainDate(order.expected_on))}`}
      </p>
      <FromUs letterhead={orders.letterhead} deliverTo={place?.delivery_address ?? null} />
      <p>
        {sheet.supplier}: {supplier?.name ?? order.supplier_id}
      </p>
      <Table plain className={styles.sheetTable}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line) => (
            <tr key={line.id}>
              <td>{listed(line.consumable_code)?.their_code ?? ""}</td>
              <td>{lineName(orders, line)}</td>
              <td>
                {sheet.quantity(
                  line.quantity,
                  consumable(line.consumable_code)?.sku ?? "",
                  listed(line.consumable_code)?.pack_size ?? null,
                )}
              </td>
              <td>{inCurrency(line.unit_price, order.currency)}</td>
              {order.gst > 0 && <td>{sheet.gstRate(line.gst_percent)}</td>}
              <td>{inCurrency(line.unit_price * line.quantity, order.currency)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className={styles.sheetTotal}>{totalWords(order.total - order.gst, order.gst, order.currency)}</p>
      {supplier !== undefined && <p>{sheet.payment(supplier.payment_terms_days)}</p>}
      {order.approved_by_name !== null && <p>{sheet.approvedBy(order.approved_by_name)}</p>}
    </div>,
    document.body,
  );
}
