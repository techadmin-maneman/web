// An add-on the technician takes off their visit under way (docs/decisions/0431-add-ons.md): it stops standing, and
// its money goes back by itself. A link not yet paid closes, at Razorpay too; one paid is refunded in full; one booked
// and paid with the visit gives back its own part of that payment. Each is owed once ever, written as the add-on comes
// off, so a tap sent again gives nothing back twice, and one the tap could not send is sent by the cron's
// cancel_refunds job (./refunds-owed.ts).

import { exGst } from "../../config/gst.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { sha256Hex } from "../../lib/hash.ts";
import { payAtVisitLess } from "../booking/add-ons.ts";
import { VISIT_UNDER_WAY } from "../booking/add-ons-on-the-day.ts";
import type { Asked } from "../booking/demo-to-service.ts";
import { fitOrderLetGo } from "./fit-approvals.ts";
import { cancelAtRazorpay, type ClosingDeps } from "./payment-link-close.ts";
import { addOnsPaid, oweLinksPaid, owePartOfVisit } from "./add-on-refunds.ts";
import { refundReceipt } from "./refunds.ts";
import { settleOwedOf } from "./refunds-owed.ts";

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
      `SELECT l.add_on_appointment_id AS appointment_id, l.add_on FROM payment_links l
       JOIN appointment_add_ons d ON d.appointment_id = l.add_on_appointment_id AND d.add_on = l.add_on
       WHERE l.id = ?1 AND l.paid_at IS NOT NULL AND l.razorpay_payment_id IS NOT NULL AND d.removed_at IS NOT NULL`,
    )
    .bind(linkId)
    .first<{ appointment_id: string; add_on: string }>();
  if (paid === null) return false;
  const appointmentId = paid.appointment_id;
  await oweLinksPaid(db, { appointmentId, code: paid.add_on }, now.toISOString()).run();
  await settleOwedOf(db, deps, appointmentId, now);
  return true;
}

/**
 * The add-on taken off the visit, once, what was paid for it owed back with it: asked again, as a tap after the phone
 * stopped waiting for the first, it is answered as taken off, and what is still owed is sent. Its link closes where
 * unpaid. Its minutes stay on the visit. False where it is not on this technician's visit under way.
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
  // One a credit covered was booked at nothing.
  const booked = row.added_from === "booking" && row.amount > 0 ? unpaidPart : 0;
  const receipt = refundReceipt({ kind: "add_on", key: (await sha256Hex(`${appointmentId}:${code}`)).slice(0, 36) });
  const owes = [
    ...(booked > 0 ? [owePartOfVisit(db, { receipt, appointmentId, code, amount: booked }, now.toISOString())] : []),
    oweLinksPaid(db, { appointmentId, code }, now.toISOString()),
  ];
  // Taken off by a Worker that kept no debt of it, it is owed now.
  if (row.removed_at !== null) await db.batch(owes);
  else if (!(await takenOff(db, { asked, row, unpaidPart, owes }))) {
    const again = await addOnOnVisit(db, asked);
    // The visit closed meanwhile, and the add-on stands.
    if (again === null) return false;
    // Another tap took it off between the read and the write, and that one gives back what is owed.
    if (again.removed_at !== null) return true;
    // Another add-on went meanwhile, which changes what this one came to; each go has one fewer left to wait on.
    return again.booked_standing < row.booked_standing && takeOffAddOn(db, deps, asked);
  }
  const link = await db
    .prepare(
      `SELECT razorpay_link_id FROM payment_links
       WHERE add_on_appointment_id = ?1 AND add_on = ?2
         AND cancelled_at IS NOT NULL AND razorpay_cancelled_at IS NULL AND paid_at IS NULL`,
    )
    .bind(appointmentId, code)
    .first<{ razorpay_link_id: string | null }>();
  // Closed here and not yet at Razorpay; one still being made is closed as it lands (keepLink, ./payment-links.ts), and
  // one paid meanwhile goes back as its payment lands.
  const razorpayLinkId = link?.razorpay_link_id ?? null;
  const personId = row.person_id;
  if (razorpayLinkId !== null) await cancelAtRazorpay(db, deps, { appointmentId, personId, razorpayLinkId }, now);
  await settleOwedOf(db, deps, appointmentId, now);
  return true;
}

/**
 * The add-on taken off by this take-off, its unpaid link closed with it, what was paid for it owed back, and what is
 * asked at a visit paid at the visit lowered by `unpaidPart`. False where nothing was taken off now, as where another
 * booked with the visit went since `row` was read, which `unpaidPart` was worked out from.
 */
async function takenOff(
  db: D1Database,
  taking: {
    readonly asked: Asked & { readonly code: string };
    readonly row: StandingRow;
    readonly unpaidPart: number;
    readonly owes: readonly D1PreparedStatement[];
  },
): Promise<boolean> {
  const { asked, row, unpaidPart } = taking;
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
    ...taking.owes,
  ]);
  return (taken?.results.length ?? 0) > 0;
}
