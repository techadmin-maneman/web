// The fit a custom order's payment pays for: the visit its piece was last fitted on, which raises the invoice the
// payment is set against in Books (docs/decisions/0174-custom-orders.md). The piece names its order
// (docs/decisions/0175-custom-pieces-reserved.md) and its history names the visit, kept once the piece comes off.

/**
 * The fit visit of the custom order a payment paid for, as a subquery on the payment's alias: null for a payment of no
 * custom order, and for one whose piece is not fitted yet.
 */
export const customOrderFit = (payment: string): string =>
  `(SELECT e.appointment_id FROM custom_orders k
      JOIN stock_units u ON u.custom_order_id = k.id
      JOIN stock_unit_events e ON e.unit_id = u.id AND e.state = 'fitted' AND e.appointment_id IS NOT NULL
    WHERE k.person_id = ${payment}.person_id AND k.razorpay_payment_id = ${payment}.razorpay_payment_id
    ORDER BY e.at DESC LIMIT 1)`;

/** True for a payment of a custom order, as an expression on the payment's alias. */
export const paysForCustomOrder = (payment: string): string =>
  `EXISTS (SELECT 1 FROM custom_orders k
    WHERE k.person_id = ${payment}.person_id AND k.razorpay_payment_id = ${payment}.razorpay_payment_id)`;
