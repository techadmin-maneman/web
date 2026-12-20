// Growth's campaign links, behind Access (Growth; docs/decisions/0288-attribution-and-conversions.md, docs/tracking.md):
// a society activation or an offer link, made with its tags and code and any discount code for the first fit, listed
// with what it brought, the people it counts opened by name, and retired; or deleted while it has converted no one (ADR 0354).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  addCampaignLink,
  campaignLinks,
  cityNames,
  linkableCodes,
  retireCampaignLink,
  shortLinkOf,
  type CampaignLink,
} from "../../domain/growth/campaign-links.ts";
import { CLIENT_STAGES } from "../../domain/clients/client-stage.ts";
import { deleteCampaignLink } from "../../domain/growth/campaign-link-delete.ts";
import { peopleOnLink } from "../../domain/growth/link-people.ts";
import { otherPeople, referredPeople } from "../../domain/growth/unlinked-people.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { stageDays } from "../../http/ops-inputs.ts";
import { permits } from "../../http/staff-access.ts";
import { hasNumber } from "../../lib/has-number.ts";
import { NAMING_A_LINKS_PEOPLE } from "../../policy/link-routes.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";
import { CAMPAIGN_MAX, LANDINGS, OFFER_MEDIUMS, OFFER_SOURCES, TAG_PATTERN } from "../../policy/campaign-links.ts";

const LandingSchema = z.enum(LANDINGS).openapi({
  description:
    "The page the link sends its visitor to: /book, the home page, the try-on, the range, one of the four hair " +
    "systems, or its city's Areas page.",
});

const PaiseSchema = z.number().int().min(100).max(10_000_000_000).openapi({ description: "Paise, before GST." });

const LinkSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(["society", "offer"]),
    slug: z.string(),
    code: z.string(),
    name: z.string(),
    utm_source: z.string(),
    utm_medium: z.string(),
    utm_campaign: z.string(),
    landing: LandingSchema,
    city: z.union([z.string(), z.null()]),
    pincode: z.union([z.string(), z.null()]),
    held_date: z.union([z.iso.date(), z.null()]),
    discount_code: z.union([z.string(), z.null()]),
    short_link: z.string().openapi({ description: "The link to print or share: /s/<slug> or /o/<slug> on our site." }),
    created_by: z.string(),
    created_at: z.iso.datetime(),
    retired_at: z.union([z.iso.datetime(), z.null()]),
    spent: z.number().int().openapi({ description: "Spend on it, in paise before GST." }),
    touches: z.number().int(),
    people: z.number().int().openapi({
      description:
        "The people it counts: those tagged to it, else those whose first touch came through it; each on one link.",
    }),
    deletable: z.boolean().openapi({
      description: "Nobody who came through it left their details, nobody is tagged to it, and no cost stands on it.",
    }),
  })
  .strict()
  .openapi("CampaignLink");

const listRoute = opsRoute({
  method: "get",
  path: "/api/campaign-links",
  summary: "Every campaign link, the newest first, and the discount codes and tags a new one may take",
  responses: {
    200: {
      description: "The links",
      ...json(
        z
          .object({
            links: z.array(LinkSchema),
            discount_codes: z.array(
              z
                .object({
                  id: z.uuid(),
                  code: z.string(),
                  kind: z.enum(["percent", "amount"]),
                  value: z.number().int(),
                  expires_on: z.union([z.iso.date(), z.null()]),
                })
                .strict(),
            ),
            sources: z.array(z.enum(OFFER_SOURCES)),
            mediums: z.array(z.enum(OFFER_MEDIUMS)),
            cities: z.array(z.string()).openapi({ description: "The cities an offer link may be aimed at." }),
            people: z
              .object({
                referred: z
                  .number()
                  .int()
                  .openapi({ description: "On no link, and referred by a client or a partner." }),
                neither: z.number().int().openapi({ description: "On no link, and referred by no one." }),
                everyone: z.number().int().openapi({
                  description: "Every lead and client: the links' people, the referred and the rest, added up.",
                }),
              })
              .strict(),
          })
          .strict()
          .openapi("CampaignLinks"),
      ),
    },
  },
});

const NameSchema = z.string().trim().min(1).max(80);

const NewLinkSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("society"),
        name: NameSchema.openapi({ description: "The society's name." }),
        pincode: z.string().regex(/^\d{6}$/),
        held_date: z.iso.date(),
        costs: z
          .array(
            z
              .object({
                line: z.enum(["stall", "staff", "collateral", "other"]),
                amount: PaiseSchema,
                note: z.string().trim().min(1).max(200).optional(),
              })
              .strict(),
          )
          .max(10),
        discount_code_id: z.uuid().optional(),
        landing: LandingSchema.default("book"),
      })
      .strict(),
    z
      .object({
        kind: z.literal("offer"),
        name: NameSchema,
        utm_source: z.enum(OFFER_SOURCES),
        utm_medium: z.enum(OFFER_MEDIUMS),
        utm_campaign: z.string().max(CAMPAIGN_MAX).regex(TAG_PATTERN),
        city: z.string().trim().min(1).max(60).optional(),
        discount_code_id: z.uuid().optional(),
        landing: LandingSchema.default("book"),
      })
      .strict(),
  ])
  .openapi("CampaignLinkNew");

const addRoute = opsRoute({
  method: "post",
  path: "/api/campaign-links",
  summary: "Make a society activation's link, with its costs as spend, or an offer's",
  request: { body: { required: true, ...json(NewLinkSchema) } },
  responses: {
    201: { description: "Made", ...json(LinkSchema) },
    400: errorResponse(
      "invalid_request: fields names pincode for one we cannot place, city for one we do not hold, " +
        "discount_code_id for a code switched off or not for a first fit, or landing for an Areas page of a city the " +
        "site does not show",
    ),
  },
});

/** What each list of people says of one. */
const PersonFields = {
  id: z.uuid(),
  name: z.string().openapi({ description: "Empty for someone who wrote to us and has given none." }),
  mobile: z.union([z.string(), z.null()]).openapi({ description: "Null once it is someone else's." }),
  city: z.union([z.string(), z.null()]),
  reached_at: z.iso.datetime().openapi({ description: "When they first reached us." }),
};

const peopleRoute = opsRoute({
  method: "get",
  path: "/api/campaign-links/{id}/people",
  summary: "The people a link counts, by name, the latest to reach us first; only for a caller who sees every client",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: {
      description: "The people, as many as the link's figure; none for a link that is not there",
      ...json(
        z
          .object({
            people: z.array(
              z
                .object({
                  ...PersonFields,
                  stage: z.enum(CLIENT_STAGES),
                })
                .strict(),
            ),
          })
          .strict()
          .openapi("CampaignLinkPeople"),
      ),
    },
  },
});

const referredRoute = opsRoute({
  method: "get",
  path: "/api/campaign-links/people/referred",
  summary:
    "The people on no link whom a client or a partner referred, the latest to reach us first; only for a caller who " +
    "sees every client",
  responses: {
    200: {
      description: "The people, as many as the figure",
      ...json(
        z
          .object({
            people: z.array(
              z
                .object({
                  ...PersonFields,
                  referrer_name: z
                    .union([z.string(), z.null()])
                    .openapi({ description: "The client's or the partner's; null for a client erased since." }),
                  referrer_mobile: z.union([z.string(), z.null()]).openapi({
                    description:
                      "A client's who has given no name, to name them; null for any other, and once it is someone else's.",
                  }),
                  referrer: z.enum(["client", "partner"]),
                })
                .strict(),
            ),
          })
          .strict()
          .openapi("ReferredPeople"),
      ),
    },
  },
});

const neitherRoute = opsRoute({
  method: "get",
  path: "/api/campaign-links/people/neither",
  summary:
    "The people on no link whom nobody referred, the latest to reach us first; only for a caller who sees every client",
  responses: {
    200: {
      description: "The people, as many as the figure",
      ...json(
        z
          .object({
            people: z.array(
              z
                .object({
                  ...PersonFields,
                  channel: z
                    .union([z.enum(CHANNEL_CODES), z.null()])
                    .openapi({ description: "The channel they came by; null where nothing is recorded." }),
                })
                .strict(),
            ),
          })
          .strict()
          .openapi("OtherPeople"),
      ),
    },
  },
});

const retireRoute = opsRoute({
  method: "post",
  path: "/api/campaign-links/{id}/retire",
  summary: "Retire a link: it sends visitors to its page with nothing, and keeps what it brought",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    204: { description: "Retired" },
    404: errorResponse("not_found: no such link, or retired already"),
  },
});

const deleteRoute = opsRoute({
  method: "delete",
  path: "/api/campaign-links/{id}",
  summary:
    "Delete a link that has converted no one: nobody who came through it left their details, nobody is tagged to it, " +
    "and no cost stands on it",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    204: { description: "Deleted" },
    404: errorResponse("not_found"),
    409: errorResponse(
      "in_use: someone who came through it left their details or is tagged to it, or a cost stands on it; retire it instead",
    ),
  },
});

const changeOf = (c: Context<AppEnv>) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

const shown = (c: Context<AppEnv>, link: CampaignLink) => ({
  ...link,
  short_link: shortLinkOf(c.var.config.environment, link),
});

const numberOf = (mobile: string | null) => (mobile !== null && hasNumber(mobile) ? mobile : null);

/** A person as a list gives them: their number only while it is theirs. */
const shownPerson = <Listed extends { readonly mobile_e164: string }>({ mobile_e164, ...person }: Listed) => ({
  ...person,
  mobile: numberOf(mobile_e164),
});

const REFUSED_FIELD = {
  no_city: "city",
  no_pincode: "pincode",
  no_discount_code: "discount_code_id",
  no_areas_page: "landing",
} as const;

export function registerOpsCampaignLinks(app: App): void {
  app.openapi(listRoute, async (c) => {
    const [{ links, counts }, codes, cities] = await Promise.all([
      campaignLinks(c.env.DB),
      linkableCodes(c.env.DB),
      cityNames(c.env.DB),
    ]);
    return c.json(
      {
        links: links.map((link) => shown(c, link)),
        discount_codes: codes.map(
          (code) => ({ ...code, kind: code.kind === "amount" ? "amount" : "percent" }) as const,
        ),
        sources: [...OFFER_SOURCES],
        mediums: [...OFFER_MEDIUMS],
        cities,
        people: counts,
      },
      200,
    );
  });

  app.openapi(addRoute, async (c) => {
    const body = c.req.valid("json");
    const discountCodeId = body.discount_code_id ?? null;
    const link =
      body.kind === "society"
        ? {
            kind: body.kind,
            name: body.name,
            pincode: body.pincode,
            heldDate: body.held_date,
            costs: body.costs.map((cost) => ({ line: cost.line, amount: cost.amount, note: cost.note ?? null })),
            discountCodeId,
            landing: body.landing,
          }
        : {
            kind: body.kind,
            name: body.name,
            utmSource: body.utm_source,
            utmMedium: body.utm_medium,
            utmCampaign: body.utm_campaign,
            city: body.city ?? null,
            discountCodeId,
            landing: body.landing,
          };
    const made = await addCampaignLink(c.env.DB, { ...changeOf(c), link });
    if (typeof made === "string") return refuse(c, "invalid_request", [REFUSED_FIELD[made]]);
    return c.json(shown(c, made), 201);
  });

  app.openapi(peopleRoute, async (c) => {
    if (!(await permits(c, NAMING_A_LINKS_PEOPLE))) return refuse(c, "not_permitted");
    const people = await peopleOnLink(c.env.DB, c.req.valid("param").id, await stageDays(c));
    return c.json({ people: people.map(shownPerson) }, 200);
  });

  app.openapi(referredRoute, async (c) => {
    if (!(await permits(c, NAMING_A_LINKS_PEOPLE))) return refuse(c, "not_permitted");
    const people = (await referredPeople(c.env.DB)).map((person) => ({
      ...shownPerson(person),
      referrer_mobile: numberOf(person.referrer_mobile),
    }));
    return c.json({ people }, 200);
  });

  app.openapi(neitherRoute, async (c) => {
    if (!(await permits(c, NAMING_A_LINKS_PEOPLE))) return refuse(c, "not_permitted");
    return c.json({ people: (await otherPeople(c.env.DB)).map(shownPerson) }, 200);
  });

  app.openapi(retireRoute, async (c) => {
    const retired = await retireCampaignLink(c.env.DB, { ...changeOf(c), id: c.req.valid("param").id });
    return retired ? c.body(null, 204) : refuse(c, "not_found");
  });

  app.openapi(deleteRoute, async (c) => {
    const deleted = await deleteCampaignLink(c.env.DB, { ...changeOf(c), id: c.req.valid("param").id });
    if (deleted === "not_found") return refuse(c, "not_found");
    if (deleted === "in_use") return refuse(c, "in_use");
    return c.body(null, 204);
  });
}
