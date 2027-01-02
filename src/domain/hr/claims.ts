// Payroll's work done one run at a time (migrations/0245_hr_payroll.sql, hr_claims): a month's send to Frappe, or an
// entry's posting or payout to Books, is claimed by the run doing it, and a run finding it claimed passes over it, so
// two webhooks, a webhook and the hourly pass, or two presses of Send never do it twice at once. A claim lapses ten
// minutes after it was taken, or last kept, so a run that died holds nothing for long. Whoever takes a lapsed one always
// writes a later time than the one it held, so `held_until` names the holder, who alone keeps it or lets it go.

const HELD_MS = 10 * 60_000;
/** How long after it is kept a claim's holder may start a write elsewhere: one given up on lands well within the rest. */
const WRITES_MS = 5 * 60_000;

/** The run's claim was taken by another while this one was held up: it stops where it is. */
class ClaimLost extends Error {
  override readonly name = "ClaimLost";
}

export interface Claim {
  /** What is claimed, and the time its holder last wrote, for a statement that writes only while the claim stands. */
  readonly what: string;
  heldUntil(): string;
  /** Holds it for ten minutes more, and says whether a write may still start; another's by now ends the run as busy. */
  keep(): Promise<() => boolean>;
}

const lapsesAfter = (at: Date): string => new Date(at.getTime() + HELD_MS).toISOString();

/** Runs `work` holding the claim, and lets it go after; "busy" where another run holds it, or has come to. */
export async function claimed<T>(
  db: D1Database,
  what: string,
  clock: () => Date,
  work: (claim: Claim) => Promise<T>,
): Promise<T | "busy"> {
  const now = clock();
  let until = lapsesAfter(now);
  const taken = await db
    .prepare(
      `INSERT INTO hr_claims (claim, held_until) VALUES (?1, ?2)
       ON CONFLICT (claim) DO UPDATE SET held_until = excluded.held_until WHERE hr_claims.held_until <= ?3
       RETURNING claim`,
    )
    .bind(what, until, now.toISOString())
    .first();
  if (taken === null) return "busy";
  // Both are its own: the answer to a later one may have been lost, and the claim stand at either.
  let asked = until;
  const keep = async () => {
    const at = clock();
    asked = lapsesAfter(at);
    const kept = await db
      .prepare("UPDATE hr_claims SET held_until = ?3 WHERE claim = ?1 AND held_until = ?2 RETURNING claim")
      .bind(what, until, asked)
      .first();
    if (kept === null) throw new ClaimLost(what);
    until = asked;
    return () => clock().getTime() < at.getTime() + WRITES_MS;
  };
  try {
    return await work({ what, heldUntil: () => until, keep });
  } catch (error) {
    if (error instanceof ClaimLost) return "busy";
    throw error;
  } finally {
    await db
      .prepare("DELETE FROM hr_claims WHERE claim = ?1 AND held_until IN (?2, ?3)")
      .bind(what, until, asked)
      .run();
  }
}
