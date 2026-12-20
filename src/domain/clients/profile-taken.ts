// When a visit took its client's hair profile (./hair-profiles.ts), for its card and its close.

/**
 * When the visit's first version was recorded, for the card's steps done; null before one was. One taken before its
 * demo was changed into a service is the demo's: the service asks for the hair patch's details with it.
 */
export async function profileTakenAt(db: D1Database, appointmentId: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT MIN(created_at) AS at FROM hair_profiles WHERE appointment_id = ?1
         AND created_at >= COALESCE((SELECT changed_at FROM changed_demos WHERE appointment_id = ?1), '')`,
    )
    .bind(appointmentId)
    .first<{ at: string | null }>();
  return row?.at ?? null;
}
