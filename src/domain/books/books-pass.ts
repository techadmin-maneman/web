// One pass of the Books sync (./books-sync.ts): what it carries, each record claimed before Books is asked, and a
// failure told to ops at once if refused, else once it has happened three times.

import type { GstRegistration } from "../../config/gst.ts";
import { failureReason, type Logger } from "../../log.ts";
import { isRefusal } from "../../providers/provider-error.ts";
import type { BooksProvider } from "../../providers/books/index.ts";
import { paymentsTab, type AlertOnce, type ResolveAlert } from "../platform/alerts.ts";
import type { BillAccounts } from "./books-bills.ts";
import type { SettlementAccounts } from "./books-settlements.ts";
import { tellFailure as tellPassFailure, FAILURES_BEFORE_ALERT } from "./vendor-pass.ts";

export interface BooksSyncOptions {
  readonly refundAccountId: string | null;
  /** Where Razorpay's settlements post; null until the bank's and the fee's accounts are set, when none is recorded. */
  readonly settlementAccounts: SettlementAccounts | null;
  /** Where a receipt's bill posts; null until both accounts are set, when no bill is made. */
  readonly billAccounts: BillAccounts | null;
  readonly labelAsTest: boolean;
  readonly gst: GstRegistration;
}

export interface BooksSyncDeps {
  readonly books: BooksProvider;
  readonly alertOnce: AlertOnce;
  readonly resolveAlert: ResolveAlert;
}

const describe = (error: unknown): string => failureReason(error, 200);
export interface Pass {
  readonly db: D1Database;
  readonly deps: BooksSyncDeps;
  readonly options: BooksSyncOptions;
  readonly log: Logger;
  /** Now, as stored. */
  readonly at: string;
  /** A record last tried before this is tried again. */
  readonly recheck: string;
  readonly label: string;
}

// ---------------------------------------------------------------------------
// What every step shares
// ---------------------------------------------------------------------------
/** A record Books failed on, in the words its alert uses. */
interface FailedRecord {
  readonly kind:
    | "customer"
    | "customer_update"
    | "payment"
    | "apply"
    | "refund"
    | "vendor"
    | "bill"
    | "credit"
    | "settlement"
    | "kept";
  readonly id: string;
  /** The client it is about; null for a supplier's vendor or a receipt's bill. */
  readonly personId: string | null;
  /** "payment <id> (Razorpay <id>)", or what Books was asked to do with it. */
  readonly what: string;
  /** What happens next, or what ops must do. */
  readonly then: string;
}

/** The field of the log line that names the record. */
const ID_FIELDS: Readonly<Record<FailedRecord["kind"], string>> = {
  customer: "person_id",
  customer_update: "person_id",
  payment: "payment_id",
  apply: "payment_id",
  refund: "refund_id",
  vendor: "supplier_id",
  bill: "receipt_id",
  credit: "claim_id",
  settlement: "settlement_id",
  kept: "payment_id",
};

/**
 * Where ops act on it: the client's page for their customer in Books, their Payments tab for their money; Settings,
 * Suppliers for a vendor, and Purchasing for a bill.
 */
function linkOf(record: FailedRecord): string {
  if (record.kind === "vendor") return "/settings/suppliers";
  // Razorpay's payout to the bank is the business's money, on Payments.
  if (record.kind === "settlement") return "/payments";
  if (record.kind === "bill" || record.kind === "credit" || record.personId === null) return "/purchasing";
  const aboutTheCustomer = record.kind === "customer" || record.kind === "customer_update";
  return aboutTheCustomer ? `/clients/${record.personId}` : paymentsTab(record.personId);
}

const ON_PAYMENT = {
  keep: "UPDATE payments SET books_refused = ?2 WHERE id = ?1",
  clear: "UPDATE payments SET books_refused = NULL WHERE id = ?1 AND books_refused IS NOT NULL",
};

/** Where Books' refusal of the record is kept, for the console to quote; null where nothing shows it. */
const REFUSAL_KEPT: Readonly<Record<FailedRecord["kind"], { readonly keep: string; readonly clear: string } | null>> = {
  customer: null,
  customer_update: null,
  payment: ON_PAYMENT,
  apply: ON_PAYMENT,
  refund: null,
  vendor: null,
  bill: {
    keep: "UPDATE receipts SET books_refused = ?2 WHERE id = ?1",
    clear: "UPDATE receipts SET books_refused = NULL WHERE id = ?1 AND books_refused IS NOT NULL",
  },
  credit: {
    keep: "UPDATE supplier_claims SET books_refused = ?2 WHERE id = ?1",
    clear: "UPDATE supplier_claims SET books_refused = NULL WHERE id = ?1 AND books_refused IS NOT NULL",
  },
  settlement: null,
  kept: ON_PAYMENT,
};

/**
 * Tells ops a record did not reach Books: Books' refusal at once, any other failure on its third time. A refusal is
 * also kept on the record, in Books' words.
 */
export async function tellFailure(pass: Pass, record: FailedRecord, error: unknown): Promise<void> {
  const kept = REFUSAL_KEPT[record.kind];
  if (kept !== null && isRefusal(error)) await pass.db.prepare(kept.keep).bind(record.id, error.said).run();
  await tellPassFailure(
    pass,
    {
      event: `books_${record.kind}`,
      id: record.id,
      idField: ID_FIELDS[record.kind],
      link: linkOf(record),
      // Books' own words; its status and code go to the log.
      refused: (said) => `Books refused ${record.what}, saying "${said}". ${record.then}`,
      failed: (failure) =>
        `Books has failed ${String(FAILURES_BEFORE_ALERT)} times on ${record.what}: ${describe(failure)}. ${record.then}`,
    },
    error,
  );
}

/** Once a record goes through, whatever was told about it is over, and so is Books' refusal kept on it. */
export async function closeFailures(pass: Pass, record: FailedRecord): Promise<void> {
  const kept = REFUSAL_KEPT[record.kind];
  if (kept !== null) await pass.db.prepare(kept.clear).bind(record.id).run();
  await pass.deps.resolveAlert(`books_${record.kind}_refused:${record.id}`);
  await pass.deps.resolveAlert(`books_${record.kind}_failed:${record.id}`);
}

/**
 * Takes the payment for this pass, marking it tried now, so an overlapping run leaves it and a failure waits an hour;
 * false where another run took it first, or has recorded it since. It keeps the customer it is recorded under, which a
 * later try, and its invoice, go to even once its client is another record (docs/decisions/0397-merging-two-clients.md).
 */
export async function claimToRecord(
  pass: Pass,
  payment: { readonly id: string; readonly books_customer_id: string },
): Promise<boolean> {
  const claimed = await pass.db
    .prepare(
      `UPDATE payments SET books_checked_at = ?1, books_customer_id = COALESCE(books_customer_id, ?4)
       WHERE id = ?2 AND books_payment_id IS NULL AND (books_checked_at IS NULL OR books_checked_at < ?3)
       RETURNING id`,
    )
    .bind(pass.at, payment.id, pass.recheck, payment.books_customer_id)
    .first();
  return claimed !== null;
}

/** As claimToRecord, for setting the payment against its invoice. */
export async function claimToApply(pass: Pass, paymentId: string): Promise<boolean> {
  const claimed = await pass.db
    .prepare(
      `UPDATE payments SET books_checked_at = ?1
       WHERE id = ?2 AND books_applied_at IS NULL AND (books_checked_at IS NULL OR books_checked_at < ?3)
       RETURNING id`,
    )
    .bind(pass.at, paymentId, pass.recheck)
    .first();
  return claimed !== null;
}

export async function markApplied(pass: Pass, paymentId: string): Promise<void> {
  await pass.db.prepare("UPDATE payments SET books_applied_at = ?1 WHERE id = ?2").bind(pass.at, paymentId).run();
}
