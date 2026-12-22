// Claims on suppliers and returned pieces, behind Access (docs/decisions/0169-supplier-claims.md).
//
// Read with Operations VIEW, a login of some places reading the claims on orders delivered there, and no returned pieces,
// as it settles none. Sending, withdrawing and settling pieces with ACT, and settling a claim with MANAGE, in every
// place. Each answers the whole of GET's answer.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { stockPhotoExists } from "../../domain/inventory/stock-photos.ts";
import { returnedPieces, claimReturn, writeOffReturn, type Settled } from "../../domain/inventory/returned-pieces.ts";
import {
  CLAIM_OUTCOMES,
  CLAIM_REASONS,
  CLAIM_STATES,
  decideClaim,
  sendClaim,
  SETTLED_SHOWN,
  supplierClaims,
  withdrawClaim,
  type ClaimAnswer,
  type ClaimChanged,
} from "../../domain/purchasing/supplier-claims.ts";
import type { App, AppEnv } from "../../http/context.ts";
import type { Only } from "../../domain/purchasing/purchase-orders.ts";
import { CLAIM_IN_BOOKS } from "../../domain/books/in-books.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { SUPPLIER_BOUNDS } from "../../policy/suppliers.ts";
import { Note, OnlyAsked, orderPath, viewedPlaces, written } from "./purchasing.ts";

const ClaimSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  supplier_id: z.string(),
  consumable_code: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  reason: z.enum(CLAIM_REASONS),
  order_number: z.number().int(),
  piece_code: z.string().nullable(),
  unit_price: z
    .number()
    .int()
    .openapi({ description: "One unit's price on the order, in its currency's smallest unit." }),
  currency: z.string(),
  state: z.enum(CLAIM_STATES),
  outcome: z.enum(CLAIM_OUTCOMES).nullable(),
  credit_amount: z.number().int().nullable(),
  note: z
    .string()
    .nullable()
    .openapi({ description: "The one note of a claim from before each step kept its own; null on any since." }),
  note_sent: z.string().nullable().openapi({ description: "What the supplier was told as it was sent." }),
  note_settled: z.string().nullable().openapi({ description: "What was written as it was settled." }),
  note_withdrawn: z.string().nullable().openapi({ description: "Why it was withdrawn." }),
  drafted_at: z.string(),
  sent_at: z.string().nullable(),
  decided_at: z.string().nullable(),
  photo_id: z.string().nullable().openapi({ description: "The photograph sent with it: GET /api/stock-photos/{id}." }),
  failed_points: z
    .array(z.string())
    .nullable()
    .openapi({
      description:
        "What its pieces failed of the checks on arrival, by name as each read when it was drafted, for a hair system's " +
        "failed check; null otherwise.",
    }),
  books: z.enum(CLAIM_IN_BOOKS).openapi({
    description:
      "Its vendor credit in Books: made; refused by Books; waiting for its receipt's bill; the next sync's to do; or " +
      "nothing for Books, as it was not settled as a credit.",
  }),
  books_refused: z
    .string()
    .nullable()
    .openapi({ description: "What Books said when it refused the vendor credit; null unless books is refused." }),
});

const ReturnedPieceSchema = z.object({
  id: z.string(),
  piece_code: z.string(),
  name: z.string().nullable(),
  reason: z.string().nullable(),
  returned_at: z.string(),
  handed_in_at: z.string(),
  handed_in_to: z.string().nullable(),
  supplier_id: z.string().nullable(),
  warranty_ends_on: z.string().nullable(),
  in_warranty: z.boolean(),
});

const CLAIMS = {
  description: "The claims on suppliers, and the returned pieces to settle",
  ...json(
    z
      .object({
        claims: z.array(ClaimSchema),
        more: z.boolean().openapi({
          description: `Every open claim and the latest ${String(SETTLED_SHOWN)} settled are listed; others are left out.`,
        }),
        returns: z.array(ReturnedPieceSchema),
      })
      .openapi("SupplierClaims"),
  ),
};
const ACCESS = errorResponse("access_required");

const listRoute = opsRoute({
  method: "get",
  path: "/api/supplier-claims",
  summary: "Open claims on suppliers and the latest settled, and the returned pieces handed in to settle",
  request: { query: OnlyAsked },
  responses: { 200: CLAIMS, 403: ACCESS },
});

const CLAIM_ANSWERS = {
  200: CLAIMS,
  403: ACCESS,
  404: errorResponse("not_found: no such claim"),
  409: errorResponse("claim_state: the claim is past the step asked"),
};

const sendRoute = opsRoute({
  method: "post",
  path: "/api/supplier-claims/{id}/send",
  summary: "A drafted claim marked sent to its supplier",
  request: {
    ...orderPath,
    body: {
      required: true,
      ...json(z.object({ note: Note.nullable(), photo_id: z.uuid().nullable() }).strict().openapi("SupplierClaimSend")),
    },
  },
  responses: {
    ...CLAIM_ANSWERS,
    400: errorResponse("invalid_request: fields names photo_id for no photograph stored"),
  },
});

const withdrawRoute = opsRoute({
  method: "post",
  path: "/api/supplier-claims/{id}/withdraw",
  summary: "A drafted claim withdrawn, with why",
  request: {
    ...orderPath,
    body: { required: true, ...json(z.object({ note: Note }).strict().openapi("SupplierClaimWithdraw")) },
  },
  responses: CLAIM_ANSWERS,
});

const decideRoute = opsRoute({
  method: "post",
  path: "/api/supplier-claims/{id}/decide",
  summary: "A sent claim settled by the supplier's answer",
  request: {
    ...orderPath,
    body: {
      required: true,
      ...json(
        z
          .object({
            outcome: z.enum(["credit", "replacement", "rejected"]),
            credit_amount: z.number().int().min(1).max(SUPPLIER_BOUNDS.claimCredit).nullable().openapi({
              description: "The credit, in the claim's currency's smallest unit; given for a credit, and only then.",
            }),
            note: Note.nullable(),
          })
          .strict()
          .openapi("SupplierClaimDecision"),
      ),
    },
  },
  responses: {
    ...CLAIM_ANSWERS,
    400: errorResponse("invalid_request: fields names credit_amount, missing on a credit or given on another answer"),
  },
});

const PIECE_ANSWERS = {
  200: CLAIMS,
  403: ACCESS,
  404: errorResponse("not_found: no such returned piece"),
  409: errorResponse("return_settled: the piece is settled already, or not handed in"),
};

const claimRoute = opsRoute({
  method: "post",
  path: "/api/returned-pieces/{id}/claim",
  summary: "A returned piece inside its supplier's warranty claimed on the supplier",
  request: orderPath,
  responses: {
    ...PIECE_ANSWERS,
    409: errorResponse(
      "return_settled: the piece is settled already, or not handed in; out_of_warranty: it came in on no receipt, or its supplier's warranty has ended",
    ),
  },
});

const writeOffRoute = opsRoute({
  method: "post",
  path: "/api/returned-pieces/{id}/write-off",
  summary: "A returned piece written off, with why",
  request: {
    ...orderPath,
    body: {
      required: true,
      ...json(z.object({ reason: Note, photo_id: z.uuid() }).strict().openapi("ReturnedPieceWriteOff")),
    },
  },
  responses: {
    ...PIECE_ANSWERS,
    400: errorResponse("invalid_request: fields names photo_id for no photograph stored"),
  },
});

async function claimsAnswer(c: Context<AppEnv>, only: Only = {}) {
  const within = await viewedPlaces(c);
  const [{ claims, more }, returns] = await Promise.all([
    supplierClaims(c.env.DB, within, only),
    within === null ? returnedPieces(c.env.DB) : [],
  ]);
  return {
    claims: claims.map((claim) => ({
      id: claim.id,
      number: claim.number,
      supplier_id: claim.supplierId,
      consumable_code: claim.consumableCode,
      name: claim.name,
      quantity: claim.quantity,
      reason: claim.reason,
      order_number: claim.orderNumber,
      piece_code: claim.pieceCode,
      unit_price: claim.unitPrice,
      currency: claim.currency,
      state: claim.state,
      outcome: claim.outcome,
      credit_amount: claim.creditAmount,
      note: claim.note,
      note_sent: claim.noteSent,
      note_settled: claim.noteSettled,
      note_withdrawn: claim.noteWithdrawn,
      drafted_at: claim.draftedAt,
      sent_at: claim.sentAt,
      decided_at: claim.decidedAt,
      photo_id: claim.photoId,
      failed_points: claim.failedPoints === null ? null : [...claim.failedPoints],
      books: claim.books,
      books_refused: claim.booksRefused,
    })),
    more,
    returns: returns.map((piece) => ({
      id: piece.id,
      piece_code: piece.pieceCode,
      name: piece.name,
      reason: piece.reason,
      returned_at: piece.returnedAt,
      handed_in_at: piece.handedInAt,
      handed_in_to: piece.handedInTo,
      supplier_id: piece.supplierId,
      warranty_ends_on: piece.warrantyEndsOn,
      in_warranty: piece.inWarranty,
    })),
  };
}

async function afterClaim(c: Context<AppEnv>, changed: ClaimChanged) {
  if (!changed.ok) return refuse(c, changed.code);
  return c.json(await claimsAnswer(c), 200);
}

async function afterPiece(c: Context<AppEnv>, settled: Settled) {
  if (!settled.ok) {
    if ("missing" in settled) return refuse(c, "not_found");
    return refuse(c, "outOfWarranty" in settled ? "out_of_warranty" : "return_settled");
  }
  return c.json(await claimsAnswer(c), 200);
}

export function registerOpsClaims(app: App): void {
  app.openapi(listRoute, async (c) => {
    const { supplier, id } = c.req.valid("query");
    return c.json(await claimsAnswer(c, { supplierId: supplier, id }), 200);
  });

  app.openapi(sendRoute, async (c) => {
    const { note, photo_id: photoId } = c.req.valid("json");
    if (photoId !== null && !(await stockPhotoExists(c.env.DB, photoId))) {
      return refuse(c, "invalid_request", ["photo_id"]);
    }
    return afterClaim(c, await sendClaim(c.env.DB, c.req.valid("param").id, { note, photoId }, written(c)));
  });

  app.openapi(withdrawRoute, async (c) =>
    afterClaim(c, await withdrawClaim(c.env.DB, c.req.valid("param").id, c.req.valid("json").note, written(c))),
  );

  app.openapi(decideRoute, async (c) => {
    const { outcome, credit_amount: creditAmount, note } = c.req.valid("json");
    if ((outcome === "credit") !== (creditAmount !== null)) return refuse(c, "invalid_request", ["credit_amount"]);
    const answer: ClaimAnswer = outcome === "credit" ? { outcome, creditAmount: creditAmount ?? 0 } : { outcome };
    return afterClaim(c, await decideClaim(c.env.DB, c.req.valid("param").id, { ...answer, note }, written(c)));
  });

  app.openapi(claimRoute, async (c) => afterPiece(c, await claimReturn(c.env.DB, c.req.valid("param").id, written(c))));

  app.openapi(writeOffRoute, async (c) => {
    const { reason, photo_id: photoId } = c.req.valid("json");
    if (!(await stockPhotoExists(c.env.DB, photoId))) return refuse(c, "invalid_request", ["photo_id"]);
    return afterPiece(c, await writeOffReturn(c.env.DB, c.req.valid("param").id, { reason, photoId }, written(c)));
  });
}
