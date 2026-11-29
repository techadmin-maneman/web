// What we know of one client: how often they have been served, what they have
// bought, and when their piece falls due. Counted from the rows themselves at
// the moment someone looks, as the Tasks board and the day's money are
// (src/domain/ops/tasks.ts, src/domain/money/day-money.ts). There is no counts table and
// there is not going to be one: a tally kept anywhere could drift from the
// visits and payments behind it, and the client and ops read the same figures.
//
// One statement answers the whole record, so a client's page costs one D1 read
// however many visits they have had.
//
// A visit done is a completed appointment with a window, which is what
// `isFitted` and the client's own list of past visits already mean by one
// (src/domain/visits/client-visits.ts). A visit terminated did not happen and is
// counted nowhere.

import { indiaDate, monthOf } from "../../lib/india-time.ts";

/** When the piece now in wear falls due, and which piece it is. */
interface ReplacementDue {
  /** YYYY-MM-DD, as the piece's row holds it: the date ops order a piece against. */
  readonly on: string;
  /**
   * YYYY-MM, and all the client is ever told: the month a fit falls in is the
   * most we promise (ADR 0059).
   */
  readonly month: string;
  readonly piece_code: string;
}

interface ClientHistory {
  /** Every visit done, of whatever kind. */
  readonly visits: number;
  readonly services: number;
  readonly replacements: number;
  /**
   * India's date of the first fit, and null when none is recorded: a client
   * fitted before their visits were recorded here has no fit on record, and a
   * date would have to be invented for them.
   */
  readonly first_fit_on: string | null;
  /** India's date of the latest visit done; null before the first one. */
  readonly last_visit_on: string | null;
  /**
   * In paise: every payment Razorpay captured, less what it has since sent
   * back. A visit covered by a credit cost nothing and adds nothing.
   */
  readonly spend: number;
  /** Whether any payment in it carried GST: none does until a GSTIN is held, so nothing says "GST included". */
  readonly spend_has_gst: boolean;
  /** Null when no piece is in wear, which has no date rather than a distant one. */
  readonly replacement_due: ReplacementDue | null;
}

/** A visit that happened, as the client's own list of past visits counts one. */
const DONE = `person_id = ?1 AND deleted_at IS NULL AND status = 'completed'
  AND window_start IS NOT NULL AND window_end IS NOT NULL`;

/**
 * The whole record in one statement. The pieces still in wear drive the last
 * two figures: a piece that has failed has been replaced and falls due never.
 */
const HISTORY = `SELECT
  (SELECT COUNT(*) FROM appointments WHERE ${DONE}) AS visits,
  (SELECT COUNT(*) FROM appointments WHERE ${DONE} AND type = 'service') AS services,
  (SELECT COUNT(*) FROM appointments WHERE ${DONE} AND type = 'replacement') AS replacements,
  (SELECT MIN(window_start) FROM appointments WHERE ${DONE} AND type = 'first_fit') AS first_fit_at,
  (SELECT MAX(window_start) FROM appointments WHERE ${DONE}) AS last_visit_at,
  (SELECT COALESCE(SUM(amount - refunded_amount), 0) FROM payments
     WHERE person_id = ?1 AND captured_at IS NOT NULL) AS spend,
  EXISTS (SELECT 1 FROM payments
     WHERE person_id = ?1 AND captured_at IS NOT NULL AND gst_percent > 0) AS spend_has_gst,
  (SELECT MIN(replacement_due_at) FROM pieces
     WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL AND replaced_at IS NULL
       AND replacement_due_at IS NOT NULL) AS due_on,
  (SELECT piece_code FROM pieces
     WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL AND replaced_at IS NULL
       AND replacement_due_at IS NOT NULL
     ORDER BY replacement_due_at, piece_code LIMIT 1) AS due_piece`;

interface Row {
  visits: number;
  services: number;
  replacements: number;
  first_fit_at: string | null;
  last_visit_at: string | null;
  spend: number;
  spend_has_gst: number;
  due_on: string | null;
  due_piece: string | null;
}

const NOTHING: ClientHistory = {
  visits: 0,
  services: 0,
  replacements: 0,
  first_fit_on: null,
  last_visit_on: null,
  spend: 0,
  spend_has_gst: false,
  replacement_due: null,
};

const dateOf = (instant: string | null) => (instant === null ? null : indiaDate(new Date(instant)));

/**
 * The hair system the client wears, as its piece's base names it: the newest fitted of those still in wear. Null with
 * none in wear, or one whose base was never recorded.
 */
export async function hairSystemInWear(db: D1Database, personId: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT base FROM pieces
       WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL AND replaced_at IS NULL AND base IS NOT NULL
       ORDER BY fitted_at DESC, piece_code LIMIT 1`,
    )
    .bind(personId)
    .first<{ base: string }>();
  return row?.base ?? null;
}

/**
 * One client's history. The caller has already found the person and knows they
 * are not erased, as both the ops record and the client's own session do; this
 * reads by ID and joins nobody.
 */
export async function clientHistory(db: D1Database, personId: string): Promise<ClientHistory> {
  const row = await db.prepare(HISTORY).bind(personId).first<Row>();
  if (row === null) return NOTHING;
  return {
    visits: row.visits,
    services: row.services,
    replacements: row.replacements,
    first_fit_on: dateOf(row.first_fit_at),
    last_visit_on: dateOf(row.last_visit_at),
    spend: row.spend,
    spend_has_gst: row.spend_has_gst === 1,
    replacement_due:
      row.due_on === null || row.due_piece === null
        ? null
        : { on: row.due_on, month: monthOf(row.due_on), piece_code: row.due_piece },
  };
}
