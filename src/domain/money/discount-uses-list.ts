// Every use of every discount code, newest first, for Discount codes' Every use (docs/decisions/0338-every-use.md): the
// day, the code, the client and the visit it stands on, what it took off, and who applied it. A use taken off again is
// left out. Each is kept to its client's city, as the reader's reach allows.

import { idWithinReach } from "../clients/places.ts";

/** How many uses a page holds. */
export const USES_PAGE = 50;

export interface UseRow {
  readonly id: string;
  readonly at: string;
  readonly code: string;
  readonly personId: string;
  readonly client: string | null;
  /** The visit's kind; null for a booking not yet made into a visit. */
  readonly visit: string | null;
  /** What it took off, in paise; null until the visit is priced. */
  readonly amountOff: number | null;
  readonly givenBy: "client" | "technician" | "ops";
  readonly givenById: string;
}

export interface UsesAsked {
  /** A client's name or a code, any part of either. */
  readonly search: string;
  readonly code: string | null;
  /** "2026-11": the month the use was made in. */
  readonly month: string | null;
  /** The cities the reader reaches, as `reachBinding` gives them; null for everywhere. */
  readonly reach: string | null;
  /** The last use of the page before, as "at|id". */
  readonly before: { readonly at: string; readonly id: string } | null;
}

type Row = {
  id: string;
  created_at: string;
  code: string;
  person_id: string;
  name: string | null;
  type: string | null;
  amount_off: number | null;
  given_by: string;
  given_by_id: string;
};

const GIVERS = ["client", "technician", "ops"] as const;
const giverOf = (value: string): UseRow["givenBy"] => GIVERS.find((each) => each === value) ?? "ops";

/** A page of uses, and where the next begins; null at the end. */
export async function codeUses(
  db: D1Database,
  asked: UsesAsked,
): Promise<{ readonly uses: UseRow[]; readonly nextBefore: string | null }> {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.created_at, c.code, u.person_id, p.name, a.type, u.amount_off, u.given_by, u.given_by_id
       FROM discount_code_uses u
       JOIN discount_codes c ON c.id = u.code_id
       LEFT JOIN people p ON p.id = u.person_id
       LEFT JOIN appointments a ON a.id = u.appointment_id
       WHERE u.removed_at IS NULL
         AND (?1 = '' OR instr(lower(coalesce(p.name, '')), lower(?1)) > 0 OR instr(lower(c.code), lower(?1)) > 0)
         AND (?2 IS NULL OR c.code = ?2)
         AND (?3 IS NULL OR substr(u.created_at, 1, 7) = ?3)
         AND ${idWithinReach("client", "u.person_id", "?4")}
         AND (?5 IS NULL OR u.created_at < ?5 OR (u.created_at = ?5 AND u.id < ?6))
       ORDER BY u.created_at DESC, u.id DESC
       LIMIT ?7`,
    )
    .bind(
      asked.search.trim(),
      asked.code,
      asked.month,
      asked.reach,
      asked.before?.at ?? null,
      asked.before?.id ?? null,
      USES_PAGE + 1,
    )
    .all<Row>();
  const page = results.slice(0, USES_PAGE);
  const last = page.at(-1);
  return {
    uses: page.map((row) => ({
      id: row.id,
      at: row.created_at,
      code: row.code,
      personId: row.person_id,
      client: row.name,
      visit: row.type,
      amountOff: row.amount_off,
      givenBy: giverOf(row.given_by),
      givenById: row.given_by_id,
    })),
    nextBefore: results.length > USES_PAGE && last !== undefined ? `${last.created_at}|${last.id}` : null,
  };
}
