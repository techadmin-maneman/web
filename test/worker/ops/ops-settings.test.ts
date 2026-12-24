// The business inputs ops set for themselves, on the ops surface
// (src/routes/ops/settings.ts, docs/decisions/0061-ops-editable-inputs.md). NOW
// is Monday 21 September 2026, 12 noon in India. Every pincode here is real
// only as a number; nothing is a person, a mobile or an address.
//
// What these hold: an empty store behaves as the committed code does, a change
// reaches the routes that read it without a deploy, a figure outside the bounds
// never lands, every change is recorded under the Access identity behind it,
// and neither ops nor a file can leave the business with nowhere to go.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { COMMITTED, createCachedOpsInputs, readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { NEXT_VISIT_DAY_BOUNDS, NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { REFERRAL_REWARD } from "../../../src/policy/referral-reward.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { POST, type Setting, auditFor } from "./ops-settings-fixtures.ts";

let ops: App;

const post = (path: string, body: unknown, bindings: Partial<Env> = {}) =>
  request(ops, path, { method: "POST", headers: POST, body: JSON.stringify(body) }, bindings);

const settings = async (): Promise<Setting[]> =>
  (await (await request(ops, "/api/settings")).json<{ settings: Setting[] }>()).settings;

const named = async (name: string): Promise<Setting> => {
  const found = (await settings()).find((setting) => setting.name === name);
  if (found === undefined) throw new Error(`${name} is not in the answer`);
  return found;
};

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("the rules, before anybody sets one", () => {
  it("answers the figures the code committed, and says nobody set them", async () => {
    const radius = await named("checkin_radius_m");
    expect(radius).toMatchObject({
      value: COMMITTED.checkinRadiusM,
      default: COMMITTED.checkinRadiusM,
      unit: "metres",
      set_by: null,
      set_at: null,
    });
  });

  it("sends the browser no repository paths", async () => {
    for (const setting of await settings()) {
      expect(Object.keys(setting), setting.name).not.toContain("source");
      expect(JSON.stringify(setting), setting.name).not.toMatch(/src\/(config|policy)\//);
    }
  });

  it("says the unit and the bounds of every number, so a form can show them", async () => {
    const numbers = (await settings()).filter((setting) => setting.kind === "number");
    expect(numbers.length).toBeGreaterThan(0);
    for (const setting of numbers) {
      expect(setting.unit, setting.name).not.toBe("");
      expect(setting.min, setting.name).toBeLessThan(setting.max);
    }
  });

  // What a late change or a no-show costs, and what a waiver gives back, are choices (docs/decisions/0088-every-policy-in-the-console.md).
  it("says what each key of a rule of choices may be, and offers a late fee only where the kind has one", async () => {
    const charges = (await settings()).find((setting) => setting.name === "late_change_charge") as unknown as {
      kind: string;
      choices: Record<string, string[]>;
      value: Record<string, string>;
    };
    expect(charges.kind).toBe("choice");
    expect(charges.choices).toEqual({
      consultation: ["nothing", "visit"],
      first_fit: ["nothing", "late_fee", "visit"],
      service: ["nothing", "visit"],
      replacement: ["nothing", "late_fee", "visit"],
    });
    expect(charges.value).toEqual({
      consultation: "nothing",
      first_fit: "late_fee",
      service: "visit",
      replacement: "late_fee",
    });
  });

  it("refuses a late fee for a kind of visit that has none, and a choice no key offers", async () => {
    const charges = { consultation: "nothing", first_fit: "late_fee", service: "visit", replacement: "late_fee" };
    const feeless = await post("/api/settings/late_change_charge", { value: { ...charges, service: "late_fee" } });
    expect(feeless.status).toBe(400);
    expect(await feeless.json()).toMatchObject({ error: { fields: ["late_change_charge.service"] } });
    const madeUp = await post("/api/settings/no_show_waiver", { value: { payment: "halved", credit: "returned" } });
    expect(await madeUp.json()).toMatchObject({ error: { fields: ["no_show_waiver.payment"] } });
    expect((await post("/api/settings/late_change_charge", { value: { ...charges, service: "nothing" } })).status).toBe(
      200,
    );
  });
});

describe("setting one", () => {
  it("takes a figure inside the bounds and answers what it now is", async () => {
    const answer = await post("/api/settings/checkin_radius_m", { value: 150 });
    expect(answer.status).toBe(200);
    expect(await answer.json<Setting>()).toMatchObject({ value: 150, default: 200, set_by: "ops@localhost" });
  });

  it("refuses a figure outside them, names the field, and changes nothing", async () => {
    const answer = await post("/api/settings/checkin_radius_m", { value: 10 });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["checkin_radius_m"] } });
    expect((await named("checkin_radius_m")).value).toBe(COMMITTED.checkinRadiusM);
  });

  it("refuses a nought, which is the figure that would break the fence altogether", async () => {
    expect((await post("/api/settings/checkin_radius_m", { value: 0 })).status).toBe(400);
  });

  it("names the key inside a set, so the form can point at the box", async () => {
    const answer = await post("/api/settings/task_sla_hours", {
      value: { ...COMMITTED.taskSlaHours, referral_review: 0 },
    });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["task_sla_hours.referral_review"] } });
  });

  /**
   * Every queue on the Tasks board, the consultation request among them.
   * A queue with no allowance of its own would fall due the moment it opened.
   */
  it("wants an allowance for every task group, and refuses a set that leaves one out", async () => {
    const { consultation_request: _left_out, ...short } = COMMITTED.taskSlaHours;
    expect((await post("/api/settings/task_sla_hours", { value: short })).status).toBe(400);
    expect((await post("/api/settings/task_sla_hours", { value: COMMITTED.taskSlaHours })).status).toBe(200);
  });

  it("lets ops name a currency of their own and give it its own rate", async () => {
    const answer = await post("/api/settings/po_rupees_to_one", { value: { default: 0, USD: 84 } });
    expect(answer.status).toBe(200);
    expect((await answer.json<Setting>()).value).toEqual({ default: 0, USD: 84 });
  });

  it("puts the committed figure back, and forgets who set it", async () => {
    await post("/api/settings/checkin_radius_m", { value: 150 });
    const back = await post("/api/settings/checkin_radius_m", { value: null });
    expect(await back.json<Setting>()).toMatchObject({ value: COMMITTED.checkinRadiusM, set_by: null });
  });

  it("records who changed it, from what and to what", async () => {
    await post("/api/settings/checkin_radius_m", { value: 150 });
    const { results } = await auditFor("setting.change");
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ actor: "ops@localhost", actor_kind: "staff", subject_id: "checkin_radius_m" });
    expect(JSON.parse(results[0]?.detail ?? "{}")).toEqual({ from: "200", to: "150", reset: false });
  });

  it("writes no audit entry for a figure it refused", async () => {
    await post("/api/settings/checkin_radius_m", { value: 4000 });
    expect((await auditFor("setting.change")).results).toHaveLength(0);
  });

  it("refuses a name the register does not hold", async () => {
    expect((await post("/api/settings/made_up_rule", { value: 1 })).status).toBe(400);
  });
});

// The seven figures the next visit turns on, as one input with each figure's own bounds, which is how ADR 0086 kept
// them inside the ten inputs the register then held (docs/decisions/0086-the-next-visit-is-offered.md).
describe("the next visit's days", () => {
  // The reminder before a service is due is its flow's to set (src/policy/flow-settings.ts).
  const { reminder_before_due: reminder, ...DAYS } = NEXT_VISIT_DAYS;

  it("answers the committed figures, each key with its own bounds, before anybody sets them", async () => {
    const days = await named("booking_days");
    expect(days).toMatchObject({ unit: "days", keys: Object.keys(DAYS), set_by: null });
    expect([days.value, (days as Setting & { default: unknown }).default]).toEqual([DAYS, DAYS]);
    // Each key's bounds, and the unit its figure counts in, which for these is every figure's.
    const { reminder_before_due: _in_its_flow, ...bounds } = NEXT_VISIT_DAY_BOUNDS;
    const inDays = Object.fromEntries(Object.entries(bounds).map(([key, each]) => [key, { ...each, unit: "days" }]));
    expect((days as Setting & { bounds: unknown }).bounds).toEqual(inDays);
    expect(COMMITTED.nextVisitDays).toEqual(NEXT_VISIT_DAYS);
  });

  it("takes a figure inside its own key's bounds, a lead time of nought among them", async () => {
    const value = { ...DAYS, first_fit_lead: 0, horizon: 60 };
    const answer = await post("/api/settings/booking_days", { value });
    expect(answer.status).toBe(200);
    const body = await answer.json<Setting>();
    expect([body.value, body.set_by]).toEqual([value, "ops@localhost"]);
    expect((await createCachedOpsInputs()(env.DB, NOW)).nextVisitDays).toEqual({
      ...value,
      reminder_before_due: reminder,
    });
  });

  it("keeps the reminder set before it moved to its flow, through a set and a reset of the others", async () => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('booking_days', ?1, 'ops@localhost', ?2)",
    )
      .bind(JSON.stringify({ ...NEXT_VISIT_DAYS, reminder_before_due: 5 }), NOW.toISOString())
      .run();
    const inForce = async () => (await createCachedOpsInputs()(env.DB, NOW)).nextVisitDays;
    expect((await post("/api/settings/booking_days", { value: { ...DAYS, horizon: 60 } })).status).toBe(200);
    expect(await inForce()).toEqual({ ...DAYS, horizon: 60, reminder_before_due: 5 });
    const reset = await post("/api/settings/booking_days", { value: null });
    expect((await reset.json<Setting>()).value).toEqual(DAYS);
    expect(await inForce()).toEqual({ ...DAYS, reminder_before_due: 5 });
  });

  it("refuses a figure outside its own key's bounds, though inside another's, naming the box", async () => {
    // Nought is a lead time ops may set; a horizon of nought, or of ten days, is shorter than the date strip.
    const answer = await post("/api/settings/booking_days", { value: { ...DAYS, horizon: 10 } });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["booking_days.horizon"] } });
    // The reminder is refused whatever it says, as its flow holds it.
    const reminded = await post("/api/settings/booking_days", { value: { ...DAYS, reminder_before_due: 5 } });
    expect(reminded.status).toBe(400);
    expect(await reminded.json()).toMatchObject({ error: { fields: ["booking_days.reminder_before_due"] } });
    expect((await named("booking_days")).value).toEqual(DAYS);
    expect((await auditFor("setting.change")).results).toHaveLength(0);
  });

  // A rule may hold against another: here the address unlocking before a city's reminders, which fix tomorrow.
  it("refuses a rule that would break another, naming its box and the other rule's, and keeps the one in force", async () => {
    await env.DB.prepare(
      "INSERT INTO city_settings (city, key, value, updated_by, updated_at) VALUES ('Delhi', 'reminder_hour', '20', 'ops@localhost', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    const early = await post("/api/settings/address_unlock_hour", { value: 19 });
    expect(early.status).toBe(422);
    expect(await early.json()).toMatchObject({
      error: { code: "figures_conflict", fields: ["address_unlock_hour", "reminder_hour"] },
    });
    expect((await named("address_unlock_hour")).set_by).toBeNull();
    expect((await post("/api/settings/address_unlock_hour", { value: 20 })).status).toBe(200);
    // Put back to its default, 6 pm, it would unlock before Delhi's 8 pm reminders too, so the reset is refused.
    const reset = await post("/api/settings/address_unlock_hour", { value: null });
    expect(reset.status).toBe(422);
    expect(await reset.json()).toMatchObject({
      error: { code: "figures_conflict", fields: ["address_unlock_hour", "reminder_hour"] },
    });
    expect((await named("address_unlock_hour")).value).toBe(20);
    // Delhi's reminders at 8 pm would send nothing promotional, were its hours over by then.
    const over = await post("/api/settings/promotion_hours", { value: { opens: 540, closes: 1200 } });
    expect(over.status).toBe(422);
    expect(await over.json()).toMatchObject({
      error: { code: "figures_conflict", fields: ["promotion_hours.closes", "reminder_hour"] },
    });
    // And the other way: deadlines may not outrun the lapse.
    const lapse = await post("/api/settings/task_lapse_days", { value: 14 });
    expect(lapse.status).toBe(422);
    expect(await lapse.json()).toMatchObject({ error: { code: "figures_conflict" } });
  });

  it.each([
    ["move_proposal_hours", 24],
    ["credit_reminder_days", { first: 20, last: 5 }],
    ["check_in_days", { first: 2, second: 21 }],
    ["own_patch_nudge_days", 10],
  ])("neither lists nor sets %s, a wait of a flow's", async (name, value) => {
    expect((await post(`/api/settings/${name}`, { value })).status).toBe(400);
    expect((await post(`/api/settings/${name}`, { value: null })).status).toBe(400);
    expect((await settings()).map((each) => each.name)).not.toContain(name);
  });

  it("keeps the hours of calls and of promotional messages within 9 am to 9 pm, the end after the start, and each limit for one person to 1 to 5", async () => {
    for (const [name, value, fields, status] of [
      ["call_hours", { opens: 539, closes: 1260 }, ["call_hours.opens"], 400],
      ["call_hours", { opens: 540, closes: 1261 }, ["call_hours.closes"], 400],
      ["call_hours", { opens: 720, closes: 720 }, ["call_hours.closes", "call_hours.opens"], 422],
      ["promotion_hours", { opens: 539, closes: 1260 }, ["promotion_hours.opens"], 400],
      ["promotion_hours", { opens: 540, closes: 1261 }, ["promotion_hours.closes"], 400],
      ["promotion_hours", { opens: 720, closes: 720 }, ["promotion_hours.closes", "promotion_hours.opens"], 422],
      ["person_limits", { talks: 0, unanswered: 3, promotions: 1 }, ["person_limits.talks"], 400],
      ["person_limits", { talks: 1, unanswered: 6, promotions: 1 }, ["person_limits.unanswered"], 400],
      ["person_limits", { talks: 1, unanswered: 3, promotions: 6 }, ["person_limits.promotions"], 400],
    ] as const) {
      const answer = await post(`/api/settings/${name}`, { value });
      expect(answer.status, JSON.stringify(value)).toBe(status);
      expect(await answer.json()).toMatchObject({ error: { fields } });
      expect((await named(name)).set_by).toBeNull();
    }
    for (const name of ["call_hours", "promotion_hours"])
      expect((await post(`/api/settings/${name}`, { value: { opens: 600, closes: 1170 } })).status).toBe(200);
    expect(
      (await post("/api/settings/person_limits", { value: { talks: 5, unanswered: 5, promotions: 2 } })).status,
    ).toBe(200);
  });

  // With services every 60 days and a horizon of 45, Home offered a day the sheet could not show.
  it("refuses figures that fit their own bounds but not each other, naming the box and the one it must reach", async () => {
    await env.DB.prepare("UPDATE packages SET service_every_days = 60 WHERE code = 'standard'").run();
    const value = { ...DAYS, horizon: 45 };
    const answer = await post("/api/settings/booking_days", { value });
    expect(answer.status).toBe(422);
    expect(await answer.json()).toMatchObject({
      error: { code: "figures_conflict", fields: ["booking_days.horizon", "packages.service_every_days"] },
    });
    await env.DB.prepare("UPDATE packages SET service_every_days = 14 WHERE code = 'standard'").run();
    const lead = { ...DAYS, first_fit_lead: 30, horizon: 20 };
    expect(await (await post("/api/settings/booking_days", { value: lead })).json()).toMatchObject({
      error: { fields: ["booking_days.horizon", "booking_days.first_fit_lead"] },
    });
    expect((await named("booking_days")).value).toEqual(DAYS);
  });

  it("wants every figure, and refuses a set that leaves one out", async () => {
    const { invoice_prompt: _left_out, ...short } = DAYS;
    expect((await post("/api/settings/booking_days", { value: short })).status).toBe(400);
  });

  it("records who changed them, the old figures beside the new, and puts the committed ones back", async () => {
    await post("/api/settings/booking_days", { value: { ...DAYS, invoice_prompt: 5 } });
    await post("/api/settings/booking_days", { value: null });
    const { results } = await auditFor("setting.change");
    expect(results.map((entry) => entry.subject_id)).toEqual(["booking_days", "booking_days"]);
    const first = JSON.parse(results[0]?.detail ?? "{}") as { from: string; to: string; reset: boolean };
    expect(first).toMatchObject({ from: JSON.stringify(NEXT_VISIT_DAYS), reset: false });
    expect(JSON.parse(first.to)).toEqual({ ...NEXT_VISIT_DAYS, invoice_prompt: 5 });
    expect(JSON.parse(results[1]?.detail ?? "{}")).toMatchObject({ to: JSON.stringify(NEXT_VISIT_DAYS), reset: true });
    expect(await named("booking_days")).toMatchObject({ value: DAYS, set_by: null });
  });
});

// Each side's reward, set in the console (docs/decisions/0107-referral-rewards-in-the-console.md).
describe("what a referral earns", () => {
  const reward = (referrer: number, friend: number, days: number) => ({
    referrer_visits: referrer,
    friend_visits: friend,
    valid_days: days,
  });

  it("answers each side's visits and the credits' life, each with its own bounds, before anybody sets them", async () => {
    const rule = await named("referral_reward");
    expect(rule).toMatchObject({
      unit: "service visits",
      keys: ["referrer_visits", "friend_visits", "valid_days"],
      value: REFERRAL_REWARD,
      default: REFERRAL_REWARD,
      set_by: null,
    });
    expect((rule as Setting & { bounds: unknown }).bounds).toEqual({
      referrer_visits: { min: 0, max: 12, unit: "service visits" },
      friend_visits: { min: 0, max: 12, unit: "service visits" },
      valid_days: { min: 30, max: 1095, unit: "days" },
    });
  });

  it("takes each side apart, nothing for one of them, and a change after the first", async () => {
    expect((await post("/api/settings/referral_reward", { value: reward(3, 2, 180) })).status).toBe(200);
    const again = await post("/api/settings/referral_reward", { value: reward(0, 2, 180) });
    expect(again.status).toBe(200);
    expect(await again.json<Setting>()).toMatchObject({ value: reward(0, 2, 180), set_by: "ops@localhost" });
    expect((await readOpsInputs(env.DB, NOW)).referralReward).toEqual(reward(0, 2, 180));
    const { results } = await auditFor("setting.change");
    expect(results.map((entry) => JSON.parse(entry.detail) as unknown)).toEqual([
      { from: JSON.stringify(REFERRAL_REWARD), to: JSON.stringify(reward(3, 2, 180)), reset: false },
      { from: JSON.stringify(reward(3, 2, 180)), to: JSON.stringify(reward(0, 2, 180)), reset: false },
    ]);
  });

  it("refuses more than a year of visits, or credits that last less than a month, naming the box", async () => {
    const visits = await post("/api/settings/referral_reward", { value: reward(13, 3, 365) });
    expect(visits.status).toBe(400);
    expect(await visits.json()).toMatchObject({ error: { fields: ["referral_reward.referrer_visits"] } });
    const days = await post("/api/settings/referral_reward", { value: reward(3, 3, 7) });
    expect(await days.json()).toMatchObject({ error: { fields: ["referral_reward.valid_days"] } });
    expect((await named("referral_reward")).value).toEqual(REFERRAL_REWARD);
  });
});
