// The business inputs ops set for themselves, behind Access (Ops Console, the
// Settings section the design draws; docs/decisions/0061-ops-editable-inputs.md). The rules are here; the price
// book is ./prices.ts and the service area ./service-area.ts.
//
// A change here needs no release. Every one records the Access identity behind
// it, what the value was and what it is now, in the same batch as the change
// itself (ADR 0031). Serving a pincode launches it, as the waitlist's launch
// does (docs/decisions/0071-what-ops-see-before-a-setting-changes.md). A
// visit's price is its service's, so it is set only for a service the console
// holds, and not from the day it is retired by; the services themselves are
// src/routes/ops/services.ts's (docs/decisions/0085-services-ops-can-edit.md).

import { packagesPastHorizon } from "../../domain/booking/packages.ts";
import { leadTimeConflict, settingStanding } from "../../http/setting-standing.ts";
import { HELD_TOGETHER, nationalConflict } from "../../policy/setting-relations.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { forgetOpsInputs, setOpsSetting, settingStates } from "../../domain/platform/ops-settings.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { insideFlows, isSetInFlow, outsideFlows } from "../../policy/flow-settings.ts";
import {
  boundsOf,
  checkValue,
  conflictOf,
  isChoice,
  OPS_SETTINGS,
  settingNamed,
  type NumberSetting,
  type OpsSetting,
  type SettingValue,
} from "../../policy/ops-settings.ts";
import type { Settings } from "../../config/settings.ts";
import { ceilingsIn } from "../../policy/rate-limits.ts";
import { callerAccess, permits } from "../../http/staff-access.ts";
import type { Level } from "../../policy/access.ts";
import { SETTING_AREAS, type Area } from "../../policy/areas.ts";
import type { RouteNeed } from "../../policy/console-routes.ts";
import { meetsNeed } from "../../policy/decide.ts";

/** A rule's area under roles (SETTING_AREAS); none for a name the register does not hold, which no role then reaches. */
const areaOfRule = (name: string): Area | undefined =>
  Object.entries(SETTING_AREAS).find(([rule]) => rule === name)?.[1];

/** What a rule asks: its own area, read from any place, changed only nationally; a rule with none, no role reaches. */
function ruleNeed(name: string, level: Level): RouteNeed {
  return { level, area: areaOfRule(name) ?? [], ...(level === "view" ? { ownPlaces: true as const } : {}) };
}

/** One number, or one per key: the two shapes a rule of numbers takes. */
const NumberValue = z.union([z.number().int(), z.record(z.string(), z.number().int())]);
/** One choice per key: the shape a rule of choices takes. */
const ChoiceValue = z.record(z.string(), z.string());

/** The rules ops may set, by name: the listing names them as the path that sets one does. A flow's waits are set there. */
const SettingName = z.enum(
  OPS_SETTINGS.map((setting) => setting.name).filter((name) => !isSetInFlow(name)) as [string, ...string[]],
);

/** What every rule says of itself, whatever its figures are. */
const Described = {
  name: SettingName,
  title: z.string(),
  note: z.string(),
  set_by: z.union([z.string(), z.null()]),
  set_at: z.union([z.iso.datetime(), z.null()]),
};

const NumberRuleSchema = z
  .object({
    ...Described,
    kind: z.literal("number"),
    unit: z.string(),
    min: z.number().int(),
    max: z.number().int(),
    keys: z
      .union([z.array(z.string()), z.literal("open"), z.null()])
      .openapi({ description: 'null for one number, a list where the keys are fixed, "open" where ops name them.' }),
    bounds: z
      .union([
        z.record(z.string(), z.object({ min: z.number().int(), max: z.number().int(), unit: z.string() }).strict()),
        z.null(),
      ])
      .openapi({
        description:
          "Each key's own bounds and unit, where a keyed rule's figures measure different things; null where every " +
          "figure takes min to max, in unit.",
      }),
    value: NumberValue,
    default: NumberValue.openapi({ description: "The committed figure, in force until somebody sets one." }),
  })
  .strict()
  .openapi("NumberRule");

const ChoiceRuleSchema = z
  .object({
    ...Described,
    kind: z.literal("choice"),
    keys: z.array(z.string()),
    choices: z.record(z.string(), z.array(z.string())).openapi({
      description: "What each key may be: a kind of visit with no late fee in the price book is offered none.",
    }),
    value: ChoiceValue,
    default: ChoiceValue.openapi({ description: "The committed choices, in force until somebody sets them." }),
  })
  .strict()
  .openapi("ChoiceRule");

const SettingSchema = z.discriminatedUnion("kind", [NumberRuleSchema, ChoiceRuleSchema]).openapi("OpsSetting");

const settingsRoute = opsRoute({
  method: "get",
  path: "/api/settings",
  summary: "Every business rule ops may change, with its unit, its bounds and who last set it",
  responses: {
    200: { description: "The rules", ...json(z.object({ settings: z.array(SettingSchema) }).strict()) },
  },
});

const setSettingRoute = opsRoute({
  method: "post",
  path: "/api/settings/{name}",
  summary: "Set one rule, or send a null value to put the committed default back",
  request: {
    params: z.object({ name: SettingName }),
    body: {
      required: true,
      ...json(
        z
          .object({ value: z.union([NumberValue, ChoiceValue, z.null()]) })
          .strict()
          .openapi("SettingChange"),
      ),
    },
  },
  responses: {
    200: { description: "What it is now", ...json(SettingSchema) },
    400: errorResponse("invalid_request: the figure is outside what the rule allows, and fields names it"),
    422: errorResponse("figures_conflict: fields names a box, then the box its figure must reach"),
  },
});

/** The keys a setting takes: those ops name themselves ("open"), these, or none for a single number. */
function keysOf(setting: NumberSetting): "open" | string[] | null {
  if (setting.keys === "open" || setting.keys === null) return setting.keys;
  return Object.keys(outsideFlows(setting.name, Object.fromEntries(setting.keys.map((key) => [key, key]))));
}

/** Each key's own bounds, with the unit its figure counts in; null where every figure takes the rule's. */
function boundsBody(setting: NumberSetting) {
  if (setting.bounds === undefined) return null;
  const bounds = Object.fromEntries(Object.keys(setting.bounds).map((key) => [key, boundsOf(setting, key)]));
  return outsideFlows(setting.name, bounds);
}

type Figures = number | Readonly<Record<string, number>>;

/** A rule's figures as Settings gives them: none that a flow holds. */
const shownFigures = (setting: NumberSetting, figures: Figures): Figures =>
  typeof figures === "number" ? figures : outsideFlows(setting.name, figures);

type State = Awaited<ReturnType<typeof settingStates>>[number];

/** The rules whose figures each environment's config gives until ops set theirs. */
const STANDING: Readonly<Partial<Record<string, (settings: Settings) => Readonly<Record<string, number>>>>> = {
  daily_ceilings: ceilingsIn,
};

/** A rule's figures until ops set theirs: this environment's own, where its config gives them. */
const fallbackOf = (setting: NumberSetting, settings: Settings) =>
  STANDING[setting.name]?.(settings) ?? setting.fallback;

const stateBody = ({ setting, value, setBy, setAt }: State, settings: Settings) => {
  const described = {
    name: setting.name,
    title: setting.title,
    note: setting.note,
    set_by: setBy,
    set_at: setAt,
  };
  if (isChoice(setting)) {
    return {
      ...described,
      kind: "choice" as const,
      keys: [...setting.keys],
      choices: Object.fromEntries(Object.entries(setting.choices).map(([key, each]) => [key, [...each]])),
      value: value as Readonly<Record<string, string>>,
      default: setting.fallback,
    };
  }
  const fallback = fallbackOf(setting, settings);
  return {
    ...described,
    kind: "number" as const,
    unit: setting.unit,
    min: setting.min,
    max: setting.max,
    keys: keysOf(setting),
    bounds: boundsBody(setting),
    value: shownFigures(setting, setBy === null ? fallback : (value as Figures)),
    default: shownFigures(setting, fallback),
  };
};

/** A rule's stored figures that a flow holds and still reads, which a set or a reset here must leave as they are. */
async function figuresHeld(db: D1Database, setting: OpsSetting): Promise<Readonly<Record<string, number>>> {
  if (isChoice(setting) || typeof setting.fallback === "number") return {};
  if (Object.keys(insideFlows(setting.name, setting.fallback)).length === 0) return {};
  const state = (await settingStates(db)).find((each) => each.setting.name === setting.name);
  return insideFlows(setting.name, (state?.value ?? setting.fallback) as Readonly<Record<string, number>>);
}

/** The first figure a rule's value would leave out of step: with its own figures, the packages, another rule, or a
 * supplier's lead time; null where it holds with them all. */
async function conflictIn(db: D1Database, setting: OpsSetting, value: SettingValue): Promise<readonly string[] | null> {
  return (
    conflictOf(setting, value) ??
    (await packagesPastHorizon(db, setting.name, value)) ??
    (HELD_TOGETHER.has(setting.name) ? nationalConflict(setting.name, value, await settingStanding(db)) : null) ??
    (await leadTimeConflict(db, setting.name, value))
  );
}

export function registerOpsSettings(app: App): void {
  app.openapi(settingsRoute, async (c) => {
    const [states, access] = await Promise.all([settingStates(c.env.DB), callerAccess(c)]);
    // Each rule only to one whose roles reach its area.
    const seen = states.filter(
      ({ setting: { name } }) => !isSetInFlow(name) && (!access.enforced || meetsNeed(access, ruleNeed(name, "view"))),
    );
    return c.json({ settings: seen.map((state) => stateBody(state, c.var.config.settings)) }, 200);
  });

  app.openapi(setSettingRoute, async (c) => {
    // The path only takes a name the register holds; zod refuses any other with 400.
    const setting = settingNamed(c.req.valid("param").name);
    if (setting === undefined) throw new Error("the route allowed a name the register does not hold");
    if (!(await permits(c, ruleNeed(c.req.valid("param").name, "manage")))) return refuse(c, "not_permitted");
    const { value } = c.req.valid("json");

    const held = await figuresHeld(c.env.DB, setting);
    const sent =
      typeof value === "object" && value !== null ? Object.keys(insideFlows<unknown>(setting.name, value)) : [];
    if (sent.length > 0) {
      const fields = sent.map((key) => `${setting.name}.${key}`);
      return refuse(c, "invalid_request", fields);
    }

    let kept: SettingValue | null = null;
    if (value === null) {
      // Taking the row away would put a flow's figure back to its default too, so it stays while that one differs.
      const fallback = setting.fallback as Readonly<Record<string, number>>;
      const differs = Object.entries(held).some(([key, figure]) => figure !== fallback[key]);
      if (differs) kept = { ...fallback, ...held };
    } else {
      const checked = checkValue(setting, typeof value === "object" ? { ...value, ...held } : value);
      if (!checked.ok) {
        c.var.log.warn("setting_refused", { setting: setting.name, refusals: checked.refusals.length });
        const fields = checked.refusals.map((refusal) => refusal.field);
        return refuse(c, "invalid_request", fields);
      }
      kept = checked.value;
    }
    // A reset puts the default back in force, so it is held to the other rules as any figure set is.
    const inForce = kept ?? (isChoice(setting) ? setting.fallback : fallbackOf(setting, c.var.config.settings));
    const conflict = await conflictIn(c.env.DB, setting, inForce);
    if (conflict !== null) return refuse(c, "figures_conflict", conflict);
    await setOpsSetting(c.env.DB, {
      setting,
      value: kept,
      actor: actorOf(c),
      requestId: c.var.requestId,
      now: c.var.deps.now(),
    });

    // The next call on this isolate reads the new value: an order approved straight after reads the rule just set.
    forgetOpsInputs();
    const states = await settingStates(c.env.DB);
    const state = states.find((each) => each.setting.name === setting.name);
    if (state === undefined) throw new Error("the register lost a setting between writing and reading it");
    return c.json(stateBody(state, c.var.config.settings), 200);
  });
}
