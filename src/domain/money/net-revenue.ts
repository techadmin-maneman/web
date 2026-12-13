// Revenue, as every screen counts it (docs/decisions/0393-fit-revenue-and-total-revenue.md): what a payment brought in
// before GST, less what was refunded of it. What a client paid, with GST, is called paid or collected, never revenue.

/**
 * A payment's revenue in paise, `payment` naming its row in the query. One taken before payments kept their amount
 * before GST counts in full.
 */
export const netOf = (payment: string): string =>
  `COALESCE(${payment}.amount_ex_gst, ${payment}.amount) * (${payment}.amount - ${payment}.refunded_amount) / ${payment}.amount`;
