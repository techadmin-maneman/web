// Admin › Cities, behind Access (docs/decisions/0198-cities-as-data.md):
// Every change is audited under the member of staff who made it, in the same batch.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { GSTIN_FORMAT, STATE_CODE_FORMAT } from "../../config/gst.ts";
import { addCity, type CityFields } from "../../domain/cities/city-changes.ts";
import { cityNamed, techniciansByCity } from "../../domain/cities/cities.ts";
import { deletableCities } from "../../domain/cities/city-delete.ts";
import { changeCitySwitching } from "../../domain/clients/city-off.ts";
import {
  cityPrices,
  setCityPrice,
  undoCityPriceWithdrawal,
  withdrawCityPrice,
} from "../../domain/money/city-prices.ts";
import { priceRefusal } from "../../domain/money/price-book.ts";
import { UNDO_LATE } from "./taken-off.schemas.ts";
import { cityRules, setCityRule } from "../../domain/cities/city-rules.ts";
import { removeRegistration, setRegistration, stateRegistrations } from "../../domain/cities/gst-registrations.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorBody, errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { activeWithinReach } from "../../http/active-within-reach.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { CITY_SETTING_NAMES } from "../../policy/city-settings.ts";
import { PRICE_BOUNDS } from "../../policy/ops-settings.ts";
import { cityRuleConflict } from "../../http/setting-standing.ts";
import { PRICE_TIER } from "../../policy/services.ts";
import { PriceItemSchema } from "../schemas/prices.ts";
import { citiesSeen } from "../../http/cities-seen.ts";

/** A city's name as the console shows it: letters, spaces, dots, hyphens and apostrophes. */
const CITY_NAME = /^\p{L}[\p{L} .'-]{0,59}$/u;

const CitySchema = z
  .object({
    name: z.string(),
    state_code: z.union([z.string(), z.null()]).openapi({ description: "The state's GST code, as HR." }),
    state: z.union([z.string(), z.null()]),
    zone: z.union([z.string(), z.null()]).openapi({ description: "The zone a role may be given in." }),
    served: z.boolean().openapi({ description: "Whether we go there: its pincodes may be served." }),
    active: z.boolean().openapi({ description: "Whether it is offered at all: on the forms and the board." }),
    sort: z.number().int(),
  })
  .strict()
  .openapi("City");

const CityFieldsSchema = z
  .object({
    name: z.string().trim().regex(CITY_NAME),
    state_code: z.string().regex(STATE_CODE_FORMAT),
    state: z.string().trim().min(1).max(60),
    zone: z.union([z.string().trim().min(1).max(60), z.null()]),
    served: z.boolean(),
    active: z.boolean(),
  })
  .strict()
  .openapi("CityFields");

const RegistrationSchema = z
  .object({
    state_code: z.string(),
    gstin: z.string(),
    books_branch_id: z.union([z.string(), z.null()]).openapi({
      description: "The Books branch its invoices are raised under; null for an organisation with no branches.",
    }),
    added_by: z.string(),
    added_at: z.iso.datetime(),
  })
  .strict()
  .openapi("GstRegistration");

const CityPriceSchema = z
  .object({
    city: z.string(),
    item: PriceItemSchema,
    tier: z.string(),
    amount_ex_gst: z.number().int(),
    amount: z.number().int().openapi({ description: "In paise, GST included." }),
    gst_percent: z.number().int(),
    valid_from: z.iso.date(),
    in_force: z.boolean(),
  })
  .strict()
  .openapi("CityPrice");

const RuleValue = z
  .union([z.number(), z.record(z.string(), z.number())])
  .openapi({ description: "As the national rule takes it: one figure, or one per key." });

const citiesRoute = opsRoute({
  method: "get",
  path: "/api/cities",
  summary: "Every city, its state and zone, the GST registrations, and each city's own rules and prices",
  responses: {
    200: {
      description: "Cities",
      ...json(
        z
          .object({
            cities: z.array(
              CitySchema.extend({
                technicians: z.number().int().openapi({ description: "Active technicians who work there." }),
                active_clients: z
                  .number()
                  .int()
                  .openapi({ description: "Clients whose stage is active, by their pincode's city." }),
                deletable: z.boolean().openapi({ description: "Whether nothing but its own settings names it." }),
              }).openapi("ListedCity"),
            ),
            zones: z.array(z.string()),
            deletable_zones: z
              .array(z.string())
              .openapi({ description: "The zones nothing names, which may be deleted." }),
            registrations: z.array(RegistrationSchema),
            rules: z.array(z.object({ city: z.string(), rule: z.enum(CITY_SETTING_NAMES), value: RuleValue }).strict()),
            rule_names: z.array(z.enum(CITY_SETTING_NAMES)).openapi({ description: "The rules a city may set." }),
            national: z
              .object({ checkin_radius_m: z.number(), reminder_hour: z.number() })
              .strict()
              .openapi({ description: "Each rule's national figure, which a city follows until it sets its own." }),
            prices: z.array(CityPriceSchema),
            today: z.iso.date(),
          })
          .strict()
          .openapi("Cities"),
      ),
    },
  },
});

const cityAnswer = (description: string) => ({
  description,
  ...json(z.object({ city: CitySchema }).strict()),
});

const addRoute = opsRoute({
  method: "post",
  path: "/api/cities",
  summary: "A city added, last in the order",
  request: { body: { required: true, ...json(CityFieldsSchema) } },
  responses: {
    201: cityAnswer("The city added"),
    400: errorResponse("invalid_request: fields names what was refused, zone where it is none of ours"),
    409: errorResponse("taken: another city has that name"),
  },
});

const NameParam = z.object({ name: z.string().min(1).max(60) });

const changeRoute = opsRoute({
  method: "patch",
  path: "/api/cities/{name}",
  summary: "A city changed, a new name moving every row that names it; switched off, its pincodes stop (ADR 0327)",
  request: { params: NameParam, body: { required: true, ...json(CityFieldsSchema) } },
  responses: {
    200: cityAnswer("The city as it now stands, its pincodes stopped where it was switched off"),
    400: errorResponse("invalid_request: what was refused; no_service_area: it holds every pincode served"),
    404: errorResponse("not_found: no such city"),
    409: errorResponse("taken: another city has the new name"),
  },
});

const RuleParams = z.object({ name: z.string().min(1).max(60), rule: z.enum(CITY_SETTING_NAMES) });

const setRuleRoute = opsRoute({
  method: "patch",
  path: "/api/cities/{name}/rules/{rule}",
  summary: "A rule the city sets for itself, checked as the national rule is",
  request: {
    params: RuleParams,
    body: { required: true, ...json(z.object({ value: RuleValue }).strict().openapi("CityRule")) },
  },
  responses: {
    200: {
      description: "The rule as the city now sets it",
      ...json(z.object({ city: z.string(), rule: z.enum(CITY_SETTING_NAMES), value: RuleValue }).strict()),
    },
    400: errorResponse("invalid_request: fields names the figure refused"),
    404: errorResponse("not_found: no such city"),
    422: errorResponse("figures_conflict: fields names the city's figure, then the national rule it must keep within"),
  },
});

const clearRuleRoute = opsRoute({
  method: "delete",
  path: "/api/cities/{name}/rules/{rule}",
  summary: "The national rule back in the city",
  request: { params: RuleParams },
  responses: {
    204: { description: "The city follows the national rule" },
    404: errorResponse("not_found: no such city"),
  },
});

/** A city's price set; what taking one back answers as its `undo` is one, with `before`. */
const CityPriceSetSchema = z
  .object({
    item: PriceItemSchema,
    tier: z.string().regex(PRICE_TIER),
    amount: z
      .number()
      .int()
      .min(PRICE_BOUNDS.minPaise)
      .max(PRICE_BOUNDS.maxPaise)
      .openapi({ description: "In paise, GST included: what the client pays." }),
    gst_percent: z.number().int().min(PRICE_BOUNDS.minGstPercent).max(PRICE_BOUNDS.maxGstPercent),
    valid_from: z.iso.date(),
    before: z.iso.date().nullable().optional().openapi({
      description: "Given by an Undo alone: the day of the price next before it as it was taken back; null for none.",
    }),
  })
  .strict()
  .openapi("CityPriceChange");

const setPriceRoute = opsRoute({
  method: "post",
  path: "/api/cities/{name}/prices",
  summary: "A price of the city's own from a day, as the book's are dated, before the book's there",
  request: {
    params: NameParam,
    body: {
      required: true,
      ...json(CityPriceSetSchema),
    },
  },
  responses: {
    201: { description: "The price set", ...json(z.object({ price: CityPriceSchema }).strict()) },
    400: errorResponse("invalid_request: fields names what was refused; service_retired: retired by then"),
    404: errorResponse("not_found: no such city"),
    409: errorResponse(UNDO_LATE),
  },
});

const withdrawPriceRoute = opsRoute({
  method: "post",
  path: "/api/cities/{name}/prices/withdraw",
  summary:
    "A city's price still to come taken back, answering what its Undo sends. The one in force and the spent ones stay",
  request: {
    params: NameParam,
    body: { required: true, ...json(CityPriceSetSchema.pick({ item: true, tier: true, valid_from: true }).strict()) },
  },
  responses: {
    200: { description: "Taken back", ...json(z.object({ undo: CityPriceSetSchema }).strict()) },
    404: errorResponse("not_found: the city holds no such price still to come"),
  },
});

const deletePriceRoute = opsRoute({
  method: "delete",
  path: "/api/cities/{name}/prices/{item}/{tier}/{valid_from}",
  summary: "The same, with no Undo",
  request: {
    params: z.object({
      name: z.string().min(1).max(60),
      item: PriceItemSchema,
      tier: z.string().regex(PRICE_TIER),
      valid_from: z.iso.date(),
    }),
  },
  responses: {
    204: { description: "Taken back" },
    404: errorResponse("not_found: the city holds no such price still to come"),
  },
});

const setRegistrationRoute = opsRoute({
  method: "post",
  path: "/api/gst-registrations",
  summary: "A state's GST registration, or a change to it: its visits are supplied from it",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            state_code: z.string().regex(STATE_CODE_FORMAT),
            gstin: z.string().regex(GSTIN_FORMAT),
            books_branch_id: z.union([z.string().trim().min(1).max(40), z.null()]),
          })
          .strict()
          .openapi("GstRegistrationChange"),
      ),
    },
  },
  responses: {
    201: {
      description: "The registrations as they now stand",
      ...json(z.object({ registrations: z.array(RegistrationSchema) }).strict()),
    },
    400: errorResponse("invalid_request"),
    409: errorResponse("taken: another state has that GSTIN"),
  },
});

const removeRegistrationRoute = opsRoute({
  method: "delete",
  path: "/api/gst-registrations/{state_code}",
  summary: "A state's registration taken off: its visits are supplied from the registration in BOOKS_GSTIN again",
  request: { params: z.object({ state_code: z.string().regex(STATE_CODE_FORMAT) }) },
  responses: {
    204: { description: "Taken off" },
    404: errorResponse("not_found: no registration for that state"),
  },
});

const fieldsOf = (body: z.infer<typeof CityFieldsSchema>): CityFields => ({
  name: body.name,
  stateCode: body.state_code,
  state: body.state,
  zone: body.zone,
  served: body.served,
  active: body.active,
});

export function registerOpsCities(app: App): void {
  app.openapi(citiesRoute, async (c) => {
    const db = c.env.DB;
    const today = indiaDate(c.var.deps.now());
    const [seen, technicians, deletable, rules, inputs, active] = await Promise.all([
      citiesSeen(c, today),
      techniciansByCity(db),
      deletableCities(db),
      cityRules(db),
      opsInputs(c),
      activeWithinReach(c, "city", { level: "view", area: "settings_business" }),
    ]);
    const ruleRows = [...rules].flatMap(([city, set]) =>
      CITY_SETTING_NAMES.flatMap((rule) => {
        const value = set[rule];
        return typeof value === "number" || (typeof value === "object" && isFigures(value))
          ? [{ city, rule, value }]
          : [];
      }),
    );
    return c.json(
      {
        cities: seen.cities.map((city) => ({
          ...city,
          technicians: technicians.get(city.name) ?? 0,
          active_clients: active.get(city.name) ?? 0,
          deletable: deletable.has(city.name),
        })),
        zones: seen.zones,
        deletable_zones: seen.deletableZones,
        registrations: seen.registrations,
        rules: ruleRows.filter((row) => seen.city(row.city)),
        rule_names: [...CITY_SETTING_NAMES],
        national: { checkin_radius_m: inputs.checkinRadiusM, reminder_hour: inputs.reminderHour },
        prices: seen.prices,
        today,
      },
      200,
    );
  });

  registerCityChanges(app);
  registerCityRules(app);
  registerCityPrices(app);
  registerRegistrations(app);
}

/** One figure per key, as a rule of figures holds them. */
const isFigures = (value: object): value is Readonly<Record<string, number>> =>
  Object.values(value).every((each) => typeof each === "number");

const auditOf = (c: Parameters<typeof actorOf>[0]) =>
  ({ surface: "ops", actor: actorOf(c), requestId: c.var.requestId }) as const;

function registerCityChanges(app: App): void {
  app.openapi(addRoute, async (c) => {
    const added = await addCity(c.env.DB, fieldsOf(c.req.valid("json")), auditOf(c), c.var.deps.now());
    if (added === "unknown_zone") return refuse(c, "invalid_request", ["zone"]);
    if (added === "held") return refuse(c, "taken");
    return c.json({ city: added }, 201);
  });

  app.openapi(changeRoute, async (c) => {
    const change = { was: c.req.valid("param").name, fields: fieldsOf(c.req.valid("json")) };
    const changed = await changeCitySwitching(c.env.DB, change, auditOf(c), c.var.deps.now());
    if (changed === "unknown_zone") return refuse(c, "invalid_request", ["zone"]);
    if (changed === "held") return refuse(c, "taken");
    if (changed === "not_found" || changed === "no_service_area") return refuse(c, changed);
    return c.json({ city: changed.city }, 200);
  });
}

function registerCityRules(app: App): void {
  app.openapi(setRuleRoute, async (c) => {
    const { name, rule } = c.req.valid("param");
    if ((await cityNamed(c.env.DB, name)) === null) return refuse(c, "not_found");
    const { value } = c.req.valid("json");
    const crossed = await cityRuleConflict(c.env.DB, rule, value);
    if (crossed !== null) return refuse(c, "figures_conflict", [...crossed]);
    const refusal = await setCityRule(c.env.DB, { city: name, name: rule, value }, auditOf(c), c.var.deps.now());
    if (refusal !== null) return refuse(c, "invalid_request", refusal.kind === "refused" ? refusal.fields : ["rule"]);
    return c.json({ city: name, rule, value }, 200);
  });

  app.openapi(clearRuleRoute, async (c) => {
    const { name, rule } = c.req.valid("param");
    if ((await cityNamed(c.env.DB, name)) === null) return refuse(c, "not_found");
    await setCityRule(c.env.DB, { city: name, name: rule, value: null }, auditOf(c), c.var.deps.now());
    return c.body(null, 204);
  });
}

function registerCityPrices(app: App): void {
  app.openapi(setPriceRoute, async (c) => {
    const { name } = c.req.valid("param");
    if ((await cityNamed(c.env.DB, name)) === null) return refuse(c, "not_found");
    const { before, ...body } = c.req.valid("json");
    const now = c.var.deps.now();
    const today = indiaDate(now);
    const isUndo = before !== undefined;
    // An Undo whose day has come is told so by the write, and not that a day is wrong.
    const refusal = !isUndo
      ? await setCityPrice(c.env.DB, { ...body, city: name }, auditOf(c), { now, today })
      : body.valid_from > today
        ? await priceRefusal(c.env.DB, body, today)
        : null;
    if (refusal !== null) {
      const code = refusal.retired === true ? "service_retired" : "invalid_request";
      return c.json(errorBody(code, c.var.requestId, [refusal.field]), 400);
    }
    if (isUndo) {
      const back = await undoCityPriceWithdrawal(c.env.DB, { city: name, price: { ...body, before } }, auditOf(c), now);
      if (back !== "restored") return refuse(c, back);
    }
    const price = (await cityPrices(c.env.DB, today)).find(
      (each) =>
        each.city === name && each.item === body.item && each.tier === body.tier && each.valid_from === body.valid_from,
    );
    if (price === undefined) return refuse(c, "not_found");
    return c.json({ price }, 201);
  });

  const withdraw = (c: Context<AppEnv>, price: Parameters<typeof withdrawCityPrice>[1]) => {
    const now = c.var.deps.now();
    return withdrawCityPrice(c.env.DB, price, auditOf(c), { now, today: indiaDate(now) });
  };
  app.openapi(withdrawPriceRoute, async (c) => {
    const undo = await withdraw(c, { ...c.req.valid("json"), city: c.req.valid("param").name });
    return undo === null ? refuse(c, "not_found") : c.json({ undo }, 200);
  });
  app.openapi(deletePriceRoute, async (c) => {
    const { name, ...price } = c.req.valid("param");
    return (await withdraw(c, { ...price, city: name })) === null ? refuse(c, "not_found") : c.body(null, 204);
  });
}

function registerRegistrations(app: App): void {
  app.openapi(setRegistrationRoute, async (c) => {
    const body = c.req.valid("json");
    const set = await setRegistration(
      c.env.DB,
      { stateCode: body.state_code, gstin: body.gstin, booksBranchId: body.books_branch_id },
      auditOf(c),
      c.var.deps.now(),
    );
    if (set === "held") return refuse(c, "taken");
    return c.json({ registrations: await stateRegistrations(c.env.DB) }, 201);
  });

  app.openapi(removeRegistrationRoute, async (c) => {
    const removed = await removeRegistration(c.env.DB, c.req.valid("param").state_code, auditOf(c), c.var.deps.now());
    return removed ? c.body(null, 204) : refuse(c, "not_found");
  });
}
