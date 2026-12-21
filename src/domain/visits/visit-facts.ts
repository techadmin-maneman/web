// What more than one reader asks of a visit, as SQL fragments.

/**
 * A credit paid for the visit of this ID. The ledger is the record: booking on a credit writes its redeem row in the batch that
 * writes the visit, so a hold's own flag is never asked.
 */
export const creditSpentOn = (visit: string): string =>
  `EXISTS (SELECT 1 FROM credit_ledger spent WHERE spent.kind = 'redeem' AND spent.source_id = ${visit})`;

/**
 * Where a drive to a visit is measured to, as two columns over its address `d` and its pincode's row `sp`: the address's
 * place on the map, else its pincode's centre. Booking leaves time for that drive, so every screen says the same one.
 */
export const drivenTo = (lat = "lat", lng = "lng"): string =>
  `COALESCE(d.lat, sp.centre_lat) AS ${lat}, COALESCE(d.lng, sp.centre_lng) AS ${lng}`;

/**
 * Whether the visit is a demo changed into a service that nobody has paid for yet, as SQL: not one the client agreed to
 * with nothing to pay, by a free service visit or a code that took it all.
 */
export const changedUnpaidSql = (appointmentId: string): string =>
  `(EXISTS (SELECT 1 FROM changed_demos c WHERE c.appointment_id = ${appointmentId}
      AND (c.agreed_at IS NULL OR EXISTS (SELECT 1 FROM payment_links pl WHERE pl.appointment_id = ${appointmentId}
        AND pl.add_on IS NULL)))
    AND NOT EXISTS (SELECT 1 FROM payment_links pl WHERE pl.appointment_id = ${appointmentId} AND pl.add_on IS NULL
    AND pl.paid_at IS NOT NULL))`;
