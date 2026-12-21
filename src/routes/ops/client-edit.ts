// "Edit client" on a client's page (docs/decisions/0397-merging-two-clients.md): their name corrected, a second number
// taken off, and another record of theirs merged into this one, seen before it is done, by Care managers and admins
// alone; and their city and birth year, by Care, and by Growth for a lead (docs/decisions/0413-leads-for-growth.md).

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { letMergedFilesGo } from "../../domain/merging/merged-files.ts";
import { isMerged, mergeClients, recordsToMerge } from "../../domain/merging/merge.ts";
import { removeSecondNumber } from "../../domain/merging/second-number.ts";
import { renameClient } from "../../domain/clients/client-names.ts";
import { birthYearStatements } from "../../domain/clients/birth-year.ts";
import { serviceIntervalOf, serviceIntervalStatements } from "../../domain/clients/service-interval.ts";
import { citiesToFind, cityOfClient, isCityToSay, saidCityStatements } from "../../domain/clients/said-city.ts";
import { actorOf } from "../../http/audit.ts";
import { queueContactSync } from "../../http/contact-sync.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json, PersonNameSchema } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach } from "../../http/staff-access.ts";
import { failureReason } from "../../log.ts";
import { isBirthYear } from "../../policy/birth-year.ts";
import { isServiceEveryDays, serviceEveryMost } from "../../policy/packages.ts";
import {
  BirthYearSchema,
  CityOfClientSchema,
  ClientAddressSchema,
  clientAddressOf,
  clientId,
} from "../schemas/clients.ts";
import { ServiceEveryDaysSchema, ServiceEverySchema } from "../schemas/current-patch.ts";

const nameRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/name",
  summary: "Correct a client's name, in the CRM and in Books too",
  request: {
    params: clientId,
    body: { required: true, ...json(z.object({ name: PersonNameSchema }).strict().openapi("ClientName")) },
  },
  responses: {
    200: { description: "Their name now", ...json(z.object({ name: z.string() }).strict()) },
    400: errorResponse("invalid_request: not a name"),
    404: errorResponse("not_found: no such client within the caller's cities, or they were erased"),
  },
});

const citiesRoute = opsRoute({
  method: "get",
  path: "/api/cities/to-find",
  summary: "The cities a person may be said to be in: where we come, then every other in India",
  responses: {
    200: {
      description: "The cities",
      ...json(
        z
          .object({
            served: z.array(z.string()).openapi({ description: "Where we come, in the console's order." }),
            waitlist: z
              .array(z.object({ name: z.string(), state: z.union([z.string(), z.null()]), ours: z.boolean() }).strict())
              .openapi({ description: "Where we do not yet: those of ours first, then the rest by name." }),
          })
          .strict(),
      ),
    },
  },
});

const cityRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/city",
  summary: "Set the city a client is in, which their address's wins over",
  request: {
    params: clientId,
    body: {
      required: true,
      ...json(
        z
          .object({
            city: z.union([z.string().trim().min(1).max(60), z.null()]).openapi({
              description:
                "One of `GET /api/cities/to-find`, by its name, or elsewhere; null to go by their visits and pincodes. One " +
                "we do not serve puts them on its waitlist.",
            }),
          })
          .strict()
          .openapi("ClientCity"),
      ),
    },
  },
  responses: {
    200: { description: "Where they are now", ...json(CityOfClientSchema) },
    400: errorResponse("invalid_request: fields names city for none we know"),
    404: errorResponse("not_found: no such client within the caller's cities, or they were erased"),
  },
});

const FIGURES = {
  name: z.string().openapi({ description: "Empty for someone who gave none." }),
  mobile: z.string().openapi({ description: "The number they sign in with, E.164." }),
  second_numbers: z.array(z.string()).openapi({ description: "Their other numbers, E.164." }),
  visits: z.number().int().nonnegative().openapi({ description: "Those to come and those done." }),
  paid: z.number().int().openapi({ description: "In paise, less what was refunded." }),
};

const MergeRecordSchema = z
  .object({
    id: z.uuid(),
    ...FIGURES,
    client_since: z.union([z.iso.datetime(), z.null()]).openapi({ description: "When they first booked." }),
    lead_since: z.union([z.iso.datetime(), z.null()]).openapi({ description: "Null for a client." }),
    messages: z.number().int().nonnegative(),
    after: z
      .object({
        ...FIGURES,
        address: z
          .union([ClientAddressSchema, z.null()])
          .openapi({ description: "Where their visits will go; null where neither has an address." }),
      })
      .strict()
      .openapi({ description: "The client once merged, where this record is the one kept." }),
  })
  .strict()
  .openapi("RecordToMerge");

const twoRecords = z.object({ id: z.uuid(), other: z.uuid() });

const previewRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/merge/{other}",
  summary: "Two records of one client before they are merged: what each holds, and the client whichever is kept",
  request: { params: twoRecords },
  responses: {
    200: {
      description: "This record, then the other",
      ...json(z.object({ records: z.array(MergeRecordSchema) }).strict()),
    },
    404: errorResponse("not_found: either is nobody within the caller's cities, erased or merged, or both are one"),
  },
});

const mergeRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/merge",
  summary: "Merge another record of a client's into this one, for good. Invoices already issued are unchanged",
  request: {
    params: clientId,
    body: {
      required: true,
      ...json(
        z
          .object({
            other: z.uuid(),
            spoke_to_client: z.literal(true).openapi({
              description: "That staff spoke to the client on each number the two records hold; kept in the log.",
            }),
          })
          .strict()
          .openapi("ClientMerge"),
      ),
    },
  },
  responses: {
    200: {
      description: "Merged, now or by an earlier try of the same: the client's record",
      ...json(z.object({ id: z.uuid() }).strict()),
    },
    404: errorResponse("not_found: either is nobody within the caller's cities, erased or merged into another"),
    409: errorResponse(
      "visit_booked: both have visits to come, and in different cities, where one address must do; address_required: a visit to come of one's would go to the other's address, in another city, having none of its own",
    ),
    503: errorResponse("unavailable: the database is being restored; nothing was merged"),
  },
});

const birthYearRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/birth-year",
  summary: "Set the year a person was born, or take it off",
  request: {
    params: clientId,
    body: { required: true, ...json(z.object({ birth_year: BirthYearSchema }).strict().openapi("ClientBirthYear")) },
  },
  responses: {
    200: { description: "Their birth year now", ...json(z.object({ birth_year: BirthYearSchema }).strict()) },
    400: errorResponse("invalid_request: fields names birth_year for one before 1940, or of somebody under 18"),
    404: errorResponse("not_found: no such client within the caller's cities, or they were erased"),
  },
});

const serviceEveryRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/service-every",
  summary: "Set a client's own days between service visits, or follow their package again",
  request: {
    params: clientId,
    body: {
      required: true,
      ...json(z.object({ days: ServiceEveryDaysSchema }).strict().openapi("ClientServiceEvery")),
    },
  },
  responses: {
    200: { description: "How often they are serviced now", ...json(ServiceEverySchema) },
    400: errorResponse("invalid_request: fields names days for fewer than 7 or more than 90"),
    404: errorResponse("not_found: no such client within the caller's cities, or they were erased"),
  },
});

// The number is the only name it has, and no number goes in an address, so it is given up by a POST and not a DELETE.
const releaseNumberRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/second-number/release",
  summary: "Take a second number off a client: whoever writes from it next is a new lead, and its chat closes",
  request: {
    params: clientId,
    body: {
      required: true,
      ...json(
        z
          .object({ mobile: z.string().regex(/^\+\d{8,15}$/) })
          .strict()
          .openapi("SecondNumber"),
      ),
    },
  },
  responses: {
    200: {
      description: "The second numbers left them, E.164; unchanged where this was none of theirs",
      ...json(z.object({ second_numbers: z.array(z.string()) }).strict()),
    },
    404: errorResponse("not_found: no such client within the caller's cities, or they were erased"),
  },
});

/** Who acts on whom, and when, as each change here records it. */
const changeOf = (c: Context<AppEnv>, personId: string) => ({
  actor: actorOf(c),
  requestId: c.var.requestId,
  now: c.var.deps.now(),
  personId,
});

function registerCity(app: App): void {
  app.openapi(citiesRoute, async (c) => c.json(await citiesToFind(c.env.DB), 200));

  app.openapi(cityRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const { city } = c.req.valid("json");
    if (city !== null && !(await isCityToSay(c.env.DB, city))) return refuse(c, "invalid_request", ["city"]);
    await c.env.DB.batch(saidCityStatements(c.env.DB, { ...changeOf(c, id), city }));
    return c.json(await cityOfClient(c.env.DB, id), 200);
  });
}

/** Their birth year, and how often they are serviced. */
function registerAboutThem(app: App): void {
  app.openapi(birthYearRoute, async (c) => {
    const change = changeOf(c, c.req.valid("param").id);
    if ((await clientInReach(c, change.personId)) === null) return refuse(c, "not_found");
    const { birth_year: year } = c.req.valid("json");
    if (year !== null && !isBirthYear(year, change.now)) return refuse(c, "invalid_request", ["birth_year"]);
    await c.env.DB.batch(birthYearStatements(c.env.DB, { ...change, surface: "ops", year }));
    return c.json({ birth_year: year }, 200);
  });

  app.openapi(serviceEveryRoute, async (c) => {
    const change = changeOf(c, c.req.valid("param").id);
    if ((await clientInReach(c, change.personId)) === null) return refuse(c, "not_found");
    const { days } = c.req.valid("json");
    const { horizon } = (await opsInputs(c)).nextVisitDays;
    if (days !== null && !isServiceEveryDays(days, serviceEveryMost(horizon))) {
      return refuse(c, "invalid_request", ["days"]);
    }
    await c.env.DB.batch(serviceIntervalStatements(c.env.DB, { ...change, surface: "ops", days }));
    return c.json(await serviceIntervalOf(c.env.DB, change.personId, horizon), 200);
  });
}

export function registerOpsClientEdit(app: App): void {
  app.openapi(nameRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const { name } = c.req.valid("json");
    if (!(await renameClient(c.env.DB, { ...changeOf(c, id), name }))) return refuse(c, "not_found");
    await queueContactSync(c, id);
    return c.json({ name }, 200);
  });

  registerCity(app);

  registerAboutThem(app);

  app.openapi(releaseNumberRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const left = await removeSecondNumber(c.env.DB, { ...changeOf(c, id), mobileE164: c.req.valid("json").mobile });
    return c.json({ second_numbers: left }, 200);
  });

  app.openapi(previewRoute, async (c) => {
    const { id, other } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null || (await clientInReach(c, other)) === null)
      return refuse(c, "not_found");
    const records = await recordsToMerge(c.env.DB, [id, other], c.var.deps.now());
    if (records === null) return refuse(c, "not_found");
    const figures = (held: Omit<(typeof records)[number]["after"], "address">) => ({
      name: held.name,
      mobile: held.mobile,
      second_numbers: [...held.secondNumbers],
      visits: held.visits,
      paid: held.paid,
    });
    return c.json(
      {
        records: records.map((record) => ({
          id: record.id,
          ...figures(record),
          client_since: record.clientSince,
          lead_since: record.leadSince,
          messages: record.messages,
          after: {
            ...figures(record.after),
            address: record.after.address === null ? null : clientAddressOf(record.after.address),
          },
        })),
      },
      200,
    );
  });

  app.openapi(mergeRoute, async (c) => {
    const db = c.env.DB;
    const pair = { kept: c.req.valid("param").id, merged: c.req.valid("json").other };
    if ((await clientInReach(c, pair.kept)) === null) return refuse(c, "not_found");
    const again = await isMerged(db, pair);
    if (!again && (await clientInReach(c, pair.merged)) === null) return refuse(c, "not_found");
    const now = c.var.deps.now();
    const outcome = await mergeClients(db, { ...pair, actor: actorOf(c), requestId: c.var.requestId, now });
    if (outcome === "gone") return refuse(c, "not_found");
    if (outcome !== "merged") return refuse(c, outcome);
    try {
      await letMergedFilesGo(c.env, pair, now);
    } catch (error) {
      // The merge stands; the hourly pass deletes what is left (../../domain/merging/late-rows.ts).
      c.var.log.error("merged_files_left", { merged: pair.merged, reason: failureReason(error) });
    }
    await queueContactSync(c, pair.kept);
    return c.json({ id: pair.kept }, 200);
  });
}
