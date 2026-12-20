// The service area in the console (./settings.ts): every pincode, its city, whether we go there and who waits there;
// which pincodes we go to and what their areas are called; and a pincode added unserved. Serving a pincode
// launches it (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { opsRoute } from "../../http/session-routes.ts";
import { activeWithinReach } from "../../http/active-within-reach.ts";
import { z } from "@hono/zod-openapi";
import { addPincode, serviceArea, setServiceArea } from "../../domain/clients/service-area.ts";
import { deletePincode } from "../../domain/clients/pincode-delete.ts";
import { cityOfPincode } from "../../domain/cities/cities.ts";
import { waitingByCity } from "../../domain/booking/waitlist.ts";
import { listCities, switchedOffCities } from "../../domain/cities/cities.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { queuePacedMessages } from "../../http/queue-message.ts";
import { permits, routeReach } from "../../http/staff-access.ts";
import { reachesCity } from "../../policy/access.ts";
import { AREA_NAME, NEIGHBOURHOODS_MAX } from "../../policy/area-names.ts";
import { AreaSchema } from "../schemas/service-area.ts";

const serviceAreaRoute = opsRoute({
  method: "get",
  path: "/api/service-area",
  summary: "Every pincode we hold, its city, and whether a technician goes there",
  responses: {
    200: {
      description: "Pincodes",
      ...json(
        z
          .object({
            pincodes: z.array(AreaSchema),
            cities_waiting: z
              .array(z.object({ city: z.string(), waiting: z.number().int(), to_alert: z.number().int() }).strict())
              .openapi({
                description:
                  "Those who gave a city and no pincode, still to hear of a launch there: the first in it tells those who agreed.",
              }),
            cities: z.array(z.string()).openapi({ description: "Our cities, which a pincode added must be in." }),
            off_cities: z.array(z.string()).openapi({
              description: "Cities switched off, not served or not offered: serving a pincode in one switches it on.",
            }),
            active_clients: z
              .record(z.string(), z.number().int())
              .openapi({ description: "Clients whose stage is active, by pincode; a pincode with none is left out." }),
          })
          .strict(),
      ),
    },
  },
});

const addPincodeRoute = opsRoute({
  method: "post",
  path: "/api/pincodes",
  summary: "Add a pincode the service area does not hold, unserved, in one of our cities",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            pincode: z.string().regex(/^[1-8]\d{5}$/),
            area: z.string().trim().regex(AREA_NAME).openapi({ description: "What messages call the area." }),
            city: z.string().trim().min(1).max(60),
          })
          .strict()
          .openapi("NewPincode"),
      ),
    },
  },
  responses: {
    201: { description: "The pincode, as the service area now lists it", ...json(AreaSchema) },
    400: errorResponse("invalid_request: fields names the box refused, city for a city that is not one of ours"),
    403: errorResponse("access_required, or not_permitted: the city is outside the caller's Growth MANAGE"),
    409: errorResponse("pincode_held: the service area holds that pincode already"),
  },
});

const deletePincodeRoute = opsRoute({
  method: "delete",
  path: "/api/pincodes/{pin}",
  summary: "A pincode deleted, while we do not go there and no client, visit, waitlist or launch names it",
  request: { params: z.object({ pin: z.string().regex(/^[1-8]\d{5}$/) }) },
  responses: {
    204: { description: "Deleted" },
    403: errorResponse("access_required, or not_permitted: its city is outside the caller's Growth MANAGE"),
    404: errorResponse("not_found: the service area does not hold it"),
    409: errorResponse("in_use: we go there, or something names it; stop serving it instead"),
  },
});

const setServiceAreaRoute = opsRoute({
  method: "post",
  path: "/api/service-area",
  summary: "Which pincodes we go to, and from when. Only the pincodes named change",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            changes: z
              .array(
                z
                  .object({
                    pincode: z.string().regex(/^[1-8]\d{5}$/),
                    served: z.boolean(),
                    launch_on: z.union([z.iso.date(), z.null()]),
                    area: z.string().trim().regex(AREA_NAME).optional().openapi({
                      description: "A better name for the area than its post office's. Left out, the name stays.",
                    }),
                    neighbourhoods: z
                      .array(z.string().trim().regex(AREA_NAME))
                      .max(NEIGHBOURHOODS_MAX)
                      .refine((names) => new Set(names).size === names.length, "each name once")
                      .optional()
                      .openapi({
                        description:
                          "The names people know it by, which the site lists and /book matches (ADR 0347). " +
                          "Left out, they stay; an empty list clears them.",
                      }),
                  })
                  .strict(),
              )
              .min(1)
              .max(500),
            not_ready_reason: z
              .string()
              .trim()
              .min(1)
              .max(300)
              .optional()
              .openapi({
                description:
                  "Why a pincode is served in a city not ready to launch (no one trained to fit, or no stockroom). " +
                  "A national Admin's to give.",
              }),
          })
          .strict()
          .openapi("ServiceAreaChange"),
      ),
    },
  },
  responses: {
    200: {
      description: "What changed",
      ...json(
        z
          .object({
            changed: z.number().int(),
            served: z.number().int(),
            alerted: z
              .number()
              .int()
              .openapi({ description: "Launch alerts queued for the pincodes it began serving." }),
          })
          .strict(),
      ),
    },
    400: errorResponse(
      "invalid_request: fields names a pincode we do not hold. launch_in_future: fields names a pincode it would " +
        "serve from a day still to come. no_service_area: it would leave none served",
    ),
    409: errorResponse(
      "no_technician: fields names a pincode it would begin serving in a city no active technician out of training " +
        "works in. " +
        "not_ready: in a city with no one trained to fit or no stockroom, unless an Admin gives a reason",
    ),
  },
});

export function registerOpsServiceArea(app: App): void {
  app.openapi(serviceAreaRoute, async (c) => {
    const [pincodes, waiting, cities, off, active, here] = await Promise.all([
      serviceArea(c.env.DB),
      waitingByCity(c.env.DB),
      listCities(c.env.DB),
      switchedOffCities(c.env.DB),
      activeWithinReach(c, "pincode", { level: "view", area: "growth" }),
      routeReach(c),
    ]);
    return c.json(
      {
        pincodes: pincodes.filter((each) => reachesCity(here, each.city)),
        cities_waiting: waiting.filter((each) => reachesCity(here, each.city)),
        cities: cities.map((city) => city.name).filter((city) => reachesCity(here, city)),
        off_cities: off.filter((city) => reachesCity(here, city)),
        active_clients: Object.fromEntries(active),
      },
      200,
    );
  });

  app.openapi(setServiceAreaRoute, async (c) => {
    const body = c.req.valid("json");
    const notReadyReason = body.not_ready_reason ?? null;
    // Serving a city not ready to launch is a national Admin's call.
    if (notReadyReason !== null && !(await permits(c, { level: "manage", area: "settings_business" }))) {
      return refuse(c, "not_permitted");
    }
    const result = await setServiceArea(c.env.DB, {
      notReadyReason,
      changes: body.changes,
      actor: actorOf(c),
      requestId: c.var.requestId,
      now: c.var.deps.now(),
    });
    if ("kind" in result) {
      c.var.log.warn("service_area_refused", { reason: result.kind });
      if (result.kind === "empty_area") return refuse(c, "no_service_area");
      if (result.kind === "launch_in_future") {
        return refuse(c, "launch_in_future", result.pincodes);
      }
      if (result.kind === "no_technician") return refuse(c, "no_technician", result.pincodes);
      if (result.kind === "not_ready") return refuse(c, "not_ready", result.pincodes);
      return refuse(c, "invalid_request", result.pincodes);
    }
    await queuePacedMessages(c, result.alerts);
    return c.json({ changed: result.changed.length, served: result.served, alerted: result.alerts.length }, 200);
  });

  app.openapi(addPincodeRoute, async (c) => {
    const pincode = c.req.valid("json");
    // Whether we serve a pincode is no secret, as the site says so to anyone, so one elsewhere is refused, not hidden.
    if (!reachesCity(await routeReach(c), pincode.city)) {
      return refuse(c, "not_permitted");
    }
    const added = await addPincode(c.env.DB, {
      pincode,
      actor: actorOf(c),
      requestId: c.var.requestId,
      now: c.var.deps.now(),
    });
    if (added === "held") return refuse(c, "pincode_held");
    if (added === "unknown_city") return refuse(c, "invalid_request", ["city"]);
    return c.json(added, 201);
  });

  app.openapi(deletePincodeRoute, async (c) => {
    const { pin } = c.req.valid("param");
    const city = await cityOfPincode(c.env.DB, pin);
    if (city === null) return refuse(c, "not_found");
    if (!reachesCity(await routeReach(c), city)) return refuse(c, "not_permitted");
    const change = { pincode: pin, city, actor: actorOf(c), requestId: c.var.requestId };
    const deleted = await deletePincode(c.env.DB, change, c.var.deps.now());
    return deleted === "deleted" ? c.body(null, 204) : refuse(c, "in_use");
  });
}
