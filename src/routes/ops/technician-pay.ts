// What technicians are paid for each visit, behind Access (Finance; docs/decisions/0122-technician-pay-per-visit.md).
//
// Grades and every city's rates are national: they need a national Finance grant. A city's own rate, and a
// technician's grade, keep to the caller's cities.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { listCities } from "../../domain/cities/cities.ts";
import {
  addGrade,
  deleteGrade,
  MAX_VISIT_PAY,
  renameGrade,
  setRate,
  setTechnicianGrade,
  technicianPay,
  VISIT_PAY_KINDS,
} from "../../domain/field/technician-pay.ts";
import { payStatement } from "../../domain/field/pay-statement.ts";
import { payrollSent } from "../../domain/hr/payroll-inputs.ts";
import { PayrollSendSchema } from "../schemas/payroll.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { routeReach, withinRouteReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { reachesCity } from "../../policy/access.ts";

/** A grade's name: a letter or a digit first, then letters, digits, spaces and . , ' ( ) & / -. */
const GRADE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,'()&/-]{0,39}$/u;

const KindSchema = z.enum(VISIT_PAY_KINDS).openapi({
  description:
    "consultation, one_visit (a consultation and fit in one visit), first_fit, service, replacement, no_show.",
});

const RateSchema = z
  .object({
    grade_id: z.uuid(),
    city: z.union([z.string(), z.null()]).openapi({ description: "One city's rate; null for every city." }),
    kind: KindSchema,
    amount: z
      .union([z.number().int(), z.null()])
      .openapi({ description: "Paise; null from that date for no rate of its own." }),
    effective_from: z.iso.date(),
    set_by: z.string(),
    set_at: z.iso.datetime(),
  })
  .strict();

const PaySchema = z
  .object({
    today: z.iso.date().openapi({ description: "India's date, the first a rate may start from." }),
    kinds: z.array(KindSchema),
    cities: z.array(z.string()).openapi({ description: "The cities a rate may be set for alone, within reach." }),
    max_amount: z.number().int().openapi({ description: "The most one visit may pay, in paise." }),
    grades: z.array(
      z
        .object({
          id: z.uuid(),
          name: z.string(),
          technicians: z.number().int().openapi({ description: "Active technicians on it." }),
        })
        .strict(),
    ),
    technicians: z.array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          city: z.union([z.string(), z.null()]),
          grade_id: z.union([z.uuid(), z.null()]),
        })
        .strict(),
    ),
    rates: z.array(RateSchema).openapi({ description: "The rates in force today, and every one set to start later." }),
    rate_history: z.array(RateSchema).openapi({ description: "Every rate set, the latest start first." }),
    grade_history: z
      .array(
        z
          .object({
            technician_id: z.string(),
            grade_id: z
              .union([z.uuid(), z.null()])
              .openapi({ description: "Null takes the grade away from that day." }),
            effective_from: z.iso.date(),
            set_by: z.string(),
            set_at: z.iso.datetime(),
          })
          .strict(),
      )
      .openapi({ description: "Each technician's grades by the day each applies from, the latest first." }),
  })
  .strict()
  .openapi("TechnicianPay");

const ok = { description: "The pay as it now stands", ...json(PaySchema) };
/** The pay, and what a dated figure wrote over: in force on its day, `on_day` where it was set from that very day. */
const okAfter = <T extends z.ZodType>(was: T) => ({
  description: "The pay as it now stands, and what was written over",
  ...json(
    PaySchema.extend({ replaced: z.object({ was: z.union([was, z.null()]), on_day: z.boolean() }).strict() }).strict(),
  ),
});
const GradeName = z.object({ name: z.string().trim().regex(GRADE_NAME) }).strict();
const GradeId = z.object({ id: z.uuid() });

const StatementSchema = z
  .object({
    month: z.string().openapi({ example: "2026-11" }),
    lines: z.array(
      z
        .object({
          technician_id: z.string(),
          technician: z.string(),
          city: z.union([z.string(), z.null()]).openapi({ description: "The visit's city." }),
          kind: KindSchema,
          visits: z.number().int(),
          rate: z
            .union([z.number().int(), z.null()])
            .openapi({ description: "Paise a visit; null where none was in force." }),
          amount: z
            .union([z.number().int(), z.null()])
            .openapi({ description: "Paise in all; null where no rate was in force." }),
        })
        .strict(),
    ),
    payroll: z.union([PayrollSendSchema, z.null()]).openapi({
      description: "The month's last send to Frappe HR's payroll; null where it has not gone, or for a city's reach.",
    }),
  })
  .strict()
  .openapi("PayStatement", {
    description:
      "Each technician's visits closed in the month, by kind and city, at the rate in force on each one's day.",
  });

const statementRoute = opsRoute({
  method: "get",
  path: "/api/technician-pay/statement",
  summary: "What each technician earned in a month at their rates per visit",
  request: { query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }) },
  responses: {
    200: { description: "The month's statement", ...json(StatementSchema) },
    400: errorResponse("invalid_request: month is YYYY-MM"),
  },
});

const listRoute = opsRoute({
  method: "get",
  path: "/api/technician-pay",
  summary: "The grades, each technician's grade, and the rates per visit",
  responses: { 200: ok },
});

const addGradeRoute = opsRoute({
  method: "post",
  path: "/api/technician-pay/grades",
  summary: "Add a grade",
  request: { body: { required: true, ...json(GradeName.openapi("PayGradeAdd")) } },
  responses: {
    200: ok,
    400: errorResponse("invalid_request: fields names name"),
    409: errorResponse("taken: a grade has that name"),
  },
});

const renameGradeRoute = opsRoute({
  method: "patch",
  path: "/api/technician-pay/grades/{id}",
  summary: "Rename a grade",
  request: { params: GradeId, body: { required: true, ...json(GradeName.openapi("PayGradeRename")) } },
  responses: {
    200: ok,
    400: errorResponse("invalid_request: fields names name"),
    404: errorResponse("not_found"),
    409: errorResponse("taken: another grade has that name"),
  },
});

const deleteGradeRoute = opsRoute({
  method: "post",
  path: "/api/technician-pay/grades/{id}/delete",
  summary: "Delete a grade no technician holds and no rate has named",
  request: { params: GradeId },
  responses: {
    200: ok,
    404: errorResponse("not_found"),
    409: errorResponse("in_use: a technician holds it, or a rate has named it"),
  },
});

const setRateRoute = opsRoute({
  method: "post",
  path: "/api/technician-pay/rates",
  summary: "Set a grade's rate for a kind of visit, for every city or one, from today or later",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            grade_id: z.uuid(),
            city: z.union([z.string().min(1).max(60), z.null()]),
            kind: KindSchema,
            amount: z
              .union([z.number().int().min(0).max(MAX_VISIT_PAY), z.null()])
              .openapi({ description: "Paise; null for no rate of its own from that date." }),
            from: z.iso.date(),
          })
          .strict()
          .openapi("PayRateSet"),
      ),
    },
  },
  responses: {
    200: okAfter(z.number().int()),
    400: errorResponse("invalid_request: fields names from when it is before today, and city when it is not ours"),
    403: errorResponse("not_permitted: every city's rate, and Finance does not reach every city for the caller"),
    404: errorResponse("not_found: no such grade, or a city outside the caller's"),
  },
});

const gradeOfRoute = opsRoute({
  method: "post",
  path: "/api/technician-pay/technicians/{id}",
  summary: "Give a technician a grade, or take theirs away",
  request: {
    params: z.object({ id: z.string().min(1).max(64) }),
    body: {
      required: true,
      ...json(
        z
          .object({
            grade_id: z.union([z.uuid(), z.null()]),
            from: z.iso
              .date()
              .optional()
              .openapi({ description: "India's date it applies from, today or later; today if left out." }),
          })
          .strict()
          .openapi("TechnicianPayGrade"),
      ),
    },
  },
  responses: {
    200: okAfter(z.uuid()),
    400: errorResponse("invalid_request: a start before today"),
    404: errorResponse("not_found: no such technician in the caller's cities, or no such grade"),
  },
});

/** The pay as the caller may see it: every technician, their grades and the city rates within their reach. */
async function list(c: Context<AppEnv>) {
  const reach = await routeReach(c);
  const today = indiaDate(c.var.deps.now());
  const [pay, cities] = await Promise.all([technicianPay(c.env.DB, today), listCities(c.env.DB)]);
  const technicians = pay.technicians.filter((technician) => reachesCity(reach, technician.city));
  const reached = new Set(technicians.map((technician) => technician.id));
  const inReach = (rate: { readonly city: string | null }) => rate.city === null || reachesCity(reach, rate.city);
  return {
    today,
    kinds: [...VISIT_PAY_KINDS],
    cities: cities.map((city) => city.name).filter((city) => reachesCity(reach, city)),
    max_amount: MAX_VISIT_PAY,
    grades: pay.grades,
    technicians,
    rates: pay.rates.filter(inReach),
    rate_history: pay.rate_history.filter(inReach),
    grade_history: pay.grade_history.filter((each) => reached.has(each.technician_id)),
  };
}

export function registerOpsTechnicianPay(app: App): void {
  const change = (c: Context<AppEnv>) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

  app.openapi(listRoute, async (c) => c.json(await list(c), 200));

  app.openapi(statementRoute, async (c) => {
    const { month } = c.req.valid("query");
    const [reach, lines, payroll] = await Promise.all([
      routeReach(c),
      payStatement(c.env.DB, month),
      payrollSent(c.env.DB, month),
    ]);
    // The month's send is national and names technicians of every city, so a city's reach sees its lines alone.
    const sent = reach.kind === "everywhere" ? payroll : null;
    return c.json({ month, lines: lines.filter((line) => reachesCity(reach, line.city)), payroll: sent }, 200);
  });

  app.openapi(addGradeRoute, async (c) => {
    const added = await addGrade(c.env.DB, { ...change(c), name: c.req.valid("json").name });
    if (added === "taken") return refuse(c, "taken");
    return c.json(await list(c), 200);
  });

  app.openapi(renameGradeRoute, async (c) => {
    const renamed = await renameGrade(c.env.DB, {
      ...change(c),
      id: c.req.valid("param").id,
      name: c.req.valid("json").name,
    });
    if (renamed === "not_found") return refuse(c, "not_found");
    if (renamed === "taken") return refuse(c, "taken");
    return c.json(await list(c), 200);
  });

  app.openapi(deleteGradeRoute, async (c) => {
    const deleted = await deleteGrade(c.env.DB, { ...change(c), id: c.req.valid("param").id });
    if (deleted === "not_found") return refuse(c, "not_found");
    if (deleted === "in_use") return refuse(c, "in_use");
    return c.json(await list(c), 200);
  });

  app.openapi(setRateRoute, async (c) => {
    const body = c.req.valid("json");
    if (body.from < indiaDate(c.var.deps.now())) return refuse(c, "invalid_request", ["from"]);
    const reach = await routeReach(c);
    if (body.city === null && reach.kind !== "everywhere") return refuse(c, "not_permitted");
    if (body.city !== null) {
      if (!(await listCities(c.env.DB)).some((city) => city.name === body.city)) {
        return refuse(c, "invalid_request", ["city"]);
      }
      if (!reachesCity(reach, body.city)) return refuse(c, "not_found");
    }
    const replaced = await setRate(c.env.DB, {
      ...change(c),
      gradeId: body.grade_id,
      city: body.city,
      kind: body.kind,
      amount: body.amount,
      from: body.from,
    });
    if (replaced === "not_found") return refuse(c, "not_found");
    return c.json({ ...(await list(c)), replaced }, 200);
  });

  app.openapi(gradeOfRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const today = indiaDate(c.var.deps.now());
    const from = body.from ?? today;
    if (from < today) return refuse(c, "invalid_request", ["from"]);
    if (!(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");
    const replaced = await setTechnicianGrade(c.env.DB, {
      ...change(c),
      technicianId: id,
      gradeId: body.grade_id,
      from,
      today,
    });
    if (replaced === "not_found") return refuse(c, "not_found");
    return c.json({ ...(await list(c)), replaced }, 200);
  });
}
