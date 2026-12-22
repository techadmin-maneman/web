// The one change the database does not tell the flows of itself (migrations/0317_flow_places.sql): a custom order called
// off or refunded, which its write knows by how many rows it changed, and a trigger's row would be counted with them.

/** Tells the flows of the client of an order just changed at `at`, in the batch that changed it, where they are in one. */
export const tellOfOrder = (db: D1Database, orderId: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO flow_events (id, person_id, event, at)
       SELECT lower(hex(randomblob(16))), k.person_id, 'patch_ordered', ?2 FROM custom_orders k
       WHERE k.id = ?1 AND k.updated_at = ?2 AND (k.state = 'cancelled' OR k.refunded_at IS NOT NULL)
         AND EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = k.person_id AND r.ended_at IS NULL)`,
    )
    .bind(orderId, at);
