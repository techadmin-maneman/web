// Amounts as the apps' designs write them, "Rs. 1,234", with India's grouping
// ("1,00,000"). The API gives paise; whole rupees drop the paise. The public
// site's own design wrote "₹2,000", but every surface writes "Rs." (ADR 0025,
// item 51). This is the one place any
// front end, the site included, writes an amount.

const wholeRupees = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const withPaise = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 200000 → "2,000"; 10000000 → "1,00,000"; 235932 → "2,359.32": the figure alone. */
export function rupeeFigure(paise: number): string {
  const format = paise % 100 === 0 ? wholeRupees : withPaise;
  return format.format(paise / 100);
}

/** 200000 → "Rs. 1,234", as every surface writes an amount. */
export function rupees(paise: number): string {
  return `Rs. ${rupeeFigure(paise)}`;
}

/**
 * A value worked out rather than paid, as stock at its landed cost or what a lot left over is worth, to the nearest
 * rupee: paise there would claim a precision it does not have. 4296888 → "Rs. 42,969".
 */
export const roundRupees = (paise: number): string => rupees(Math.round(paise / 100) * 100);

/** "499.50", as a form takes rupees, → 49950: the paise the API counts in, to the nearest paisa. */
export const paiseFromRupees = (typed: string): number => Math.round(Number(typed) * 100);

/** An exchange rate as typed in rupees to one unit of a currency, "0.56" or "83.25", in micro-rupees. */
export const microRupeesFromRupees = (typed: string): number => Math.round(Number(typed) * 1_000_000);

/** Paise as a form's box holds them, in rupees as typed: 1234500 is "12345", 12345 is "123.45". */
export const rupeesTyped = (paise: number): string => String(paise / 100);

/**
 * An amount in a supplier's currency, from its smallest unit (docs/decisions/0165-suppliers.md): rupees as every
 * surface writes them, any other currency by its code. 1250 USD → "USD 12.50"; 125000 INR → "Rs. 1,234".
 */
export function inCurrency(minor: number, currency: string): string {
  return currency === "INR" ? rupees(minor) : `${currency} ${withPaise.format(minor / 100)}`;
}

/** As inCurrency, kept on one line, "USD" or "Rs." with its figure: for an amount among other words. */
export const inCurrencyWhole = (minor: number, currency: string): string =>
  inCurrency(minor, currency).replaceAll(" ", "\u00a0");
