// The client app's payments and documents, from the payments mirror (docs/decisions/0044-payments-mirror.md)
// and Zoho Books (docs/decisions/0032-fsm-mirror.md).
//
// Amounts are in paise, as Razorpay charged them, GST included; each carries
// its ex-GST part at the rate it was sold at: the hold's or the link's, kept on
// the payment when it was captured. A payment neither priced has no split. A
// failed attempt is not a payment and is left out. A payment kept under the
// 24-hour rule is a charge, and carries its evidence.

import { OwedPaymentSchema } from "../schemas/payments.ts";
import { documentPdf } from "../../domain/clients/client-documents.ts";
import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import {
  CREDIT_EVENTS,
  creditLines,
  issuedInvoiceOf,
  paymentEntries,
  paymentEntry,
  receiptOf,
  REFERRAL_SIDES,
} from "../../domain/money/client-payments.ts";
import { INVOICE_COMES } from "../../domain/money/custom-order-invoice.ts";
import { owedPayments } from "../../domain/money/one-visit-money.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { clientRoute } from "../../http/session-routes.ts";
import { RefundsSoFarSchema } from "../schemas/refunds-so-far.ts";
import { NoShowNoteSchema } from "../schemas/visits.ts";

const VisitRefSchema = z
  .union([
    z.object({ id: z.uuid(), date: z.iso.date(), type: z.union([z.enum(VISIT_TYPES), z.null()]) }).strict(),
    z.null(),
  ])
  .openapi({ description: "The visit it paid for, when known." });

const BookingRefSchema = z
  .union([
    z
      .object({
        type: z.enum(VISIT_TYPES),
        date: z.iso.date().openapi({ description: "India's day the visit was held for." }),
        under_way: z.boolean().openapi({ description: "Still being booked; false once refunded or let go." }),
      })
      .strict(),
    z.null(),
  ])
  .openapi({ description: "What it paid for while there is no visit yet: the booking its hold was making." });

const money = {
  date: z.iso.date().openapi({ description: "India's calendar date it was made." }),
  amount: z.number().int().openapi({ description: "In paise, GST included: the main figure." }),
  amount_ex_gst: z
    .union([z.number().int(), z.null()])
    .openapi({ description: "In paise, before GST; null for an advance, and where no rate is known for it." }),
  gst_percent: z.union([z.number(), z.null()]).openapi({
    description: "The GST rate the amount includes, a custom order's its fit's; null as amount_ex_gst is.",
  }),
  visit: VisitRefSchema,
  booking: BookingRefSchema,
  custom_order: z.boolean().openapi({ description: "It paid for a hair patch made to order." }),
};

const PaymentEntrySchema = z
  .object({
    kind: z.literal("payment"),
    id: z.uuid(),
    ...money,
    status: z.enum(["authorized", "captured", "refunded", "partially_refunded"]),
    method: z.union([z.string(), z.null()]).openapi({ description: "upi, card, netbanking and so on." }),
    reference: z.union([z.string(), z.null()]).openapi({ description: "Ours, e.g. MM-7KQ3-9F2D, once captured." }),
    refunded_amount: z.number().int().openapi({ description: "In paise: refunds Razorpay has processed." }),
    utr: z.union([z.string(), z.null()]).openapi({
      description: "Paid by UPI at the visit: the bank's reference ops recorded it under. Null for any other payment.",
    }),
    purpose: z
      .enum(["visit", "late_fee", "advance"])
      .openapi({ description: "What it paid for: the visit, a late fee, or an advance on the fit." }),
    hair_system: z
      .union([z.string(), z.null()])
      .openapi({ description: "An advance's: the hair system it is towards, by its name now. Null on any other." }),
    charge: z
      .union([
        z
          .object({
            change: z.enum(["cancelled", "moved"]),
            at: z.iso.datetime().openapi({ description: "When the client cancelled or moved the visit." }),
            visit_started_at: z.iso.datetime().openapi({ description: "When the visit was to start." }),
            amount: z.number().int().openapi({ description: "In paise: what was kept." }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description: 'Kept under the 24-hour rule, with its evidence: "cancelled 9:14 am, visit was 10 am".',
      }),
    no_show: z.union([NoShowNoteSchema, z.null()]).openapi({
      description: "The visit it paid for was one the client was not home for: how long we waited, and what ops ruled.",
    }),
    discount_code: z
      .union([
        z
          .object({
            code: z.string(),
            amount_off: z
              .union([z.number().int(), z.null()])
              .openapi({ description: "In paise before GST; null where the visit's price was not yet known." }),
            took_off: z.union([z.number().int(), z.null()]).openapi({
              description:
                "In paise, off the price the client was shown, GST included, as the pay step showed it; null where " +
                "the visit's price was not yet known.",
            }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "The discount code the visit was paid with; null for none, and on a late fee." }),
  })
  .strict()
  .openapi("PaymentEntry");

const RefundEntrySchema = z
  .object({
    kind: z.literal("refund"),
    id: z.uuid(),
    payment_id: z.uuid(),
    ...money,
    status: z.enum(["created", "processed", "failed"]),
    made_again: z.boolean().openapi({
      description: "A failed refund of which all was sent again since, as other entries; false for any other refund.",
    }),
    destination: z
      .union([z.string(), z.null()])
      .openapi({ description: "Where the money goes back to: the payment's method." }),
    speed: z.union([z.string(), z.null()]).openapi({ description: "normal (5 to 7 working days) or instant." }),
  })
  .strict()
  .openapi("RefundEntry");

const EntrySchema = z.discriminatedUnion("kind", [PaymentEntrySchema, RefundEntrySchema]);

/** The same as ops read it: a payment with where its refunds stand, which the refund drawer sends back. */
export const OpsEntrySchema = z.discriminatedUnion("kind", [
  PaymentEntrySchema.extend({ refunds: RefundsSoFarSchema }).openapi("OpsPaymentEntry"),
  RefundEntrySchema,
]);

/** What happened to the client's service-visit credits, entry by entry, as the ledger keeps them. */
const CreditLineSchema = z
  .object({
    id: z.string().openapi({ description: "The ledger entry's." }),
    date: z.iso.date().openapi({ description: "India's calendar date it was made." }),
    event: z.enum(CREDIT_EVENTS).openapi({
      description:
        "added: a grant (a friend fitted, ops, the import); used: a visit it paid for; lost: one it paid for that " +
        "was cancelled inside the notice it was booked under, or that the client was not home for and ops charged; " +
        "returned: back after a " +
        "cancel in time; expired; withdrawn: clawed back under the guarantee; corrected: taken off by ops by hand.",
    }),
    visits: z.number().int().openapi({ description: "Signed: what it added to the balance, or took from it." }),
    visit: VisitRefSchema,
    source: z
      .union([z.enum(["referral", "ops", "import"]), z.null()])
      .openapi({ description: "Where credits added came from; null for any other entry." }),
    referral_side: z.union([z.enum(REFERRAL_SIDES), z.null()]).openapi({
      description:
        "For credits an invite added: referrer, for a friend this client invited being fitted; friend, for this " +
        "client's own fit through an invite. Null for any other entry.",
    }),
    no_show: z.union([NoShowNoteSchema, z.null()]),
  })
  .strict()
  .openapi("CreditLine");

const OpenRefundSchema = z
  .object({
    id: z.uuid(),
    date: z.iso.date().openapi({ description: "India's calendar date it was made." }),
    amount: z.number().int().openapi({ description: "In paise: a delayed one's is what is still to send of it." }),
    status: z.enum(["created", "failed"]).openapi({ description: "created: on its way; failed: delayed." }),
    speed: z.union([z.string(), z.null()]).openapi({ description: "normal (5 to 7 working days) or instant." }),
  })
  .strict();

const PaymentDetailSchema = PaymentEntrySchema.extend({
  open_refunds: z.array(OpenRefundSchema).openapi({
    description:
      "Its refunds on their way or delayed, oldest first: its own status stays captured until they are back.",
  }),
  documents: z
    .object({
      invoice: z.union([z.uuid(), z.null()]).openapi({
        description:
          "The visit's tax invoice, for GET /api/documents/{id}, once Books has issued it; a custom order's is its " +
          "fit's, which carries the order.",
      }),
      invoice_comes: z.union([z.enum(INVOICE_COMES), z.null()]).openapi({
        description:
          "A custom order's, with no invoice yet: after_visit until its fit is done, never once it is refunded. " +
          "Null on any other payment, once the fit is done, and where the fit was invoiced without the order.",
      }),
      fitted_on: z.union([z.iso.date(), z.null()]).openapi({
        description:
          "The day of a custom order's fit, once it is done and until its invoice is sent. Null on any other payment.",
      }),
      receipt: z.union([z.uuid(), z.null()]).openapi({
        description:
          "The payment's receipt, for GET /api/payments/{id}/receipt, once the payment is recorded in Books.",
      }),
    })
    .strict(),
}).openapi("PaymentDetail");

const RefundDetailSchema = RefundEntrySchema.openapi("RefundDetail");

const paymentsRoute = clientRoute({
  method: "get",
  path: "/api/payments",
  summary: "The client's payments and refunds, newest first",
  responses: {
    200: {
      description: "One list of payments and refunds, and one of the credits' changes",
      content: {
        "application/json": {
          schema: z
            .object({
              owed: z.array(OwedPaymentSchema).openapi({
                description: "Payment links not yet paid, the oldest first: a one visit's, once the client is fitted.",
              }),
              entries: z.array(EntrySchema),
              credits: z.array(CreditLineSchema).openapi({
                description:
                  "Every change to the service-visit credits, newest first, which the app lists among the payments.",
              }),
            })
            .strict(),
        },
      },
    },
    401: errorResponse("session_required"),
  },
});

const entryRoute = clientRoute({
  method: "get",
  path: "/api/payments/{id}",
  summary: "One of the client's entries: a payment with its documents, or a refund",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: {
      description: "The entry",
      content: {
        "application/json": { schema: z.discriminatedUnion("kind", [PaymentDetailSchema, RefundDetailSchema]) },
      },
    },
    401: errorResponse("session_required"),
    404: errorResponse("not_found: no such payment or refund of this client's"),
  },
});

const receiptRoute = clientRoute({
  method: "get",
  path: "/api/payments/{id}/receipt",
  summary: "A payment's receipt, as a PDF from Books",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: { description: "The PDF", content: { "application/pdf": { schema: z.string() } } },
    401: errorResponse("session_required"),
    404: errorResponse("not_found: no such payment of this client's"),
    409: errorResponse('not_ready: the payment is not in Books yet; the app shows "Document unavailable"'),
  },
});

const documentRoute = clientRoute({
  method: "get",
  path: "/api/documents/{id}",
  summary: "A visit's invoice, as a PDF from Books",
  request: { params: z.object({ id: z.uuid().openapi({ description: "The visit's ID." }) }) },
  responses: {
    200: { description: "The PDF", content: { "application/pdf": { schema: z.string() } } },
    401: errorResponse("session_required"),
    404: errorResponse("not_found: no such visit of this client's"),
    409: errorResponse('not_ready: Books has not raised the invoice yet; the app shows "Document unavailable"'),
  },
});

export function registerClientPayments(app: App): void {
  app.openapi(paymentsRoute, async (c) => {
    const session = clientOf(c);
    const [owed, entries, credits] = await Promise.all([
      owedPayments(c.env.DB, session.subjectId, c.var.deps.now()),
      paymentEntries(c.env.DB, session.subjectId, c.var.deps.now(), "client"),
      creditLines(c.env.DB, session.subjectId, c.var.deps.now()),
    ]);
    return c.json({ owed, entries, credits }, 200);
  });

  app.openapi(entryRoute, async (c) => {
    const session = clientOf(c);
    const entry = await paymentEntry(c.env.DB, session.subjectId, c.req.valid("param").id, c.var.deps.now());
    if (entry === null) return refuse(c, "not_found");
    return c.json(entry, 200);
  });

  app.openapi(receiptRoute, async (c) => {
    const session = clientOf(c);
    const payment = await receiptOf(c.env.DB, session.subjectId, c.req.valid("param").id);
    if (payment === null) return refuse(c, "not_found");
    const booksId = payment.books_payment_id;
    const pdf =
      booksId === null
        ? null
        : await documentPdf(c.env, { personId: session.subjectId, kind: "receipt", booksId }, () =>
            c.var.deps.books.receiptPdf(booksId),
          );
    if (pdf === null) return refuse(c, "not_ready");
    return pdfResponse(pdf, "receipt.pdf");
  });

  app.openapi(documentRoute, async (c) => {
    const session = clientOf(c);
    // A draft invoice answers "not ready", as it did before it was raised (ADR 0056).
    const visit = await issuedInvoiceOf(c.env.DB, session.subjectId, c.req.valid("param").id);
    if (visit === null) return refuse(c, "not_found");
    const booksId = visit.invoiceId;
    const pdf =
      booksId === null
        ? null
        : await documentPdf(c.env, { personId: session.subjectId, kind: "invoice", booksId }, () =>
            c.var.deps.books.invoicePdf(booksId),
          );
    if (pdf === null) return refuse(c, "not_ready");
    return pdfResponse(pdf, "invoice.pdf");
  });
}

const pdfResponse = (body: ReadableStream<Uint8Array> | Uint8Array, filename: string) =>
  new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
