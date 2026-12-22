// What the Zoho contract probe (scripts/release/zoho-contract-probe.ts) holds Books' answer on a payment to: the Books
// sync reads a payment that names no invoices as set against none, so were the list ever named otherwise, a payment
// whose answer was lost would be set twice, or told to ops as set against nothing.

/** A payment as Books lists it, its amounts in rupees. */
interface PaymentListed {
  readonly amount: number;
  readonly unused_amount: number;
  readonly bcy_refunded_amount?: number;
}

/** True where some of the payment is on an invoice, by what Books lists as neither unused nor refunded. */
export const isOnAnInvoice = (payment: PaymentListed): boolean =>
  Math.round((payment.amount - payment.unused_amount - (payment.bcy_refunded_amount ?? 0)) * 100) > 0;

/**
 * An invoice a payment on one is set against, by the list the adapter reads (`appliedToInvoice`). Throws where Books'
 * answer has no such list, naming the lists it has and nothing in them.
 */
export function invoicePaidBy(answer: { readonly payment?: Readonly<Record<string, unknown>> }): string {
  const payment = answer.payment ?? {};
  const [first] = Array.isArray(payment.invoices) ? (payment.invoices as { readonly invoice_id?: string }[]) : [];
  if (first?.invoice_id !== undefined) return first.invoice_id;
  const lists = Object.keys(payment).filter((key) => Array.isArray(payment[key]));
  throw new Error(
    `a payment on an invoice names none under payment.invoices; its lists: ${lists.join(", ") || "none"}`,
  );
}
