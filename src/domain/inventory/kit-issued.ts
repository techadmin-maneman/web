// Whether a technician has their kit (docs/decisions/0378-tools-and-kits.md), issued once (./kit-deliveries.ts).

/** Whether a technician, named in SQL, was issued their kit: one sent, unless all of it was sent back. */
export const hasKit = (technician: string): string =>
  `EXISTS (SELECT 1 FROM kit_deliveries k WHERE k.technician_id = ${technician} AND k.kind = 'kit'
     AND (EXISTS (SELECT 1 FROM stock_transfers x WHERE x.delivery_id = k.id AND x.state <> 'cancelled')
       OR NOT EXISTS (SELECT 1 FROM stock_transfers x WHERE x.delivery_id = k.id)))`;

export async function kitIssued(db: D1Database, technicianId: string): Promise<boolean> {
  return (
    (await db
      .prepare(`SELECT 1 WHERE ${hasKit("?1")}`)
      .bind(technicianId)
      .first()) !== null
  );
}
