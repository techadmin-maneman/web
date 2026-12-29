// A discount code entered on a visit by the technician or ops, taken off it, and let go when the client declines
// the fit (./discount-code-uses.ts, docs/decisions/0108-discount-codes.md).

import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { OneVisitState } from "../../policy/one-visit.ts";
import { creditSpentOn } from "../visits/visit-facts.ts";
import {
  type EnteredBy,
  type GivenOnce,
  enteredAs,
  type Entered,
  codeOnVisit,
  checkDiscountCode,
  type ByOps,
  openVisit,
  useStatement,
  type Removed,
} from "./discount-code-uses.ts";
import type { Price } from "./price-book.ts";
import { visitPriceOf } from "../booking/client-prices.ts";
import { amountOff } from "../../policy/discount-codes.ts";
import { auditStatementIfWritten, type AuditEntry, auditStatementIfStamped } from "../platform/audit.ts";
import { termsOf } from "./discount-codes.ts";
import type { PutBack } from "../platform/put-back.ts";
import { typedForVisit } from "./requested-codes.ts";

// ---------------------------------------------------------------------------
// A visit: the technician's one visit, or any visit ops enter a code on
// ---------------------------------------------------------------------------
interface VisitRow {
  id: string;
  person_id: string;
  type: VisitType;
  tier: string | null;
  window_start: string;
  service_city: string | null;
  one_visit: OneVisitState | null;
  status: string;
  open: number;
  on_credit: number;
}

async function visitOf(db: D1Database, visitId: string): Promise<VisitRow | null> {
  return db
    .prepare(
      `SELECT a.id, a.person_id, a.type, a.tier, a.window_start, a.service_city, a.one_visit, a.status,
         (${openVisit("a.id")}) AS open,
         ${creditSpentOn("a.id")} AS on_credit
       FROM appointments a WHERE a.id = ?1 AND a.deleted_at IS NULL`,
    )
    .bind(visitId)
    .first<VisitRow>();
}

/** A visit cancelled or ended unfinished takes no code: nothing will be sold at it. */
const TAKES_A_CODE = new Set(["scheduled", "dispatched", "in_progress", "completed"]);
/** The visit's own price in the book on its day: its service's, or a one visit's product once chosen. */
async function priceOfVisit(db: D1Database, visit: VisitRow): Promise<Price | null> {
  if (visit.one_visit === "booked") return null;
  return visitPriceOf(db, {
    type: visit.type,
    tier: visit.tier ?? STANDARD_TIER,
    on: indiaDate(new Date(visit.window_start)),
    city: visit.service_city,
    personId: visit.person_id,
  });
}

/**
 * The technician, on a one visit before its payment link is made, or ops, on any visit not yet paid for, linked or
 * invoiced, enter a code on the visit. What it takes off is fixed now where the visit's price is known, and at the
 * payment link for a one visit whose product is still to be chosen. The code the client typed on /book for a one
 * visit is honoured as it stood when typed. Ops' entry is audited in the same batch.
 */
export async function enterOnVisit(
  db: D1Database,
  entry: {
    readonly visitId: string;
    readonly text: string;
    readonly by: EnteredBy;
    readonly requestId?: string;
    /** Staff putting back a code taken off: who had entered it. */
    readonly given?: GivenOnce;
  },
  now: Date,
): Promise<Entered> {
  const visit = await visitOf(db, entry.visitId);
  if (visit === null) return { kind: "not_found" };
  const { person_id: personId, type } = visit;
  if (visit.open !== 1 || !TAKES_A_CODE.has(visit.status)) return { kind: "price_settled" };
  if ((await codeOnVisit(db, visit.id)) !== null) return { kind: "already_discounted" };

  const typedAt = visit.one_visit === null ? null : await typedForVisit(db, visit.id, entry.text);
  const checked = await checkDiscountCode({
    db,
    text: entry.text,
    booking: { type, onCredit: visit.on_credit === 1, moves: false },
    personId,
    now,
    typedAt: typedAt ?? now,
  });
  if (!checked.ok) return { kind: "not_applicable", reason: checked.reason };

  const price = await priceOfVisit(db, visit);
  const use = {
    id: crypto.randomUUID(),
    codeId: checked.code.id,
    personId,
    holdId: null,
    visitId: visit.id,
    amountOff: price === null ? null : amountOff(termsOf(checked.code), price.amount_ex_gst),
    by: entry.by,
    given: entry.given,
    typedAt: typedAt ?? now,
  };
  const { by } = entry;
  const action = entry.given === undefined ? "discount_code.apply" : "discount_code.restore";
  const audit = by.kind === "ops" ? [visitAudit(action, by, entry, checked.code.code)] : [];
  await db.batch([
    useStatement(db, use, "open_visit", now),
    ...audit.map((each) => auditStatementIfWritten(db, each, now, { table: "discount_code_uses", id: use.id })),
    ...(entry.given === undefined ? [] : [addOnsUnder(db, use)]),
  ]);
  return enteredAs(db, use.id, checked.code.code);
}

/** The visit's add-ons priced under an earlier use of the same code, moved to this one: its one limit covers them all. */
const addOnsUnder = (db: D1Database, use: { readonly id: string; readonly codeId: string; readonly visitId: string }) =>
  db
    .prepare(
      `UPDATE appointment_add_ons SET code_use_id = ?1
       WHERE appointment_id = ?2 AND code_use_id IN (SELECT id FROM discount_code_uses WHERE code_id = ?3)
         AND EXISTS (SELECT 1 FROM discount_code_uses WHERE id = ?1)`,
    )
    .bind(use.id, use.visitId, use.codeId);

/**
 * Staff put back a code staff took off a visit. A use taken off is kept as it was written, so the code is entered again,
 * by the same checks, as given by whoever first gave it.
 */
export async function restoreOnVisit(
  db: D1Database,
  entry: { readonly visitId: string; readonly useId: string; readonly by: ByOps; readonly requestId: string },
  now: Date,
): Promise<PutBack> {
  const { visitId, by, requestId } = entry;
  const taken = await db
    .prepare(
      `SELECT c.code, u.given_by, u.given_by_id FROM discount_code_uses u JOIN discount_codes c ON c.id = u.code_id
       WHERE u.id = ?1 AND u.removed_by = 'ops' AND u.removed_at IS NOT NULL
         AND (u.appointment_id = ?2 OR u.hold_id IN (SELECT id FROM slot_holds WHERE appointment_id = ?2))`,
    )
    .bind(entry.useId, visitId)
    .first<GivenOnce & { code: string }>();
  if (taken === null) return "not_found";
  const { code: text, ...given } = taken;
  const isBack = async () => (await codeOnVisit(db, visitId))?.code === text;
  if (await isBack()) return "not_found";
  const entered = await enterOnVisit(db, { visitId, text, by, requestId, given }, now);
  if (entered.kind === "applied") return "restored";
  // Another may have put it back a moment before.
  return entered.kind === "not_found" || (await isBack()) ? "not_found" : "not_changeable";
}

/** Ops' entry for a code entered on a visit or taken off it: the visit's ID and the code, and nothing else. */
function visitAudit(
  action: "discount_code.apply" | "discount_code.remove" | "discount_code.restore",
  by: ByOps,
  entry: { readonly visitId: string; readonly requestId?: string },
  code: string,
): AuditEntry {
  return {
    surface: "ops",
    actor: by.actor,
    action,
    subject: { kind: "appointment", id: entry.visitId },
    requestId: entry.requestId ?? null,
    detail: { code },
  };
}

type TakenOff = Exclude<Removed, "removed" | "expired"> | { readonly use: string };

/** Takes the code off as `takeOffVisit` does, for the client, whom its use's ID is nothing to. */
export async function removeFromVisit(...given: Parameters<typeof takeOffVisit>): Promise<Exclude<Removed, "expired">> {
  const taken = await takeOffVisit(...given);
  return typeof taken === "string" ? taken : "removed";
}

/**
 * Ops take the code off a visit not yet paid for, linked or invoiced, audited; or the client, off a one visit whose
 * hair system they are approving before it is paid (./fit-approvals.ts). Its use is marked removed.
 */
export async function takeOffVisit(
  db: D1Database,
  entry: {
    readonly visitId: string;
    readonly by: ByOps | { readonly kind: "client"; readonly id: string };
    readonly requestId: string;
  },
  now: Date,
): Promise<TakenOff> {
  const visit = await visitOf(db, entry.visitId);
  if (visit === null) return "not_found";
  if (visit.open !== 1) return "price_settled";
  const code = await codeOnVisit(db, visit.id);
  if (code === null) return "none";
  const { by } = entry;
  const audit =
    by.kind === "ops"
      ? [
          auditStatementIfStamped(db, visitAudit("discount_code.remove", by, entry, code.code), now, {
            table: "discount_code_uses",
            column: "removed_at",
            id: code.useId,
          }),
        ]
      : [];
  const [taken] = await db.batch([
    db
      .prepare(
        `UPDATE discount_code_uses SET removed_at = ?2, removed_by = ?5, removed_by_id = ?3
         WHERE id = ?1 AND removed_at IS NULL AND ${openVisit("?4")}`,
      )
      .bind(code.useId, now.toISOString(), by.kind === "ops" ? by.actor.id : by.id, visit.id, by.kind),
    ...audit,
  ]);
  // Paid for, or taken off by another, since it was read.
  if (taken?.meta.changes === 0) return (await codeOnVisit(db, visit.id)) === null ? "none" : "price_settled";
  return { use: code.useId };
}

/**
 * The code on a one visit the client decided against, taken off by the system: nothing was sold, so the code is the
 * client's to use again, and counts against its limits no more.
 */
export function releaseDeclined(db: D1Database, visitId: string, now: Date): D1PreparedStatement[] {
  const removed = "removed_at = ?2, removed_by = 'system', removed_by_id = 'declined'";
  return [
    db
      .prepare(`UPDATE discount_code_uses SET ${removed} WHERE appointment_id = ?1 AND removed_at IS NULL`)
      .bind(visitId, now.toISOString()),
    db
      .prepare(
        `UPDATE discount_code_uses SET ${removed}
         WHERE hold_id IN (SELECT h.id FROM slot_holds h WHERE h.appointment_id = ?1) AND removed_at IS NULL`,
      )
      .bind(visitId, now.toISOString()),
  ];
}
