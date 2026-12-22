// The lines of an invoice we raise in Books (./zoho.ts): the visit's on its item, its discount taken before tax; then
// each add-on's and custom order's on no item, named, under its own SAC or HSN code. Every rate GST-inclusive, in rupees, with the tax of its rate
// found by ./zoho-taxes.ts.

import type { BooksGst, NewBooksInvoice } from "./index.ts";

const rupees = (amountInPaise: number) => amountInPaise / 100;

/** The invoice's lines as Books takes them, each tax found first. */
export async function invoiceLines(
  invoice: NewBooksInvoice,
  taxOf: (gst: BooksGst) => Promise<string>,
): Promise<Record<string, unknown>[]> {
  const { line } = invoice;
  const taxOn = async (tax: BooksGst | null) => (tax === null ? {} : { tax_id: await taxOf(tax) });
  const visit = {
    item_id: line.itemId,
    name: line.name,
    description: line.description,
    rate: rupees(line.rate),
    quantity: 1,
    discount: rupees(line.discount),
    ...(await taxOn(line.tax)),
  };
  const addOns = await Promise.all(
    (invoice.addOns ?? []).map(async (addOn) => ({
      ...{ name: addOn.name, description: addOn.description, rate: rupees(addOn.rate), quantity: 1 },
      ...{ product_type: addOn.goods === true ? "goods" : "service", hsn_or_sac: addOn.gstCode },
      ...(await taxOn(addOn.tax)),
    })),
  );
  return [visit, ...addOns];
}
