// An advance on the fit as a demo's technician sees it on the visit's close (docs/decisions/0432-an-advance-on-the-fit.md):
// what one sent now would ask for, or where the client's newest stands, and texting an open one to the client again.

import { advanceQuoteOf } from "../money/advance-links.ts";
import { payLinkSentAgain, type SendNow } from "../money/pay-links.ts";

export const JOB_ADVANCE_STATES = ["not_sent", "sent", "paid", "closed", "no_system", "unpriced"] as const;

/**
 * not_sent and closed may send one, for the amount; sent is open and unpaid, its link to text again; paid is kept
 * for the fit; no_system and unpriced may not send one.
 */
export interface JobAdvance {
  readonly state: (typeof JOB_ADVANCE_STATES)[number];
  readonly hair_system: string | null;
  readonly price: number | null;
  readonly share_percent: number | null;
  readonly amount: number | null;
  readonly hours: number | null;
  readonly url: string | null;
}

interface NewestRow {
  id: string;
  hair_system: string;
  price: number;
  share_percent: number;
  amount: number;
  short_url: string | null;
  paid_at: string | null;
  refused_at: string | null;
  closes_at: string;
}

const NONE = { hair_system: null, price: null, share_percent: null, amount: null, hours: null, url: null };

/** The client's newest advance link, with its hair system's name now. */
const newestOf = (db: D1Database, personId: string) =>
  db
    .prepare(
      `SELECT a.id, COALESCE(s.name, a.tier) AS hair_system, a.price, a.share_percent, a.amount, a.short_url,
         a.paid_at, a.refused_at, a.closes_at
       FROM advance_links a LEFT JOIN services s ON s.kind = 'first_fit' AND s.tier = a.tier
       WHERE a.person_id = ?1 ORDER BY a.created_at DESC LIMIT 1`,
    )
    .bind(personId)
    .first<NewestRow>();

export async function jobAdvanceOf(db: D1Database, personId: string, now: Date): Promise<JobAdvance> {
  const [quote, newest] = await Promise.all([advanceQuoteOf(db, personId, now), newestOf(db, personId)]);
  if (quote.kind === "no_system" || quote.kind === "unpriced") return { state: quote.kind, ...NONE };
  if (quote.kind === "open") {
    const held = {
      hair_system: newest?.hair_system ?? null,
      price: newest?.price ?? null,
      share_percent: newest?.share_percent ?? null,
      amount: newest?.amount ?? null,
      hours: null,
    };
    if (newest?.paid_at !== null) return { state: "paid", ...held, url: null };
    return { state: "sent", ...held, url: newest.short_url };
  }
  const lapsed =
    newest !== null && newest.paid_at === null && newest.refused_at === null && newest.closes_at <= now.toISOString();
  return {
    state: lapsed ? "closed" : "not_sent",
    hair_system: quote.name ?? quote.tier,
    price: quote.price.amount,
    share_percent: quote.percent,
    amount: quote.amount,
    hours: quote.hours,
    url: null,
  };
}

/** The client's open advance texted to them again; false while none is open. */
export async function advanceSentAgain(
  db: D1Database,
  personId: string,
  now: Date,
  sendNow: SendNow,
): Promise<boolean> {
  const open = await db
    .prepare(
      `SELECT id FROM advance_links
       WHERE person_id = ?1 AND paid_at IS NULL AND refused_at IS NULL AND closes_at > ?2 AND short_url IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(personId, now.toISOString())
    .first<string>("id");
  return open !== null && payLinkSentAgain(db, { kind: "advance", id: open }, now, sendNow);
}
