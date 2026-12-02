// Money as the app writes it: the amount charged, GST included, is the main
// figure, and once GST applies its split sits beneath it.

import { rupees } from "@maneman/web-kit/money";
import { gstSplit } from "../content.ts";

/** A price, or a payment, whose split before GST may be unknown. */
interface Amount {
  readonly amount: number;
  readonly amount_ex_gst: number | null;
}

/**
 * An amount's two figures: what is charged, and how that splits once GST applies ("Rs. 1,000 + Rs. 180 GST"), the
 * figure before GST to the nearest rupee and GST the rest. The split is null while GST is nothing, and where no rate
 * was recorded.
 */
export function priceFigures(price: Amount): { amount: string; split: string | null } {
  return { amount: rupees(price.amount), split: splitOf(price) };
}

function splitOf(price: Amount): string | null {
  if (price.amount_ex_gst === null || price.amount_ex_gst === price.amount) return null;
  const beforeGst = Math.round(price.amount_ex_gst / 100) * 100;
  // A total of a few rupees has no GST left once the figure before it is rounded: one figure, as with no GST.
  if (beforeGst === price.amount) return null;
  return gstSplit(rupees(beforeGst), rupees(price.amount - beforeGst));
}

/** What a discount code takes off the price shown, GST included: the price before it less the price after. */
export const amountOff = (before: Amount, after: Amount): string => rupees(before.amount - after.amount);
