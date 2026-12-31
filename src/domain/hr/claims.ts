// Payroll's work done one run at a time (migrations/0245_hr_payroll.sql, hr_claims): a month's send to Frappe, the
// expenses in it, which any month's may hold, or an entry's posting or payout to Books, is claimed by the run doing it,
// and a run finding it claimed passes over it, so two webhooks, a webhook and the hourly pass, or two presses of Send
// never do it twice at once. A claim lapses after ten minutes, so a run that died holds nothing for long.

const HELD_MS = 10 * 60_000;

/** Runs `work` holding the claim, and lets it go after; "busy" where another run holds it. */
export async function claimed<T>(db: D1Database, what: string, now: Date, work: () => Promise<T>): Promise<T | "busy"> {
  const taken = await db
    .prepare(
      `INSERT INTO hr_claims (claim, held_until) VALUES (?1, ?2)
       ON CONFLICT (claim) DO UPDATE SET held_until = excluded.held_until WHERE hr_claims.held_until <= ?3
       RETURNING claim`,
    )
    .bind(what, new Date(now.getTime() + HELD_MS).toISOString(), now.toISOString())
    .first();
  if (taken === null) return "busy";
  try {
    return await work();
  } finally {
    await db.prepare("DELETE FROM hr_claims WHERE claim = ?1").bind(what).run();
  }
}
