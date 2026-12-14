// A booking that refunded its payment by itself, as the console's client page says it (../ops/client-record.ts).

import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { AUTO_REFUND_REASONS, type AutoRefund } from "../../domain/money/auto-refunds.ts";

/** A booking that refunded its payment by itself, as the client's Visits tab says it, and the client was told. */
export const AutoRefundSchema = z
  .object({
    hold_id: z.uuid(),
    type: z.enum(VISIT_TYPES),
    service: z.string().openapi({ description: "Its service's name as it is now." }),
    date: z.iso.date().openapi({ description: "India's day the visit was to be on." }),
    amount: z.union([z.number().int(), z.null()]).openapi({
      description:
        "In paise, GST included: what Razorpay took, all of which went back; null where it is not on record.",
    }),
    reason: z.enum(AUTO_REFUND_REASONS).openapi({
      description: "lapsed: paid after the hold and its grace ran out; not_movable: a move whose visit had begun.",
    }),
    refunded_at: z.iso.datetime(),
  })
  .strict()
  .openapi("AutoRefund");

export const autoRefundOf = (refund: AutoRefund) => ({
  hold_id: refund.holdId,
  type: refund.type,
  service: refund.serviceName,
  date: refund.date,
  amount: refund.amount,
  reason: refund.reason,
  refunded_at: refund.refundedAt,
});
