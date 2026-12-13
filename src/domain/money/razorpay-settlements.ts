// Razorpay's settlements to the bank (docs/decisions/0261-razorpay-money-in-books.md): what Razorpay held for us, less
// its fee, paid out to the bank. Each processed one is kept as Razorpay's webhook tells of it, or as the hourly
// catch-up finds it among the last week's, so the Books pass can record its transfer and its fee (migration 0216).
// Razorpay takes its fee from each payment and names none on the payout itself, so the fee is read from its report of
// the payments in the payout (docs/decisions/0402-the-fee-read-from-the-payouts-payments.md).

import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { failureReason, type Logger } from "../../log.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import type { RazorpaySettlement, SettledLine } from "../../providers/payments/razorpay.ts";
import { DAY_MS } from "../../lib/durations.ts";
import type { AlertOnce } from "../platform/alerts.ts";

/** How far back the catch-up reads Razorpay's settlements: a week, past any webhook's retries. */
const SETTLEMENTS_READ_DAYS = 7;

/** How many payouts' fees one run reads at most. */
const FEES_PER_RUN = 5;

/** How many times, an hour apart, a fee is asked for before it is left to Finance: two days, as the report trails. */
const FEE_TRIES = 48;

/**
 * Keeps a settlement Razorpay has made, once, its fee still to be read; one not yet processed is not money in the bank,
 * and waits.
 */
export async function keepSettlement(db: D1Database, settlement: RazorpaySettlement, now: Date): Promise<boolean> {
  if (settlement.status !== "processed") return false;
  const kept = await db
    .prepare(
      `INSERT OR IGNORE INTO razorpay_settlements (id, amount, fees, tax, utr, settled_at, received_at)
       VALUES (?1, ?2, 0, 0, ?3, ?4, ?5)`,
    )
    .bind(
      settlement.id,
      settlement.amount,
      settlement.utr ?? null,
      new Date(settlement.created_at * 1000).toISOString(),
      now.toISOString(),
    )
    .run();
  return kept.meta.changes > 0;
}

/** Keeps the last week's settlements the webhook may have missed: how many were new. */
export async function catchUpSettlements(db: D1Database, payments: PaymentsProvider, now: Date): Promise<number> {
  const to = Math.floor(now.getTime() / 1000);
  const from = Math.floor((now.getTime() - SETTLEMENTS_READ_DAYS * DAY_MS) / 1000);
  let found = 0;
  for (const settlement of await payments.settlements(from, to)) {
    if (await keepSettlement(db, settlement, now)) found += 1;
  }
  return found;
}

interface UnreadFee {
  readonly id: string;
  readonly amount: number;
  readonly settled_at: string;
  readonly fee_tries: number;
}

interface FeeDeps {
  readonly payments: PaymentsProvider;
  readonly alertOnce: AlertOnce;
  readonly log: Logger;
}

const total = (lines: readonly SettledLine[], of: "credit" | "debit" | "fee" | "tax") =>
  lines.reduce((sum, line) => sum + line[of], 0);

/**
 * Reads the fee of each payout kept without one, the least asked for and then the newest first, from Razorpay's report
 * of its day: how many were read. A fee is kept only where the payout's lines come to what reached the bank, so a
 * report still being written, or one line short, is never booked; it is read again the next hour. One the report has
 * not given in two days is asked for no more, and Finance are told to record it.
 */
export async function readSettlementFees(
  db: D1Database,
  deps: FeeDeps,
  budget: CallBudget,
  now: Date,
): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT id, amount, settled_at, fee_tries FROM razorpay_settlements
       WHERE fee_read_at IS NULL AND fee_tries < ?2
       ORDER BY fee_tries, settled_at DESC LIMIT ?1`,
    )
    .bind(FEES_PER_RUN, FEE_TRIES)
    .all<UnreadFee>();
  let read = 0;
  for (const payout of results) {
    if (!budget.spend(1)) return read;
    try {
      await readFee(db, deps.payments, payout, now);
      read += 1;
    } catch (error) {
      const why = failureReason(error, 200);
      deps.log.warn("razorpay_fee_unread", { settlement_id: payout.id, error: why });
      if (payout.fee_tries + 1 === FEE_TRIES) {
        await deps.alertOnce({
          key: `payout_fee:${payout.id}`,
          message: ALERT_WORDS.payout_fee_unread({ payout: payout.id, amount: payout.amount, why }),
        });
      }
      await db.prepare("UPDATE razorpay_settlements SET fee_tries = fee_tries + 1 WHERE id = ?1").bind(payout.id).run();
    }
  }
  return read;
}

/** Keeps the payout's fee and the GST in it; throws where its lines do not come to what it paid. */
async function readFee(db: D1Database, payments: PaymentsProvider, payout: UnreadFee, now: Date): Promise<void> {
  const day = await payments.settledLines(indiaDate(new Date(payout.settled_at)));
  const lines = day.filter((line) => line.settlement_id === payout.id);
  const paid = total(lines, "credit") - total(lines, "debit");
  if (paid !== payout.amount) {
    throw new Error(`its ${String(lines.length)} line(s) come to ${String(paid)} of ${String(payout.amount)}`);
  }
  await db
    .prepare("UPDATE razorpay_settlements SET fees = ?2, tax = ?3, fee_read_at = ?4 WHERE id = ?1")
    .bind(payout.id, total(lines, "fee"), total(lines, "tax"), now.toISOString())
    .run();
}
