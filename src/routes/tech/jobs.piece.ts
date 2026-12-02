// The piece step's body (./jobs.steps.ts): on a one visit, the product the client chose, fitted today or booked for
// later, or that they decided against it; on any other job that takes one, the piece fitted or the one that failed.
// A hair system it names must be one of ours, since it comes out of the technician's kit
// (src/domain/inventory/piece-use.ts). A label one of the kit's units carries names the hair system and its lot
// itself, and an expired one is refused (docs/decisions/0163-pieces-scanned-from-the-kit.md). A piece with no label to
// read is recorded under one made for it from the visit (src/domain/inventory/made-labels.ts), the hair system it is
// picked from the kit, so a missing label never stops the fit.

import { z } from "@hono/zod-openapi";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { fitsNothing, PieceRequestSchema } from "../../domain/field/job-event-bodies.ts";
import { decisionAtVisit } from "../../domain/visits/one-visit.ts";
import { fitMayStart } from "../../domain/money/fit-approvals.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { fitsToday } from "../../policy/one-visit.ts";
import { offeredProducts } from "../../domain/booking/services.ts";
import { isHairSystem, productOf } from "../../domain/inventory/hair-systems.ts";
import { madeLabel, noLabelTake } from "../../domain/inventory/made-labels.ts";
import { takenFor } from "../../domain/field/job-use.ts";
import { kitUnit } from "../../domain/inventory/stock-units.ts";
import { type WorkableJob } from "../../domain/field/workable-job.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { takesStep } from "../../policy/in-job-steps.ts";
import { pieceRecorded } from "../../policy/piece-step.ts";

import { type Ctx, type StepBody } from "./jobs.record.ts";

type PieceBody = z.infer<typeof PieceRequestSchema>;

/**
 * The piece as the technician's kit knows it: a label one of their units carries names its hair system and its lot,
 * whatever the step said; one that expired before the visit's day is refused.
 */
async function asTheKitHoldsIt(c: Ctx, job: WorkableJob, sent: PieceBody): Promise<PieceBody | null> {
  if (fitsNothing(sent) || sent.piece_code === undefined || sent.no_label === true) return sent;
  const unit = await kitUnit(c.env.DB, technicianOf(c).technicianId, sent.piece_code);
  if (unit === null) return sent;
  if (unit.expiresOn !== null && unit.expiresOn < indiaDate(job.windowStart)) return null;
  return { ...sent, stock_code: unit.consumableCode, supplier_lot: sent.supplier_lot ?? unit.lotCode ?? undefined };
}

/**
 * The piece's label: the one read; or, where the piece has none, one made from the visit, for a hair system picked
 * from the kit. Refused, by its field, with neither label nor no_label, or with both, or no_label and nothing picked,
 * or picked where the kit holds it but none it may give, past its date, kept for another client or recalled, as a label
 * naming such a piece is; never where the visit took that hair system already, as a step sent again or corrected has.
 */
async function labelledOf(c: Ctx, job: WorkableJob, sent: PieceBody): Promise<PieceBody | { invalid: string[] }> {
  if (fitsNothing(sent)) return sent;
  if (sent.no_label !== true) return sent.piece_code === undefined ? { invalid: ["piece_code"] } : sent;
  if (sent.piece_code !== undefined) return { invalid: ["piece_code"] };
  const stockCode = sent.stock_code ?? null;
  if (stockCode === null) return { invalid: ["stock_code"] };
  const { technicianId } = technicianOf(c);
  const at = { code: stockCode, kit: technicianId, visitId: job.id, day: indiaDate(job.windowStart) };
  if ((await noLabelTake(c.env.DB, at, 1)).unfit) {
    const took = (await takenFor(c.env.DB, { jobId: job.id, technicianId, hairSystems: true })).get(stockCode) ?? 0;
    if (took >= 0) return { invalid: ["stock_code"] };
  }
  return { ...sent, piece_code: await madeLabel(c.env.DB, job.id) };
}

/** The piece step's body for this job: a one visit's choice, or a piece fitted or failed where the job takes one. */
export async function pieceBody(c: Ctx, job: WorkableJob, sent: PieceBody): Promise<StepBody> {
  const labelled = await labelledOf(c, job, sent);
  if ("invalid" in labelled) return labelled;
  const body = await asTheKitHoldsIt(c, job, labelled);
  if (body === null) return { invalid: ["piece_code"] };
  const stockCode = fitsNothing(body) ? null : (body.stock_code ?? null);
  if (stockCode !== null && !(await isHairSystem(c.env.DB, stockCode))) return { invalid: ["stock_code"] };
  if (job.oneVisit !== null) return oneVisitPiece(c, job, body);
  if (fitsNothing(body) || body.product !== undefined) return { invalid: ["product"] };
  if (!takesStep("piece", job.type)) return { invalid: ["piece_code"] };
  return pieceRecorded(body);
}

/**
 * A one visit's piece step: the client decided against the fit, or chose one of the products offered on the visit's
 * day and was fitted with a new piece from the technician's kit, so nothing came off and nothing failed, or booked
 * its fit for another day (docs/decisions/0247-the-steps-left.md).
 */
async function oneVisitPiece(c: Ctx, job: WorkableJob, body: PieceBody): Promise<StepBody> {
  if ("declined" in body) return { declined: true };
  if (body.product === undefined) return { invalid: ["product"] };
  const offered = await offeredProducts(c.env.DB, indiaDate(job.windowStart));
  if (!offered.some((service) => service.tier === body.product)) return { invalid: ["product"] };
  if ("fit_later" in body) return { product: body.product, fit_later: true };
  if ((body.old_piece ?? null) !== null || (body.failure_reason ?? null) !== null) {
    return { invalid: ["old_piece", "failure_reason"] };
  }
  const fitted = pieceRecorded(body);
  if ("invalid" in fitted) return fitted;
  if (!(await paidForTheFit(c, job, body.product))) return { refused: "not_paid" };
  if (await anotherProduct(c, body.product, fitted.stock_code)) return { invalid: ["stock_code"] };
  return { ...fitted, product: body.product };
}

/**
 * Whether the hair system read is another product than the one the client approved and paid for, which the fit may
 * not be; never while the fit is paid once fitted, or for a piece whose hair system is not known.
 */
async function anotherProduct(c: Ctx, product: string, stockCode: string | null): Promise<boolean> {
  if (!c.var.config.settings.payBeforeFit || !takesPaymentsOnline(c.var.deps.payments) || stockCode === null) {
    return false;
  }
  return (await productOf(c.env.DB, stockCode)) !== product;
}

/**
 * Whether the fit of this hair system may start: once the client has approved it and paid, or a code left nothing to
 * pay (docs/decisions/0358-the-fit-is-paid-before-it-starts.md); always where the fit is paid once fitted, as while
 * PAY_BEFORE_FIT is off, or online payment is (ADR 0209).
 */
async function paidForTheFit(c: Ctx, job: WorkableJob, product: string): Promise<boolean> {
  if (!c.var.config.settings.payBeforeFit || !takesPaymentsOnline(c.var.deps.payments)) return true;
  return fitMayStart(c.env.DB, job.id, product);
}

/**
 * Whether this piece step takes back a fit already landed on a one visit: declined, or booked for later, after a piece
 * was recorded as fitted. Its close then charges nothing, so ops are told (tellOfUndoneFit).
 */
export async function undoesTheFit(c: Ctx, job: WorkableJob, built: StepBody): Promise<boolean> {
  if (job.oneVisit === null || !("declined" in built || "fit_later" in built)) return false;
  const was = await decisionAtVisit(c.env.DB, job.id);
  return was !== null && fitsToday(was);
}

/** Ops are told once, by the visit's ID, to check the charge and that the piece is back in the kit. */
export async function tellOfUndoneFit(c: Ctx, job: WorkableJob): Promise<void> {
  await c.var.deps.alertOnce({ key: `fit_undone:${job.id}`, message: ALERT_WORDS.fit_undone({ visit: job.id }) });
}
