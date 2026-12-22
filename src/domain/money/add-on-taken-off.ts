// An add-on the technician takes off their visit under way (docs/decisions/0431-add-ons.md): it stops standing, and
// its money goes back by itself. A link not yet paid closes, at Razorpay too; one paid is refunded in full; one booked
// and paid with the visit gives back its own part of that payment. Each refund carries a receipt of its own, so a tap
// sent again gives nothing back twice (docs/decisions/0100-a-refund-is-made-once.md); one Razorpay refuses, or will
// not say it made, is left to ops, told once.

import { exGst } from "../../config/gst.ts";
import { PAYMENT_TAKEN, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { sha256Hex } from "../../lib/hash.ts";
import { payAtVisitLess } from "../booking/add-ons.ts";
import { VISIT_UNDER_WAY } from "../booking/add-ons-on-the-day.ts";
import type { Asked } from "../booking/demo-to-service.ts";
import { fitOrderLetGo } from "./fit-approvals.ts";
import { cancelAtRazorpay, type ClosingDeps } from "./payment-link-close.ts";
import { addOnsPaid, giveBack, giveBackLink, TAKEN_COLUMNS, type Taken } from "./add-on-refunds.ts";
import { refundReceipt } from "./refunds.ts";

interface StandingRow {
  person_id: string;
  type: VisitType;
  name: string;
  added_from: "booking" | "visit";
  amount: number;
  amount_ex_gst: number;
  gst_percent: number;
  removed_at: string | null;
  /** How many add-ons booked with the visit still stand. */
  booked_standing: number;
  window_start: string;
  service_city: string | null;
  tier: string | null;
  one_visit: string | null;
  /** The hair system the client chose to be fitted with, on a consultation and fit; null on any other visit. */
  fit_tier: string | null;
}

/** In SQL, how many add-ons booked with the visit ?1 still stand. */
const BOOKED_STANDING = `(SELECT COUNT(*) FROM appointment_add_ons b
  WHERE b.appointment_id = ?1 AND b.added_from = 'booking' AND b.removed_at IS NULL)`;

/** The add-on on this technician's visit under way, standing or taken off; null for none. */
function addOnOnVisit(db: D1Database, asked: Asked & { readonly code: string }): Promise<StandingRow | null> {
  return db
    .prepare(
      `SELECT a.person_id, a.type, o.name, d.added_from, d.amount, d.amount_ex_gst, d.gst_percent, d.removed_at,
              a.window_start, a.service_city, a.tier, a.one_visit, ${BOOKED_STANDING} AS booked_standing,
              CASE WHEN a.one_visit IS NOT NULL
                THEN (SELECT f.tier FROM fit_approvals f WHERE f.appointment_id = a.id) END AS fit_tier
       FROM appointment_add_ons d
       JOIN appointments a ON a.id = d.appointment_id
       JOIN add_ons o ON o.code = d.add_on
       WHERE d.appointment_id = ?1 AND d.add_on = ?2 AND a.technician_id = ?3 AND ${VISIT_UNDER_WAY}`,
    )
    .bind(asked.jobId, asked.code, asked.technicianId)
    .first<StandingRow>();
}

/** The visit's own payment, which a booked add-on was paid with: never an add-on's link, nor a late fee. */
function paidWithVisit(db: D1Database, appointmentId: string): Promise<Taken | null> {
  return db
    .prepare(
      `SELECT ${TAKEN_COLUMNS} FROM payments p
       WHERE p.appointment_id = ?1 AND ${visitOwnPayment("p")} AND ${statusIn("p.status", PAYMENT_TAKEN)}
       ORDER BY p.created_at LIMIT 1`,
    )
    .bind(appointmentId)
    .first<Taken>();
}

/**
 * What a booked add-on was paid for with the visit, as its Books line has it (./add-on-refunds.ts): on a consultation
 * and fit, at its price on the visit's day for the hair system the client chose.
 */
async function paidForBooked(db: D1Database, appointmentId: string, code: string, row: StandingRow): Promise<number> {
  const tier = row.one_visit === null ? row.tier : row.fit_tier;
  const visit = { ...row, id: appointmentId, tier };
  return (await addOnsPaid(db, visit, code)).find((addOn) => addOn.code === code)?.amount ?? 0;
}

/**
 * An add-on's link paid after the add-on was taken off, as one Razorpay would not close, or paid as it closed: what was
 * paid goes back in full. Nothing for any other link. True where the link was paid.
 */
export async function refundIfTakenOff(
  db: D1Database,
  deps: ClosingDeps,
  linkId: string | null,
  now: Date,
): Promise<boolean> {
  if (linkId === null) return false;
  const paid = await db
    .prepare(
      `SELECT l.add_on_appointment_id AS appointment_id, l.razorpay_payment_id, a.person_id, o.name FROM payment_links l
       JOIN appointment_add_ons d ON d.appointment_id = l.add_on_appointment_id AND d.add_on = l.add_on
       JOIN appointments a ON a.id = l.add_on_appointment_id
       JOIN add_ons o ON o.code = l.add_on
       WHERE l.id = ?1 AND l.paid_at IS NOT NULL AND l.razorpay_payment_id IS NOT NULL AND d.removed_at IS NOT NULL`,
    )
    .bind(linkId)
    .first<{ appointment_id: string; razorpay_payment_id: string; person_id: string; name: string }>();
  if (paid === null) return false;
  const { appointment_id: appointmentId, person_id: personId } = paid;
  const what = `${paid.name.toLowerCase()} at visit ${appointmentId}`;
  await giveBackLink(db, deps, { razorpayPaymentId: paid.razorpay_payment_id, appointmentId, personId, what }, now);
  return true;
}

/**
 * The add-on taken off the visit, once: asked again, as a tap after the phone stopped waiting for the first, it is
 * answered as taken off, and what it gives back is asked for again, each refund under its own receipt, as the first may
 * have stopped before it. Its link closes where unpaid; what was paid for it goes back in full. Its minutes stay on the
 * visit. False where it is not on this technician's visit under way.
 */
export async function takeOffAddOn(
  db: D1Database,
  deps: ClosingDeps,
  asked: Asked & { readonly code: string },
): Promise<boolean> {
  const row = await addOnOnVisit(db, asked);
  if (row === null) return false;
  const { jobId: appointmentId, code, now } = asked;
  // A booked add-on on a visit paid at the visit and not yet paid: what is asked for there drops by what it came to.
  const unpaidPart = row.added_from === "booking" ? await paidForBooked(db, appointmentId, code, row) : 0;
  if (row.removed_at === null && !(await takenOff(db, asked, row, unpaidPart))) {
    const again = await addOnOnVisit(db, asked);
    // The visit closed meanwhile, and the add-on stands.
    if (again === null) return false;
    // Another tap took it off between the read and the write, and that one gives back what is owed.
    if (again.removed_at !== null) return true;
    // Another add-on went meanwhile, which changes what this one came to; each go has one fewer left to wait on.
    return again.booked_standing < row.booked_standing && takeOffAddOn(db, deps, asked);
  }
  const what = `${row.name.toLowerCase()} at visit ${appointmentId}`;
  const personId = row.person_id;
  // Its link read after the write: one paid since the first read goes back here, one paid later as its payment lands.
  const link = await db
    .prepare(
      `SELECT id, razorpay_link_id,
         cancelled_at IS NOT NULL AND razorpay_cancelled_at IS NULL AND paid_at IS NULL AS closing
       FROM payment_links WHERE add_on_appointment_id = ?1 AND add_on = ?2`,
    )
    .bind(appointmentId, code)
    .first<{ id: string; razorpay_link_id: string | null; closing: number }>();
  // Closed here and not yet at Razorpay; one still being made is closed as it lands (keepLink, ./payment-links.ts).
  const razorpayLinkId = link?.closing === 1 ? link.razorpay_link_id : null;
  if (razorpayLinkId !== null) await cancelAtRazorpay(db, deps, { appointmentId, personId, razorpayLinkId }, now);
  if (await refundIfTakenOff(db, deps, link?.id ?? null, now)) return true;
  if (row.added_from !== "booking" || row.amount === 0) return true;
  const payment = await paidWithVisit(db, appointmentId);
  if (payment === null) return true;
  const key = (await sha256Hex(`${appointmentId}:${code}`)).slice(0, 36);
  const receipt = refundReceipt({ kind: "add_on", key });
  const amount = unpaidPart;
  await giveBack(db, deps, { payment, amount, receipt, appointmentId, personId, what }, now);
  return true;
}

/**
 * The add-on taken off by this take-off, its unpaid link closed with it, and what is asked at a visit paid at the visit
 * lowered by `unpaidPart`. False where nothing was taken off now, as where another booked with the visit went since
 * `row` was read, which `unpaidPart` was worked out from.
 */
async function takenOff(
  db: D1Database,
  asked: Asked & { readonly code: string },
  row: StandingRow,
  unpaidPart: number,
): Promise<boolean> {
  const { jobId: appointmentId, code } = asked;
  const at = asked.now.toISOString();
  // Names this take-off, so only the one that took it off lowers what is asked at the visit, however close two come.
  const removalId = crypto.randomUUID();
  // Each is marked after the last one taken off, as what one gives back turns on their order (./add-on-refunds.ts).
  const [taken] = await db.batch([
    db
      .prepare(
        `UPDATE appointment_add_ons SET removal_id = ?5, removed_at = MAX(?3, COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ',
           (SELECT MAX(o.removed_at) FROM appointment_add_ons o WHERE o.appointment_id = ?1), '+0.001 seconds'), ''))
         WHERE appointment_id = ?1 AND add_on = ?2 AND removed_at IS NULL
           AND (added_from <> 'booking' OR ${BOOKED_STANDING} = ?6)
           AND EXISTS (SELECT 1 FROM appointments a WHERE a.id = ?1 AND a.technician_id = ?4 AND ${VISIT_UNDER_WAY})
         RETURNING add_on`,
      )
      .bind(appointmentId, code, at, asked.technicianId, removalId, row.booked_standing),
    db
      .prepare(
        `UPDATE payment_links SET cancelled_at = ?3, updated_at = ?3
         WHERE add_on_appointment_id = ?1 AND add_on = ?2 AND paid_at IS NULL AND cancelled_at IS NULL
           AND EXISTS (SELECT 1 FROM appointment_add_ons
                       WHERE appointment_id = ?1 AND add_on = ?2 AND removal_id = ?4)`,
      )
      .bind(appointmentId, code, at, removalId),
    payAtVisitLess(db, {
      ...{ visitId: appointmentId, code, at, removalId },
      part: { amount: unpaidPart, amount_ex_gst: exGst(unpaidPart, row.gst_percent), gst_percent: row.gst_percent },
    }),
    // A one visit's order made for the fit with it: the client's next pay makes one without it.
    ...(row.added_from === "booking" && row.one_visit !== null
      ? [fitOrderLetGo(db, { visitId: appointmentId, removalId, at })]
      : []),
  ]);
  return (taken?.results.length ?? 0) > 0;
}
