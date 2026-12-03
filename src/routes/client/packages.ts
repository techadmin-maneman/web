// GET /api/packages: the packages a client compares in their app, priced for them in their city as a technician's
// Options price them (src/domain/field/job-options.ts), from tomorrow, the first day a price change or a visit can be on.
// A client is given no price before their consultation (docs/decisions/0361-prices-after-the-consultation.md).

import { z } from "@hono/zod-openapi";
import { cityOfPerson } from "../../domain/cities/cities.ts";
import { packageOptions, type PackageOption } from "../../domain/field/job-options.ts";
import { hasBeenConsulted } from "../../domain/visits/client-visits.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientRoute } from "../../http/session-routes.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import { partsOf } from "../../policy/packages.ts";
import { PricePartsSchema, PriceSchema } from "../schemas/booking.ts";

const PackageSchema = z
  .object({
    code: z.string(),
    name: z.string(),
    description: z.union([z.string(), z.null()]),
    first_fit: z.union([PriceSchema, z.null()]).openapi({
      description:
        "The hair system made to the client where their profile matches one, else the cheapest, and the service " +
        "visit; null before the client's consultation, as is every price here.",
    }),
    first_fit_parts: z.union([PricePartsSchema, z.null()]),
    service: z.union([PriceSchema, z.null()]).openapi({ description: "Its service visit." }),
    service_every_days: z.number().int().openapi({ description: "Days from a visit to the service visit after it." }),
    replacement: z
      .union([PriceSchema, z.null()])
      .openapi({ description: "Its replacement as sold, the service visit with it." }),
    replacement_parts: z.union([PricePartsSchema, z.null()]),
    replace_after_months: z.number().int().openapi({ description: "Months from a fit to its replacement." }),
  })
  .strict()
  .openapi("ClientPackage");

const packagesRoute = clientRoute({
  method: "get",
  path: "/api/packages",
  summary: "The packages on sale from tomorrow, in ops' order, priced for the client in their city",
  responses: {
    200: {
      description: "The packages",
      ...json(
        z
          .object({ packages: z.array(PackageSchema) })
          .strict()
          .openapi("ClientPackages"),
      ),
    },
    401: errorResponse("session_required"),
  },
});

export function registerClientPackages(app: App): void {
  app.openapi(packagesRoute, async (c) => {
    const personId = clientOf(c).subjectId;
    const db = c.env.DB;
    const on = addDays(indiaDate(c.var.deps.now()), 1);
    const [consulted, city] = await Promise.all([hasBeenConsulted(db, personId), cityOfPerson(db, personId)]);
    const options = await packageOptions(db, { personId, on, city });
    return c.json({ packages: options.map((option) => (consulted ? priced(option) : unpriced(option))) }, 200);
  });
}

/** A package as a client consulted reads it: each price, and a first fit's and a replacement's in its parts. */
const priced = (option: PackageOption) => ({
  ...option,
  first_fit_parts: partsOf(option.first_fit, option.service),
  replacement_parts: partsOf(option.replacement, option.service),
});

/** A package before the client's consultation: what it is, how long it lasts and how often it is serviced. */
const unpriced = (option: PackageOption) => ({
  ...option,
  first_fit: null,
  first_fit_parts: null,
  service: null,
  replacement: null,
  replacement_parts: null,
});
