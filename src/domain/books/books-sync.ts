// Payments and refunds written to Zoho Books, so Books issues their receipts
// (docs/decisions/0044-payments-mirror.md, "Receipts in Books"). It runs on the
// cron, not in the payment's path: Books is never on the way to a
// booking.
//
// Each pass does a little of each of these, oldest first:
//   - makes the Books customer of each client with money or a finished visit to
//     record (src/domain/books/books-customers.ts);
//   - writes a client's new number or address to their customer;
//   - records each captured payment whose client Books has, once, with what it
//     was for, which the receipt prints as its description of supply;
//   - applies a visit's payment to its invoice, once Books has sent it, and tells
//     ops of any part the invoice did not owe;
//   - invoices money kept, which no visit's invoice will be set against: what a
//     late cancel or replacement kept, a no-show's charge, and a late fee, the
//     payment set against that invoice (src/domain/books/books-kept.ts);
//   - records each processed refund of a recorded payment, from the account
//     Razorpay holds our money in, when that account is set;
//   - records each settlement Razorpay paid out, in production, as a transfer
//     to the bank and its fee as an expense (./books-settlements.ts);
//   - makes each receipt against a purchase order a bill of its supplier's
//     vendor, once both bill accounts are set (./books-bills.ts), then each
//     claim credited a vendor credit beside its bill (./books-credits.ts).
//
// Each record is claimed before Books is asked, so a run that overlaps the one
// before it leaves the records that one is on. A payment or a refund is also
// looked for in Books by our reference before it is recorded, so a try whose
// answer never came is not recorded a second time.
//
// Each record is handled on its own (docs/decisions/0067-alerts-and-silent-failures.md).
// One found not ready, or that fails, waits an hour before Books is asked again,
// as Books allows a few thousand calls a day, and the pass carries on with the
// rest. A refusal is told to ops at once; any other failure once it has
// happened three times. Each record is paid for from the cron run's outside
// calls first, and the pass stops when they are spent.
//
// The pass, with its claims and its failures, is ./books-pass.ts; the customers are ./books-sync-customers.ts, and
// the payments and refunds ./books-sync-payments.ts.

import type { CallBudget } from "../../lib/call-budget.ts";
import { type Logger } from "../../log.ts";
import { claimsToCredit, creditClaim } from "./books-credits.ts";
import { leaveLeftOff, ordersLeftOff } from "./books-custom-orders.ts";
import { addVendor, billReceipt, receiptsToBill, vendorsToAdd, type BillAccounts } from "./books-bills.ts";
import { CALLS_PER_KEPT, invoiceKept, keptMoney, keptSinceRefunded } from "./books-kept.ts";
import { tellOlderAddOnRefunds } from "../money/older-add-on-refunds.ts";
import { PER_PASS, RECHECK_AFTER_MS } from "./vendor-pass.ts";
import type { BooksSyncDeps, BooksSyncOptions, Pass } from "./books-pass.ts";
import { customersToAdd, addCustomer, customersToUpdate, updateCustomer } from "./books-sync-customers.ts";
import {
  paymentsToRecord,
  recordPayment,
  tellPaymentsWithNoClient,
  tellRefundsWithNoClient,
  paymentsToApply,
  applyPayment,
  refundsToRecord,
  recordRefund,
} from "./books-sync-payments.ts";
import { CALLS_PER_SETTLEMENT, recordSettlement, settlementsToRecord } from "./books-settlements.ts";

/** Outside calls one record may cost: Books' look for it, Books' record, and the alert it may send. */
export const CALLS_PER_RECORD = 3;

/** Outside calls one payment set against its invoice may cost: both looked at, the setting, and the alert it may send. */
const CALLS_PER_APPLY = 4;
/** Outside calls one customer may cost: Books' write, and the alert it may send. */
export const CALLS_PER_CUSTOMER = 2;

export type BooksSyncSummary = {
  customers: number;
  customersUpdated: number;
  recorded: number;
  applied: number;
  /** Charges kept whose own invoice Books now has, the payment set against it. */
  kept: number;
  refunded: number;
  /** Razorpay's settlements whose transfer and fee Books now has. */
  settled: number;
  vendors: number;
  bills: number;
  credits: number;
};

/**
 * Each supplier with a receipt to bill made a vendor, then each receipt a bill, then each claim credited a vendor
 * credit. False where the calls ran out.
 */
async function bill(
  pass: Pass,
  accounts: BillAccounts,
  budget: CallBudget,
  summary: BooksSyncSummary,
): Promise<boolean> {
  for (const supplierId of await vendorsToAdd(pass)) {
    if (!budget.spend(CALLS_PER_CUSTOMER)) return false;
    if (await addVendor(pass, supplierId)) summary.vendors += 1;
  }
  for (const receiptId of await receiptsToBill(pass)) {
    if (!budget.spend(CALLS_PER_RECORD)) return false;
    if (await billReceipt(pass, receiptId, accounts)) summary.bills += 1;
  }
  for (const claimId of await claimsToCredit(pass)) {
    if (!budget.spend(CALLS_PER_RECORD)) return false;
    if (await creditClaim(pass, claimId, accounts)) summary.credits += 1;
  }
  return true;
}

export async function syncBooks({
  db,
  deps,
  options,
  now,
  log,
  budget,
}: {
  db: D1Database;
  deps: BooksSyncDeps;
  options: BooksSyncOptions;
  now: Date;
  log: Logger;
  budget: CallBudget;
}): Promise<BooksSyncSummary> {
  const pass: Pass = {
    db,
    deps,
    options,
    log,
    at: now.toISOString(),
    recheck: new Date(now.getTime() - RECHECK_AFTER_MS).toISOString(),
    label: options.labelAsTest ? "Staging test: " : "",
  };
  const summary: BooksSyncSummary = {
    customers: 0,
    customersUpdated: 0,
    recorded: 0,
    applied: 0,
    kept: 0,
    refunded: 0,
    settled: 0,
    vendors: 0,
    bills: 0,
    credits: 0,
  };

  for (const personId of await customersToAdd(pass)) {
    if (!budget.spend(CALLS_PER_CUSTOMER)) return summary;
    if (await addCustomer(pass, personId)) summary.customers += 1;
  }
  for (const personId of await customersToUpdate(pass)) {
    if (!budget.spend(CALLS_PER_CUSTOMER)) return summary;
    if (await updateCustomer(pass, personId)) summary.customersUpdated += 1;
  }
  for (const payment of await paymentsToRecord(pass)) {
    if (!budget.spend(CALLS_PER_RECORD)) return summary;
    if (await recordPayment(pass, payment)) summary.recorded += 1;
  }
  await tellPaymentsWithNoClient(pass);
  await tellRefundsWithNoClient(pass);
  await tellOlderAddOnRefunds(db, PER_PASS);
  for (const payment of await paymentsToApply(pass)) {
    if (!budget.spend(CALLS_PER_APPLY)) return summary;
    if (await applyPayment(pass, payment)) summary.applied += 1;
  }
  for (const payment of await ordersLeftOff(pass)) {
    if (!budget.spend(CALLS_PER_RECORD)) return summary;
    await leaveLeftOff(pass, payment);
  }
  for (const kept of await keptMoney(pass)) {
    if (!budget.spend(CALLS_PER_KEPT)) return summary;
    if (await invoiceKept(pass, kept)) summary.kept += 1;
  }
  for (const paymentId of await keptSinceRefunded(db)) await deps.resolveAlert(`books_unapplied:${paymentId}`);
  if (options.billAccounts !== null && !(await bill(pass, options.billAccounts, budget, summary))) return summary;
  if (options.refundAccountId === null) return summary;
  const accounts = { razorpay: options.refundAccountId, bank: options.settlementAccounts?.bank ?? null };
  for (const refund of await refundsToRecord(pass, accounts)) {
    if (!budget.spend(CALLS_PER_RECORD)) return summary;
    if (await recordRefund(pass, refund)) summary.refunded += 1;
  }
  if (options.settlementAccounts === null) return summary;
  for (const settlement of await settlementsToRecord(pass)) {
    if (!budget.spend(CALLS_PER_SETTLEMENT)) return summary;
    if (await recordSettlement(pass, settlement, options.settlementAccounts)) summary.settled += 1;
  }
  return summary;
}
