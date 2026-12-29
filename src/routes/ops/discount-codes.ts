// Discount codes, behind Access (Settings · Discount codes, and a client's Visits tab;
// docs/decisions/0108-discount-codes.md).
//
// Each change is audited in the batch that makes it, with IDs and codes only (ADR 0031). A code ops enter that does
// not apply is answered as it is to the client, code_not_applicable, save one switched off, code_off, since ops
// switch codes off themselves. The code's own row in the list says why of the rest.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { PRICE_BOUNDS } from "../../policy/ops-settings.ts";
import { codeOnVisit } from "../../domain/money/discount-code-uses.ts";
import { codeTotals } from "../../domain/money/discount-code-figures.ts";
import { enterOnVisit, restoreOnVisit, takeOffVisit } from "../../domain/money/discount-code-visits.ts";
import {
  changeCode,
  BATCH_MOST,
  deleteCode,
  listCodes,
  LISTED_MOST,
  makeCodes,
  switchOff,
  switchOn,
  type NewCodes,
} from "../../domain/money/discount-codes.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorBody, errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { withinRouteReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { CODE_LENGTH, COVERABLE, DISCOUNT_KINDS, isCodeText, termsRefusal } from "../../policy/discount-codes.ts";

const GivenBySchema = z.enum(["client", "technician", "ops"]);

const CodeSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    kind: z.enum(DISCOUNT_KINDS),
    value: z.number().int().openapi({ description: "Per cent for a percentage; paise before GST for an amount." }),
    cap: z
      .union([z.number().int(), z.null()])
      .openapi({ description: "The most a percentage takes off, in paise before GST; null for none." }),
    covers: z.array(z.enum(COVERABLE)).openapi({ description: "The kinds of visit it takes money off." }),
    expires_on: z
      .union([z.iso.date(), z.null()])
      .openapi({ description: "The last day in India it may be entered; null for no end." }),
    max_uses: z
      .union([z.number().int(), z.null()])
      .openapi({ description: "How many bookings it may be on; null for no limit." }),
    once_per_client: z.boolean(),
    batch_id: z
      .union([z.uuid(), z.null()])
      .openapi({ description: "The codes generated with it in one press; null for one made alone." }),
    created_by: z.string(),
    created_at: z.iso.datetime(),
    switched_off: z
      .union([z.object({ by: z.string(), at: z.iso.datetime() }).strict(), z.null()])
      .openapi({ description: "Who switched it off and when; null while it is on." }),
    uses: z.number().int().openapi({ description: "The bookings it stands on." }),
    given: z.number().int().openapi({
      description: "What it has taken off those bookings, in paise before GST, as far as their prices are known.",
    }),
    clients: z.number().int().openapi({ description: "The clients those bookings are for." }),
    paid: z
      .number()
      .int()
      .openapi({ description: "What those bookings brought in, in paise before GST, less refunds." }),
    last_used: z
      .union([z.iso.datetime(), z.null()])
      .openapi({ description: "When it was last entered on a booking that stands; null if never." }),
    deletable: z
      .boolean()
      .openapi({ description: "No booking has ever taken it, so it may be deleted rather than switched off." }),
  })
  .strict()
  .openapi("DiscountCode");

const TotalsSchema = z
  .object({
    codes: z.number().int(),
    live: z.number().int().openapi({ description: "Not switched off, and not past their last day." }),
    uses: z.number().int(),
    clients: z.number().int(),
    given: z.number().int().openapi({ description: "Paise before GST." }),
    paid: z.number().int().openapi({ description: "Paise before GST, less refunds." }),
  })
  .strict()
  .openapi("DiscountCodeTotals");

const CodesSchema = z
  .object({
    today: z.iso.date().openapi({ description: "India's date, the first a code may expire on." }),
    batch_most: z.number().int().openapi({ description: "The most codes one press generates." }),
    listed_most: z.number().int().openapi({ description: "The most codes the list shows, the latest made first." }),
    codes: z.array(CodeSchema),
    totals: TotalsSchema.openapi({ description: "Every code's figures together, however many the list shows." }),
  })
  .strict()
  .openapi("DiscountCodes");

const NewCodesSchema = z
  .object({
    code: z
      .string()
      .trim()
      .max(40)
      .optional()
      .openapi({
        description:
          `A code ops typed, ${String(CODE_LENGTH.min)} to ${String(CODE_LENGTH.max)} letters and digits; left out, ` +
          "each code is generated, of letters and digits that cannot be read as each other.",
      }),
    count: z
      .number()
      .int()
      .min(1)
      .max(BATCH_MOST)
      .optional()
      .openapi({ description: "How many to generate, one if left out; more than one is a batch of single-use codes." }),
    kind: z.enum(DISCOUNT_KINDS),
    value: z.number().int().min(1).max(PRICE_BOUNDS.maxPaise).openapi({
      description: "Per cent, 1 to 100, for a percentage; paise in whole rupees, before GST, for an amount.",
    }),
    cap: z
      .union([z.number().int().min(1).max(PRICE_BOUNDS.maxPaise), z.null()])
      .optional()
      .openapi({ description: "A percentage's most, in paise in whole rupees, before GST; none if left out." }),
    covers: z.array(z.enum(COVERABLE)).min(1).max(COVERABLE.length),
    expires_on: z
      .union([z.iso.date(), z.null()])
      .optional()
      .openapi({ description: "The last day in India it may be entered, today or later; no end if left out." }),
    max_uses: z
      .union([z.number().int().min(1).max(1_000_000), z.null()])
      .optional()
      .openapi({ description: "How many bookings it may be on; no limit if left out. A batch's codes are 1 each." }),
    once_per_client: z.boolean(),
  })
  .strict()
  .openapi("DiscountCodesNew");

type NewCodesBody = z.infer<typeof NewCodesSchema>;

const MadeSchema = z
  .object({ codes: z.array(z.string()).openapi({ description: "The codes made, in capitals." }) })
  .strict()
  .openapi("DiscountCodesMade");

const VisitCodeSchema = z
  .object({
    code: z.string(),
    amount_off: z
      .union([z.number().int(), z.null()])
      .openapi({ description: "In paise before GST; null until the visit's price is known, as a one visit's is." }),
    given_by: GivenBySchema,
  })
  .strict()
  .openapi("VisitDiscountCode");

const listRoute = opsRoute({
  method: "get",
  path: "/api/discount-codes",
  summary: "The latest discount codes made, each with its uses and what it has taken off",
  request: {
    query: z.object({
      code: z
        .string()
        .trim()
        .max(40)
        .optional()
        .openapi({ description: "The codes that begin with this text, however old." }),
    }),
  },
  responses: { 200: { description: "The codes", ...json(CodesSchema) } },
});

const makeRoute = opsRoute({
  method: "post",
  path: "/api/discount-codes",
  summary: "Make a code, typed or generated, or a batch of single-use codes",
  request: { body: { required: true, ...json(NewCodesSchema) } },
  responses: {
    201: { description: "Made", ...json(MadeSchema) },
    400: errorResponse(
      "invalid_request: fields names code when it is not one a code can be, count for a typed code made more than " +
        "once, value for a percentage over 100 or an amount not in whole rupees, cap on an amount or not in whole " +
        "rupees, covers named twice, expires_on before today, and " +
        "max_uses for a batch whose codes are not single-use",
    ),
    409: errorResponse("code_exists: a code with that text exists already"),
  },
});

const offRoute = opsRoute({
  method: "post",
  path: "/api/discount-codes/{id}/off",
  summary: "Switch a code off: no booking takes it from then on, and its uses stay as they are",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    204: { description: "Off, or off already" },
    404: errorResponse("not_found"),
  },
});

const onRoute = opsRoute({
  method: "post",
  path: "/api/discount-codes/{id}/on",
  summary: "Switch a code back on, within its limits and its last day as they were",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    204: { description: "On" },
    404: errorResponse("not_found: no such code, or it is on already"),
  },
});

const deleteRoute = opsRoute({
  method: "post",
  path: "/api/discount-codes/{id}/delete",
  summary: "Delete a code made by mistake, while no booking has ever taken it",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    204: { description: "Deleted" },
    404: errorResponse("not_found"),
    409: errorResponse("in_use: a booking has taken it; switch it off instead"),
  },
});

const changeRoute = opsRoute({
  method: "patch",
  path: "/api/discount-codes/{id}",
  summary: "A code's terms changed, while no booking has taken it; its text stays as it was made",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      ...json(NewCodesSchema.omit({ code: true, count: true }).openapi("DiscountCodeTerms")),
    },
  },
  responses: {
    204: { description: "Changed" },
    400: errorResponse("invalid_request: fields names value, cap, covers or expires_on, as for a code made"),
    404: errorResponse("not_found"),
    409: errorResponse("in_use: a booking has taken it; switch it off and make another"),
  },
});

const visitId = z.object({ id: z.uuid().openapi({ description: "The client's visit." }) });

const enterRoute = opsRoute({
  method: "post",
  path: "/api/visits/{id}/discount-code",
  summary: "Enter a discount code on a client's visit, before it is paid for, its link is made, or it is invoiced",
  request: {
    params: visitId,
    body: { required: true, ...json(z.object({ code: z.string().trim().min(1).max(40) }).strict()) },
  },
  responses: {
    200: { description: "The code on the visit", ...json(VisitCodeSchema) },
    404: errorResponse("not_found: no such visit in the caller's cities"),
    409: errorResponse(
      "already_discounted: the visit carries a code; price_settled: it is paid for, its payment link is made, it is " +
        "invoiced, or it is cancelled",
    ),
    422: errorResponse("code_not_applicable: the code does not apply to this visit; code_off: it is switched off"),
  },
});

const removeRoute = opsRoute({
  method: "post",
  path: "/api/visits/{id}/discount-code/remove",
  summary: "Take the code off a client's visit, before it is paid for, its link is made, or it is invoiced",
  request: { params: visitId },
  responses: {
    200: {
      description: "Taken off; its use stays on record, marked removed, and names what to put back",
      ...json(z.object({ use: z.uuid() }).strict()),
    },
    404: errorResponse("not_found: no such visit in the caller's cities, or it carries no code"),
    409: errorResponse("price_settled: it is paid for, its payment link is made, or it is invoiced"),
  },
});

const restoreRoute = opsRoute({
  method: "post",
  path: "/api/visits/{id}/discount-code/restore",
  summary: "Put back a code staff took off a client's visit, by the checks of entering it",
  request: {
    params: visitId,
    body: { required: true, ...json(z.object({ use: z.uuid() }).strict().openapi("DiscountCodeTakenOff")) },
  },
  responses: {
    204: { description: "Back on the visit, as a use of its own" },
    404: errorResponse(
      "not_found: no such visit in the caller's cities, no such code taken off it, or it is back already",
    ),
    409: errorResponse(
      "not_changeable: the visit's price is settled, it carries another code, or the code no longer applies to it",
    ),
  },
});

/** The field a request to make codes is refused for, beyond what its schema checks; null when it may be made. */
function makeRefusal(body: NewCodesBody, today: string): string | null {
  const count = body.count ?? 1;
  if (body.code !== undefined && !isCodeText(body.code)) return "code";
  if (body.code !== undefined && count > 1) return "count";
  const terms = termsRefusal({ kind: body.kind, value: body.value, cap: body.cap ?? null });
  if (terms !== null) return terms;
  if (new Set(body.covers).size !== body.covers.length) return "covers";
  if ((body.expires_on ?? null) !== null && (body.expires_on ?? "") < today) return "expires_on";
  // A batch is of single-use codes, one use each.
  if (count > 1 && body.max_uses !== 1) return "max_uses";
  return null;
}

const newCodesOf = (body: NewCodesBody): NewCodes => ({
  code: body.code ?? null,
  count: body.count ?? 1,
  kind: body.kind,
  value: body.value,
  cap: body.cap ?? null,
  covers: body.covers,
  expiresOn: body.expires_on ?? null,
  maxUses: body.max_uses ?? null,
  oncePerClient: body.once_per_client,
});

export function registerOpsDiscountCodes(app: App): void {
  registerCodeDelete(app);
  app.openapi(listRoute, async (c) => {
    const now = c.var.deps.now();
    const today = indiaDate(now);
    const [codes, totals] = await Promise.all([
      listCodes(c.env.DB, now, c.req.valid("query").code ?? null),
      codeTotals(c.env.DB, now, today),
    ]);
    return c.json({ today, batch_most: BATCH_MOST, listed_most: LISTED_MOST, codes: [...codes], totals }, 200);
  });

  app.openapi(makeRoute, async (c) => {
    const { requestId, deps } = c.var;
    const now = deps.now();
    const body = c.req.valid("json");
    const refused = makeRefusal(body, indiaDate(now));
    if (refused !== null) return refuse(c, "invalid_request", [refused]);
    const made = await makeCodes(c.env.DB, newCodesOf(body), { actor: actorOf(c), requestId, now });
    if (made.kind === "code_exists") return refuse(c, "code_exists");
    return c.json({ codes: [...made.codes] }, 201);
  });

  app.openapi(changeRoute, async (c) => {
    const { requestId, deps } = c.var;
    const now = deps.now();
    const body = c.req.valid("json");
    const refused = makeRefusal({ ...body, count: 1 }, indiaDate(now));
    if (refused !== null) return refuse(c, "invalid_request", [refused]);
    const terms = newCodesOf({ ...body, count: 1 });
    const changed = await changeCode(c.env.DB, c.req.valid("param").id, terms, { actor: actorOf(c), requestId, now });
    if (changed !== "changed") return refuse(c, changed);
    return c.body(null, 204);
  });

  app.openapi(offRoute, async (c) => {
    const { requestId, deps } = c.var;
    const change = { actor: actorOf(c), requestId, now: deps.now() };
    const switched = await switchOff(c.env.DB, c.req.valid("param").id, change);
    if (switched === "not_found") return refuse(c, "not_found");
    return c.body(null, 204);
  });

  app.openapi(enterRoute, async (c) => {
    const { requestId, log, deps } = c.var;
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "visit", id))) return refuse(c, "not_found");
    const by = { kind: "ops", actor: actorOf(c) } as const;
    const entered = await enterOnVisit(
      c.env.DB,
      { visitId: id, text: c.req.valid("json").code, by, requestId },
      deps.now(),
    );
    if (entered.kind === "not_applicable") {
      log.info("discount_code_refused", { appointment_id: id, reason: entered.reason });
      const refused = entered.reason === "switched_off" ? "code_off" : "code_not_applicable";
      return c.json(errorBody(refused, requestId), 422);
    }
    if (entered.kind === "not_found") return refuse(c, "not_found");
    if (entered.kind === "already_discounted") return refuse(c, "already_discounted");
    if (entered.kind !== "applied") return refuse(c, "price_settled");
    const onVisit = await codeOnVisit(c.env.DB, id);
    if (onVisit === null) return refuse(c, "not_found");
    return c.json({ code: onVisit.code, amount_off: onVisit.amountOff, given_by: onVisit.givenBy }, 200);
  });

  app.openapi(removeRoute, async (c) => {
    const { requestId, deps } = c.var;
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "visit", id))) return refuse(c, "not_found");
    const by = { kind: "ops", actor: actorOf(c) } as const;
    const removed = await takeOffVisit(c.env.DB, { visitId: id, by, requestId }, deps.now());
    if (removed === "price_settled") return refuse(c, "price_settled");
    if (typeof removed === "string") return refuse(c, "not_found");
    return c.json(removed, 200);
  });

  registerCodeRestores(app);
}

/** A code switched back on, and one put back on a visit. */
function registerCodeRestores(app: App): void {
  app.openapi(onRoute, async (c) => {
    const { requestId, deps } = c.var;
    const back = await switchOn(c.env.DB, c.req.valid("param").id, { actor: actorOf(c), requestId, now: deps.now() });
    return back === "restored" ? c.body(null, 204) : refuse(c, "not_found");
  });

  app.openapi(restoreRoute, async (c) => {
    const { requestId, deps } = c.var;
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "visit", id))) return refuse(c, "not_found");
    const by = { kind: "ops", actor: actorOf(c) } as const;
    const { use: useId } = c.req.valid("json");
    const back = await restoreOnVisit(c.env.DB, { visitId: id, useId, by, requestId }, deps.now());
    return back === "restored" ? c.body(null, 204) : refuse(c, back);
  });
}

/** Deleting a code made by mistake, apart from the changes above. */
function registerCodeDelete(app: App): void {
  app.openapi(deleteRoute, async (c) => {
    const { requestId, deps } = c.var;
    const deleted = await deleteCode(c.env.DB, c.req.valid("param").id, {
      actor: actorOf(c),
      requestId,
      now: deps.now(),
    });
    if (deleted === "not_found") return refuse(c, "not_found");
    if (deleted === "in_use") return refuse(c, "in_use");
    return c.body(null, 204);
  });
}
