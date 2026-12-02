// What a consultation and fit in one visit costs and how it is paid, as its card says it: the price once fitted,
// only if the client goes ahead, then the code on it, then how it is paid: by a link once fitted, or in the app before
// the fit (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).

import { rupees } from "@maneman/web-kit/money";
import type { OneVisitPrice } from "../api.ts";
import { home, withGst } from "../content.ts";

function priceLine(price: OneVisitPrice): string {
  const copy = home.oneVisit;
  if (price.amount === null) return copy.unpriced;
  const amount = withGst(rupees(price.amount));
  return price.from ? copy.from(amount) : copy.price(amount);
}

/** The card's lines: "Rs. 12,345, only if you go ahead", "Code AUDTEST applied", "By a Razorpay link, once fitted". */
export function oneVisitLines(price: OneVisitPrice, paysInApp: boolean): string[] {
  const copy = home.oneVisit;
  const { code } = price;
  if (code !== null && price.amount === 0 && !price.from) return [copy.covered(code)];
  const lines = [priceLine(price)];
  if (code !== null) lines.push(copy.code(code));
  lines.push(paysInApp ? copy.paidInApp : copy.paidBy);
  return lines;
}
