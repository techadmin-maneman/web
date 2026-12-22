// One pass of the Books sync (./books-sync.ts): what it carries, each record claimed before Books is asked, and a
// failure told to ops at once if refused, else once it has happened three times.

import type { GstRegistration } from "../../config/gst.ts";
import { failureReason, type Logger } from "../../log.ts";
import { isRefusal } from "../../providers/provider-error.ts";
import type { BooksProvider } from "../../providers/books/index.ts";
import { paymentsTab, type AlertOnce, type ResolveAlert } from "../platform/alerts.ts";
import type { BillAccounts } from "./books-bills.ts";
import type { SettlementAccounts } from "./books-settlements.ts";
import { refundedInPartWithNothingKept } from "../money/kept-charges.ts";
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
export interface FailedRecord {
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

/**
 * Keeps Books' refusal on the record, in Books' words, for the console to quote, or clears it given null; nothing where
 * no screen shows it.
 */
function keptRefusal(
  db: D1Database,
  record: Pick<FailedRecord, "kind" | "id">,
  said: string | null,
): D1PreparedStatement | null {
  switch (record.kind) {
    case "payment":
    case "apply":
    case "kept":
      return db
        .prepare("UPDATE payments SET books_refused = ?2 WHERE id = ?1 AND books_refused IS NOT ?2")
        .bind(record.id, said);
    case "bill":
      return db
        .prepare("UPDATE receipts SET books_refused = ?2 WHERE id = ?1 AND books_refused IS NOT ?2")
        .bind(record.id, said);
    case "credit":
      return db
        .prepare("UPDATE supplier_claims SET books_refused = ?2 WHERE id = ?1 AND books_refused IS NOT ?2")
        .bind(record.id, said);
    case "refund":
      return db
        .prepare("UPDATE refunds SET books_refused = ?2 WHERE id = ?1 AND books_refused IS NOT ?2")
        .bind(record.id, said);
    case "customer":
    case "customer_update":
    case "vendor":
    case "settlement":
      return null;
  }
}

/**
 * Tells ops a record did not reach Books: Books' refusal at once, any other failure on its third time. A refusal is
 * also kept on the record, in Books' words.
 */
export async function tellFailure(pass: Pass, record: FailedRecord, error: unknown): Promise<void> {
  if (isRefusal(error)) await keptRefusal(pass.db, record, error.said)?.run();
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

/** The records whose refusal is kept, by the kind their alert's key names. */
const KEPT_KINDS: ReadonlySet<string> = new Set(["payment", "apply", "kept", "refund", "bill", "credit"]);
const REFUSAL_KEY = /^books_([a-z_]+)_refused:(.+)$/;
const isKeptKind = (kind: string): kind is FailedRecord["kind"] => KEPT_KINDS.has(kind);

/**
 * Clears Books' refusal kept on a record once ops mark its alert done, as an apply refusal is never asked again, nor a
 * kept charge's once refunded in full; null for any other alert. A record Books refuses again keeps the new words.
 */
export function refusalHandled(db: D1Database, alertKey: string): D1PreparedStatement | null {
  const [, kind, id] = REFUSAL_KEY.exec(alertKey) ?? [];
  if (kind === undefined || id === undefined || !isKeptKind(kind)) return null;
  return keptRefusal(db, { kind, id }, null);
}

const SETTLED_KEY = /^books_(unapplied|no_client|refund_no_client):(.+)$/;

/**
 * Marks a payment settled in Books by hand, or a refund of one, once ops mark its alert done, so the Ledger no longer
 * says it waits on them and the sync never records it as well; null for any other alert. One left with nothing to be set against is not
 * settled by it: it still sits in Books as the client's credit.
 */
export function settledByHand(db: D1Database, alertKey: string, now: Date): D1PreparedStatement | null {
  const [, kind, id] = SETTLED_KEY.exec(alertKey) ?? [];
  if (id === undefined) return null;
  if (kind === "refund_no_client")
    return db.prepare("UPDATE refunds SET books_settled_at = ?2 WHERE id = ?1").bind(id, now.toISOString());
  const waits = kind === "no_client" ? "p.books_payment_id IS NULL" : refundedInPartWithNothingKept;
  return db
    .prepare(`UPDATE payments AS p SET books_settled_at = ?2 WHERE p.id = ?1 AND ${waits}`)
    .bind(id, now.toISOString());
}

/** Once a record goes through, whatever was told about it is over, and so is Books' refusal kept on it. */
export async function closeFailures(pass: Pass, record: FailedRecord): Promise<void> {
  await keptRefusal(pass.db, record, null)?.run();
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

/** The sync is done with a payment it left to ops, set against nothing, which the Ledger says even once they mark it done. */
export async function markUnapplied(pass: Pass, paymentId: string): Promise<void> {
  await pass.db
    .prepare("UPDATE payments SET books_applied_at = ?1, books_unapplied_at = ?1 WHERE id = ?2")
    .bind(pass.at, paymentId)
    .run();
}
