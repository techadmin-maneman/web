// One client's record on the ops surface behind Access (docs/decisions/0031-access-and-audit.md). Finding a client is here; each section of their page has its file beside
// it: the record (./client-record.ts), the photographs (./client-photos.ts) and the consents (./client-consents.ts).
//
// A client is always found by their ID. What ops search with goes in a request
// body, never in a path, so that a number stays out of URLs, referrers and logs.
// Each route keeps to the caller's cities: a client elsewhere is not found.
//
// The records are the ones the client reads of themselves, through the same
// domain functions, so the two surfaces cannot drift apart. Of an erased person,
// the record answers only what is kept: when they were erased, their visits
// and their money. Every other route here does not find them: their photographs, address and details are gone (ADR 0049).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import {
  CLIENT_VIEWS,
  CLIENTS_PER_PAGE,
  LAST_VISITS,
  listClients,
  narrowingChoices,
  type ListedClient,
} from "../../domain/clients/client-list.ts";
import { CLIENT_STAGES } from "../../domain/clients/client-stage.ts";
import { CLIENTS_FOUND, findClients, type FoundClient } from "../../domain/clients/find-clients.ts";
import { reachBinding } from "../../domain/clients/places.ts";
import type { App } from "../../http/context.ts";
import { stageDays } from "../../http/ops-inputs.ts";
import { clientsWaitedOn } from "../../http/task-board.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { countOf, CursorQuery, cursorOf, NextCursor } from "../../http/paging.ts";
import { clientInReach, routeReach, withinRouteReach, type PersonRow } from "../../http/staff-access.ts";
import { INDIAN_MOBILE_PATTERN, toE164 } from "../../lib/mobile.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";
import { ClientSearchSchema, searchOf } from "../schemas/client-search.ts";
import { unknownClient } from "../schemas/clients.ts";
import { ListedOwnPatchSchema } from "../schemas/current-patch.ts";
import { clientCities } from "../../domain/cities/cities.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

const UnderWay = z.boolean().openapi({ description: "Whether a visit of theirs has begun and is not yet closed." });
const Stage = z.enum(CLIENT_STAGES).openapi({
  description:
    "How far along they are: a lead, consulted, fitted, or active while within their service cadence and its grace.",
});
const searchRoute = opsRoute({
  method: "post",
  path: "/api/clients/search",
  summary: "Find a client by mobile number. A POST, so the number stays out of the URL",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({ mobile: z.string().regex(INDIAN_MOBILE_PATTERN) })
          .strict()
          .openapi("ClientSearch"),
      ),
    },
  },
  responses: {
    200: {
      description: "The client, to open their page with",
      ...json(z.object({ id: z.uuid(), name: z.string(), mobile: z.string() }).strict()),
    },
    400: errorResponse("invalid_request: not an Indian mobile number"),
    404: unknownClient,
  },
});

const findRoute = opsRoute({
  method: "post",
  path: "/api/clients/find",
  summary:
    "Find clients by part of a name, or four or more digits of a number. A POST, so the words stay out of the URL",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            text: ClientSearchSchema,
            beside: z
              .uuid()
              .optional()
              .openapi({ description: "A client whose other record is looked for: left out, and compared with." }),
            clients_only: z
              .boolean()
              .optional()
              .openapi({ description: "Only those who have been fitted, whom Clients lists; leads too, left out." }),
          })
          .strict()
          .openapi("ClientFind"),
      ),
    },
  },
  responses: {
    200: {
      description: "The clients it matches in the caller's cities, by name",
      ...json(
        z
          .object({
            clients: z.array(
              z
                .object({
                  id: z.uuid(),
                  name: z.string(),
                  mobile: z.string(),
                  stage: Stage,
                  not_a_client: z.boolean().openapi({ description: "Whether Care marked them not a client." }),
                  in_clients: z.boolean().openapi({
                    description:
                      "Whether Clients lists them, having been fitted; Leads lists anyone else not marked not a client.",
                  }),
                  next_visit: z.union([z.iso.datetime(), z.null()]).openapi({
                    description: "When the client's next visit not yet closed starts; null for none.",
                  }),
                  under_way: UnderWay,
                  second_number: z.union([z.string(), z.null()]).openapi({
                    description: "The number typed, where it is a second one of theirs; null otherwise.",
                  }),
                  city: z.union([z.string(), z.null()]),
                  same_address: z
                    .boolean()
                    .openapi({ description: "Whether they live where the client `beside` does; false without one." }),
                })
                .strict(),
            ),
            more: z.boolean().openapi({ description: `More than ${String(CLIENTS_FOUND)} match: narrow the search.` }),
          })
          .strict()
          .openapi("ClientsFound"),
      ),
    },
    400: errorResponse("invalid_request: fewer than two letters or four digits"),
  },
});

const listRoute = opsRoute({
  method: "get",
  path: "/api/clients",
  summary:
    "Everyone in the caller's cities who has been fitted, the soonest next visit first, then those with none, newest first",
  request: {
    query: z.object({
      view: z
        .enum(CLIENT_VIEWS)
        .optional()
        .openapi({
          description:
            "Those with a visit to come, those with none to come, or those a task on the caller's board waits on; " +
            "every client, left out.",
        }),
      city: z.string().trim().min(1).max(60).optional(),
      source: z.enum(CHANNEL_CODES).optional().openapi({ description: "The channel that brought them." }),
      package: z.string().max(60).optional().openapi({ description: "One of `packages`, by its code." }),
      care_person: z.string().max(320).optional().openapi({ description: "One of `care_people`, by e-mail." }),
      last_visit: z.enum(LAST_VISITS).optional().openapi({
        description: "When their last visit was done: in the last 30 days, 31 to 90 days ago, or longer ago.",
      }),
      joined_from: z.iso.date().optional().openapi({ description: "India's day they were first on record, or after." }),
      joined_to: z.iso.date().optional().openapi({ description: "That day, or before." }),
      link: z.uuid().optional().openapi({
        description: "One of `links`, by its ID: those who came through it at least, by a visit to the site or a chat.",
      }),
      hair_patch: z.literal("own").optional().openapi({ description: "Those who wear another brand's hair patch." }),
      cursor: CursorQuery,
    }),
  },
  responses: {
    200: {
      description: "A page of the list",
      ...json(
        z
          .object({
            clients: z.array(
              z
                .object({
                  id: z.uuid(),
                  name: z.string(),
                  mobile: z.string(),
                  stage: Stage,
                  city: z.union([z.string(), z.null()]).openapi({
                    description: "Their address's city, else where they last booked or asked to be told.",
                  }),
                  next_visit: z.union([z.iso.datetime(), z.null()]),
                  under_way: UnderWay,
                  package: z.union([z.string(), z.null()]).openapi({
                    description:
                      "The package they are on, by name; null before they book a first fit or ops choose one.",
                  }),
                  paid: z
                    .number()
                    .int()
                    .openapi({ description: "What they have paid, less what was refunded, in paise." }),
                  own_patch: z.union([ListedOwnPatchSchema, z.null()]).openapi({
                    description: "Their own hair patch, narrowed to those who wear one; null otherwise.",
                  }),
                })
                .strict(),
            ),
            counts: z
              .union([
                z
                  .object({
                    all: z.number().int().nonnegative(),
                    booked: z.number().int().nonnegative(),
                    nothing_booked: z.number().int().nonnegative(),
                    needs: z.union([z.number().int().nonnegative(), z.null()]).openapi({
                      description: "Those a task waits on; null where the board was read only in part.",
                    }),
                  })
                  .strict(),
                z.null(),
              ])
              .openapi({
                description: "How many in the city asked for each view holds; on the first page, else null.",
              }),
            next_cursor: NextCursor.openapi({
              description: `The next page of ${String(CLIENTS_PER_PAGE)}; null on the last.`,
            }),
            cities: z.array(z.string()).openapi({ description: "The cities served that the caller reaches, by name." }),
            packages: z.array(z.object({ code: z.string(), name: z.string() }).strict()),
            care_people: z.array(z.string()).openapi({ description: "Whoever is a client's Care person, by e-mail." }),
            links: z.array(z.object({ id: z.uuid(), name: z.string() }).strict()).openapi({
              description: "The campaign links someone we know in the caller's cities came through, by name.",
            }),
          })
          .strict()
          .openapi("ClientList"),
      ),
    },
    400: errorResponse("invalid_request: a cursor this list did not give"),
  },
});

/** A client as the list answers them. */
const listedBody = (client: ListedClient) => ({
  id: client.id,
  name: client.name,
  mobile: client.mobile,
  stage: client.stage,
  city: client.city,
  next_visit: client.nextVisit,
  under_way: client.underWay,
  package: client.packageName,
  paid: client.paid,
  own_patch: client.ownPatch,
});

/** A client as a search answers them. */
const foundBody = (client: FoundClient) => ({
  id: client.id,
  name: client.name,
  mobile: client.mobile,
  stage: client.stage,
  not_a_client: client.notAClient,
  in_clients: client.inClients,
  next_visit: client.nextVisit,
  under_way: client.underWay,
  second_number: client.secondNumber,
  city: client.city,
  same_address: client.sameAddress,
});

export function registerOpsClients(app: App): void {
  app.openapi(listRoute, async (c) => {
    const { view, city, cursor, ...asked } = c.req.valid("query");
    const page = countOf(cursor);
    if (page === null) return refuse(c, "invalid_request");
    const reach = reachBinding(await routeReach(c));
    // The board is read for the first page's count of those a task waits on, and for every page of that view.
    const [days, waited] = await Promise.all([
      stageDays(c),
      page === 0 || view === "needs" ? clientsWaitedOn(c, city) : null,
    ]);
    const narrowed = {
      ...{ source: asked.source, package: asked.package, carePerson: asked.care_person, lastVisit: asked.last_visit },
      ...{ joinedFrom: asked.joined_from, joinedTo: asked.joined_to, link: asked.link },
      ownPatch: asked.hair_patch === "own",
    };
    const [listed, served, offered] = await Promise.all([
      listClients(c.env.DB, { view, needs: waited?.ids, city, page, reach, days, narrowed }),
      clientCities(c.env.DB, reach),
      narrowingChoices(c.env.DB, reach),
    ]);
    return c.json(
      {
        clients: listed.clients.map(listedBody),
        // Those a task waits on are not counted where the board was read only in part.
        counts:
          listed.counts === null
            ? null
            : { ...listed.counts, needs: waited?.truncated === false ? listed.counts.needs : null },
        next_cursor: listed.more ? cursorOf(String(page + 1)) : null,
        cities: served,
        packages: offered.packages,
        care_people: offered.carePeople,
        links: offered.links,
      },
      200,
    );
  });

  app.openapi(searchRoute, async (c) => {
    const mobile = toE164(c.req.valid("json").mobile);
    if (mobile === null) return refuse(c, "invalid_request", ["mobile"]);
    const person = await c.env.DB.prepare(
      `SELECT id, name, mobile_e164, created_at FROM people WHERE id = ${personOfNumberSql("?1")}`,
    )
      .bind(mobile)
      .first<PersonRow>();
    if (person === null || !(await withinRouteReach(c, "client", person.id))) return refuse(c, "not_found");
    return c.json({ id: person.id, name: person.name, mobile: person.mobile_e164 }, 200);
  });

  app.openapi(findRoute, async (c) => {
    const { text, beside, clients_only: clientsOnly = false } = c.req.valid("json");
    const search = searchOf(text);
    if (search === null) return refuse(c, "invalid_request", ["text"]);
    const [reached, days] = await Promise.all([routeReach(c), stageDays(c)]);
    // Nothing is told of where a client outside the caller's cities lives.
    const near = beside === undefined ? null : await clientInReach(c, beside);
    const { clients, more } = await findClients(c.env.DB, {
      ...search,
      beside: near?.id ?? null,
      clientsOnly,
      reach: reachBinding(reached),
      days,
    });
    return c.json({ clients: clients.map(foundBody), more }, 200);
  });
}
