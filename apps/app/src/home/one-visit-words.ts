// What a consultation and fit in one visit costs and how it is paid, as its card says it: no price before the visit,
// since none is given before the consultation (docs/decisions/0361-prices-after-the-consultation.md), then the code on
// it, then how it is paid: by a link once fitted, or in the app before the fit
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).

import type { OneVisitPrice } from "../api.ts";
import { home } from "../content.ts";

/** The card's lines: "You pay only if you go ahead", "Code AUDTEST applied", "By a Razorpay link, once fitted". */
export function oneVisitLines(price: OneVisitPrice, paysInApp: boolean): string[] {
  const copy = home.oneVisit;
  const { code } = price;
  if (code !== null && price.covered) return [copy.covered(code)];
  const lines: string[] = [copy.unpriced];
  if (code !== null) lines.push(copy.code(code));
  lines.push(paysInApp ? copy.paidInApp : copy.paidBy);
  return lines;
}
