// Amounts as the apps' designs write them, "Rs. 1,234", with India's grouping
// ("1,00,000"). The API gives paise; whole rupees drop the paise. The public
// site's own design wrote "₹2,000", but every surface writes "Rs." (ADR 0025,
// item 51). This is the one place any
// front end, the site included, writes an amount.

const wholeRupees = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const withPaise = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The sign before a sum below zero, a true minus; none before nought or more. */
const below = (amount: number): string => (amount < 0 ? "−" : "");

/** 200000 → "Rs. 2,000", and −50000 → "−Rs. 500", as every surface writes an amount. */
export function rupees(paise: number): string {
  const format = paise % 100 === 0 ? wholeRupees : withPaise;
  return `${below(paise)}Rs. ${format.format(Math.abs(paise) / 100)}`;
}

/** A change in money, its sign said both ways: "+Rs. 500", "−Rs. 500", and "Rs. 0" for none. */
export const rupeesChange = (paise: number): string => `${paise > 0 ? "+" : ""}${rupees(paise)}`;

const toRupee = (paise: number): number => Math.sign(paise) * Math.round(Math.abs(paise) / 100) * 100;

/**
 * A value worked out rather than paid, as stock at its landed cost or what a lot left over is worth, to the nearest
 * rupee: paise there would claim a precision it does not have. 4296888 → "Rs. 42,969".
 */
export const roundRupees = (paise: number): string => rupees(toRupee(paise));

/** A change in such a value: "+Rs. 2,640", "−Rs. 20", and "Rs. 0" for under half a rupee either way. */
export const roundRupeesChange = (paise: number): string => rupeesChange(toRupee(paise));

/** An amount as typed without its commas, where they group it, "9,000" or "1,20,000"; any other, as "1,50", is left to be refused. */
export const withoutCommas = (typed: string): string =>
  /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d*)?$/.test(typed.trim()) ? typed.replaceAll(",", "") : typed;

/** "499.50", as a form takes rupees, → 49950: the paise the API counts in, to the nearest paisa. */
export const paiseFromRupees = (typed: string): number => Math.round(Number(withoutCommas(typed)) * 100);

/** An exchange rate as typed in rupees to one unit of a currency, "0.56" or "83.25", in micro-rupees. */
export const microRupeesFromRupees = (typed: string): number => Math.round(Number(typed) * 1_000_000);

/** Paise as a form's box holds them, in rupees as typed: 1234500 is "12345", 12350 is "123.50". */
export const rupeesTyped = (paise: number): string => (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);

/**
 * An amount in a supplier's currency, from its smallest unit (docs/decisions/0165-suppliers.md): rupees as every
 * surface writes them, any other currency by its code. 1250 USD → "USD 12.50"; 125000 INR → "Rs. 1,250".
 */
export function inCurrency(minor: number, currency: string): string {
  if (currency === "INR") return rupees(minor);
  return `${below(minor)}${currency} ${withPaise.format(Math.abs(minor) / 100)}`;
}

/** As inCurrency, kept on one line, "USD" or "Rs." with its figure: for an amount among other words. */
export const inCurrencyWhole = (minor: number, currency: string): string =>
  inCurrency(minor, currency).replaceAll(" ", "\u00a0");
