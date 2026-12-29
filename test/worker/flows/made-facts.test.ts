// What a flow ops made asks of whoever is in it, and of whoever starts it (src/domain/flows/made-facts.ts). Everyone is
// made up. NOW is Monday 21 September 2026, 6 pm in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { standardServiceDays } from "../../../src/domain/booking/packages.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { openRuns } from "../../../src/domain/flows/open-runs.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { createLogger } from "../../../src/log.ts";
import { CREDIT_REMINDER_DAYS } from "../../../src/policy/credit-reminders.ts";
import { MADE_FLOW_FACTS, type MadeFact, type StartEvent } from "../../../src/policy/flow-starts.ts";
import { ENGINE, type OnlyFor } from "../../../src/policy/flows.ts";
import { markDatabase } from "../basics.ts";
import {
  aConsent,
  aCustomOrder,
  aHold,
  aLead,
  aPayment,
  aPerson,
  aRefund,
  aTechnician,
  aVisit,
} from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { FIGURES, minute } from "./timed-pass.ts";

const NOW = new Date("2026-09-21T12:30:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const DAY = 24 * 60;
const JUST_NOW = at(-5).toISOString();
const LONG_AGO = at(-40 * DAY).toISOString();

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const passAt = (now: Date) => passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
const looks = async (now = NOW) =>
  serveMadeFlows(env.DB, () => Promise.resolve(passAt(now)), await madeSources(env.DB));

async function aFlow(event: StartEvent, onlyFor: readonly OnlyFor[] = []): Promise<void> {
  const starts = [{ event, often: "every_time" }];
  const steps = [
    { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "end" },
    { id: "end", kind: "end", outcome: "done" },
    { id: "gone", kind: "end", outcome: "nothing_sent" },
  ];
  const falls = [{ id: "f1", happens: "next_visit_booked", next: "gone" }];
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES ('made', 'Made', 90, 1, 0, '{}', ?1, ?1)`,
    at(-DAY).toISOString(),
  );
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition)
     VALUES ('made', 1, ?1, ?1, ?2, ?3)`,
    at(-DAY).toISOString(),
    ENGINE,
    JSON.stringify({ starts, only_for: onlyFor, leaves: [], steps, falls }),
  );
}

/** The facts so of each person in the flow. */
async function facts(now = NOW): Promise<Record<string, MadeFact[]>> {
  const [source] = await madeSources(env.DB);
  if (source === undefined) return {};
  const open = await openRuns(passAt(now), source, "every");
  return Object.fromEntries(
    open.map(({ personId, now: { facts: so } }) => [personId, MADE_FLOW_FACTS.filter((fact) => so.has(fact))]),
  );
}
const inIt = async () =>
  (await env.DB.prepare("SELECT person_id FROM flow_runs ORDER BY person_id").all<{ person_id: string }>()).results.map(
    (row) => row.person_id,
  );

/** The minute of an hour whose look finds what comes with a day. */
const LOOKED = new Date("2026-09-21T13:17:00.000Z");
const waitsUntil = (until: object) =>
  run(
    "UPDATE flow_versions SET definition = json_set(definition, '$.steps[0].until', json(?1))",
    JSON.stringify(until),
  );
const ended = async () =>
  (
    await env.DB.prepare("SELECT person_id FROM flow_runs WHERE outcome = 'done' ORDER BY person_id").all<{
      person_id: string;
    }>()
  ).results.map((row) => row.person_id);

const visit = (id: string, person_id: string, row: RowOf<"appointments"> = {}) =>
  aVisit({ id, person_id, first_seen_at: LONG_AGO, synced_at: LONG_AGO, window_start: LONG_AGO, ...row });
const DONE = { status: "completed", synced_at: JUST_NOW, window_start: at(-120).toISOString() } as const;
const leadOf = (person: string) => aLead(person, { source: "form", created_at: JUST_NOW });

beforeEach(async () => {
  await markDatabase();
  for (const id of ["asha", "bina", "chetan", "dev"]) await aPerson({ id });
  await aTechnician({ id: "t1" });
});

describe("what a flow ops made knows of whoever is in it", () => {
  it("knows nothing of someone new, and what comes true of them since", async () => {
    await aFlow("number_left");
    await leadOf("asha");
    await looks();
    expect(await facts()).toEqual({ asha: ["questions_left"] });
    await aConsent("asha");
    await aConsent("asha", { purpose: "whatsapp_launches" });
    await writeRow("current_patches", { id: "p", person_id: "asha", kind: "mono", recorded_at: JUST_NOW }, {});
    await writeRow("person_attribution", { person_id: "asha", lost_reason: "price", updated_at: JUST_NOW }, {});
    const sent = { person_id: "asha", subject_id: "asha", state: "sent", created_at: JUST_NOW } as const;
    await writeRow("outbound_messages", { id: "m1", kind: "own_patch_welcome", ...sent }, {});
    await writeRow("outbound_messages", { id: "m2", kind: "review_request", ...sent }, {});
    expect((await facts()).asha).toEqual([
      "agreed_to_launches",
      "agreed_to_visits",
      "own_patch",
      "own_patch_welcomed",
      "questions_left",
      "person_lost",
      "review_asked",
    ]);
  });

  it("knows of a hair patch on order for them, until the order is cancelled", async () => {
    await aFlow("number_left");
    await leadOf("asha");
    await looks();
    await aCustomOrder({ person_id: "asha" });
    expect((await facts()).asha).toContain("on_order");
    await env.DB.prepare("UPDATE custom_orders SET state = 'cancelled'").run();
    expect((await facts()).asha).not.toContain("on_order");
  });

  it.each<[string, RowOf<"appointments">, MadeFact[]]>([
    [
      "a visit to come",
      { window_start: at(DAY).toISOString() },
      ["agreed_to_visits", "booked_since", "visit_booked_or_own_service_done"],
    ],
    [
      "a fit to come",
      { window_start: at(DAY).toISOString(), type: "first_fit" },
      ["agreed_to_visits", "booked_since", "fit_booked", "fit_was_booked", "visit_booked_or_own_service_done"],
    ],
    [
      "a fit booked since, and called off",
      { first_seen_at: at(1).toISOString(), type: "first_fit", status: "cancelled" },
      ["fit_was_booked"],
    ],
    [
      "a visit booked since, and done",
      { ...DONE, first_seen_at: at(1).toISOString() },
      ["agreed_to_visits", "booked_since"],
    ],
    ["a visit done before", { status: "completed" }, ["agreed_to_visits"]],
    ["one removed", { window_start: at(DAY).toISOString(), deleted_at: JUST_NOW }, []],
  ])("knows of another visit: %s", async (_name, row, so) => {
    await aFlow("number_left");
    await leadOf("asha");
    await looks();
    await visit("another", "asha", row);
    expect((await facts(at(2))).asha?.filter((fact) => fact !== "questions_left")).toEqual(so);
  });

  it("knows of the visit it is about, and never takes that one for another", async () => {
    await aFlow("visit_booked");
    const booked = { first_seen_at: JUST_NOW, window_start: at(2 * DAY).toISOString() };
    await visit("demo", "asha", { ...booked, type: "consultation" });
    await visit("patch", "bina", { ...booked, type: "replacement" });
    await visit("own", "chetan", { ...booked, tier: "own_patch" });
    await looks();
    const about = async (person: string) =>
      (await facts())[person]?.filter(
        (fact) => !["agreed_to_visits", "questions_left", "visit_booked_or_own_service_done"].includes(fact),
      );
    expect(await about("asha")).toEqual(["demo"]);
    expect(await about("bina")).toEqual(["replacement"]);
    expect(await about("chetan")).toEqual(["own_patch_service"]);
    await run("UPDATE appointments SET status = 'cancelled' WHERE id = 'demo'");
    await writeRow(
      "visit_outcomes",
      { id: "o", appointment_id: "demo", outcome: "done", lost_reason: "price", updated_at: JUST_NOW },
      {},
    );
    expect(await about("asha")).toEqual(["demo", "demo_lost", "visit_cancelled"]);
  });

  it("knows of a visit after the one it is about, whenever that was booked", async () => {
    await aFlow("service_done");
    await visit("service", "asha", DONE);
    await looks();
    await visit("later", "asha", { status: "completed", window_start: at(-60).toISOString() });
    expect((await facts()).asha).toContain("booked_since");
  });

  it("knows of a second service, and of no other", async () => {
    await aFlow("service_done");
    const done = (days: number) => ({ ...DONE, window_start: at(-days * DAY).toISOString() });
    await visit("asha-1", "asha", { ...done(40), synced_at: LONG_AGO });
    for (const person of ["asha", "bina"]) await visit(`${person}-now`, person, done(1));
    for (const days of [40, 20])
      await visit(`chetan-${String(days)}`, "chetan", { ...done(days), synced_at: LONG_AGO });
    await visit("chetan-now", "chetan", done(1));
    await looks();
    const known = Object.entries(await facts()).map(([who, so]) => [who, so.includes("second_service")]);
    expect(Object.fromEntries(known)).toEqual({ asha: true, bina: false, chetan: false });
  });

  it("knows once a service is past due, and waits by the day it falls due", async () => {
    const every = await standardServiceDays(env.DB);
    await aFlow("service_due");
    await waitsUntil({ before: "service_due", by: { days: 1 } });
    const lead = FIGURES.nextVisitDays.reminder_before_due;
    await visit("last", "asha", { status: "completed", window_start: at((lead - every) * DAY).toISOString() });
    await looks(LOOKED);
    const after = (days: number) => new Date(LOOKED.getTime() + days * DAY * 60_000);
    expect((await facts(after(lead))).asha).not.toContain("service_overdue");
    expect((await facts(after(lead + 1))).asha).toContain("service_overdue");
    await looks(after(lead - 2));
    expect(await ended()).toEqual([]);
    await looks(after(lead - 1));
    expect(await ended()).toEqual(["asha"]);
  });

  it("knows once the free visits that end are used, and waits by the day they end", async () => {
    const days = CREDIT_REMINDER_DAYS.first;
    await aFlow("credits_ending");
    await waitsUntil({ before: "credits_end", by: { days: 1 } });
    for (const personId of ["asha", "bina"]) {
      const given = { visits: 1, source: "ops", sourceId: personId, now: new Date(LONG_AGO) } as const;
      await grantCredits(env.DB, { personId, ...given, expiresAt: at(days * DAY) }).run();
    }
    await looks(LOOKED);
    const spent = { kind: "redeem", visits: -1, source_kind: "ops", source_id: "s", created_at: JUST_NOW } as const;
    const grant = await env.DB.prepare("SELECT id FROM credit_ledger WHERE person_id = 'bina'").first<string>("id");
    await writeRow("credit_ledger", { id: "spent", person_id: "bina", ...spent }, { grant_id: grant });
    const known = Object.entries(await facts()).map(([who, so]) => [who, so.includes("credits_used")]);
    expect(Object.fromEntries(known)).toEqual({ asha: false, bina: true });
    const after = (count: number) => new Date(LOOKED.getTime() + count * DAY * 60_000);
    await looks(after(days - 2));
    expect(await ended()).toEqual([]);
    await looks(after(days - 1));
    expect(await ended()).toEqual(["asha", "bina"]);
  });

  it("lets go within the minute of whoever books, or pays for a booking still to be made", async () => {
    await aFlow("number_left");
    for (const person of ["asha", "bina", "chetan"]) await leadOf(person);
    await looks();
    await visit("booked", "asha", { window_start: at(DAY).toISOString() });
    await aHold({ person_id: "bina", technician_id: "t1", confirmed_at: at(1).toISOString() });
    await minute(at(2));
    const { results } = await env.DB.prepare("SELECT person_id FROM flow_runs WHERE outcome = 'left' ORDER BY 1").all();
    expect(results).toEqual([{ person_id: "asha" }, { person_id: "bina" }]);
  });
});

describe("whom a flow is only for", () => {
  it("takes them by where they are with us as they start it", async () => {
    const fits = { status: "completed", type: "first_fit" } as const;
    await visit("demo", "bina", { status: "completed", type: "consultation" });
    await visit("lapsed", "chetan", { ...fits, window_start: at(-200 * DAY).toISOString() });
    await visit("lately", "dev", { ...fits, window_start: at(-5 * DAY).toISOString() });
    for (const person of ["asha", "bina", "chetan", "dev"]) await leadOf(person);
    await aFlow("number_left");
    for (const [stage, who] of [
      ["lead", "asha"],
      ["consulted", "bina"],
      ["fitted", "chetan"],
      ["active", "dev"],
    ] as const) {
      await run("DELETE FROM flow_runs");
      await run("UPDATE flow_versions SET definition = json_set(definition, '$.only_for', json_array(?1))", stage);
      await looks();
      expect(await inIt(), stage).toEqual([who]);
    }
  });

  it("takes those who came by a campaign link, by ops' word before their first touch", async () => {
    const by = { utm_source: "society", utm_medium: "poster", created_by: "ops@localhost", created_at: LONG_AGO };
    const link = (id: string) =>
      writeRow("campaign_links", { id, kind: "society", slug: id, code: id, name: id, utm_campaign: id, ...by }, {});
    const attributed = (person_id: string, tagged_link_id?: string) => ({
      person_id,
      updated_at: LONG_AGO,
      ...(tagged_link_id === undefined
        ? {}
        : { tagged_link_id, tagged_channel: "society", tagged_by: "ops@localhost", tagged_at: LONG_AGO }),
    });
    await link("towers");
    await link("mall");
    const touch = (id: string, link_id: string) =>
      writeRow("touches", { id, at: LONG_AGO, link_id, channel: "society", campaign_signal: 1 }, {});
    await touch("t-asha", "towers");
    await touch("t-bina", "towers");
    await writeRow("person_attribution", { ...attributed("asha"), first_touch_id: "t-asha" }, {});
    await writeRow("person_attribution", { ...attributed("bina", "mall"), first_touch_id: "t-bina" }, {});
    await writeRow("person_attribution", attributed("chetan", "towers"), {});
    for (const person of ["asha", "bina", "chetan", "dev"]) await leadOf(person);
    await aFlow("number_left", [{ came_by: "towers" }]);
    await looks();
    expect(await inIt()).toEqual(["asha", "chetan"]);
  });

  it("takes those whose visit was for a fit, or for a service, and nobody it is about no visit of", async () => {
    await aFlow("visit_booked", ["a_fit"]);
    const booked = { first_seen_at: JUST_NOW, window_start: at(2 * DAY).toISOString() };
    await visit("fit", "asha", { ...booked, type: "first_fit" });
    await visit("service", "bina", booked);
    await visit("demo-and-fit", "chetan", { ...booked, type: "first_fit", one_visit: "booked" });
    await looks();
    expect(await inIt()).toEqual(["asha"]);
    await run("DELETE FROM flow_runs");
    await run("UPDATE flow_versions SET definition = json_set(definition, '$.only_for', json_array('a_service'))");
    await looks();
    expect(await inIt()).toEqual(["bina"]);
  });

  it("knows what visit a payment, and a refund of one, was for", async () => {
    const paid = { created_at: LONG_AGO, captured_at: LONG_AGO };
    for (const [person, type] of [
      ["asha", "service"],
      ["bina", "first_fit"],
    ] as const) {
      await visit(`v-${person}`, person, { type, status: "completed" });
      await aPayment({ ...paid, id: `old-${person}`, person_id: person, appointment_id: `v-${person}` });
      await aRefund({ payment_id: `old-${person}`, status: "processed", processed_at: JUST_NOW });
    }
    await aFlow("refund_made", ["a_service"]);
    await looks();
    expect(await inIt()).toEqual(["asha"]);
    await run("DELETE FROM flow_runs");
    await run("UPDATE payments SET created_at = ?1", JUST_NOW);
    await run("UPDATE flow_versions SET definition = json_set(definition, '$.starts[0].event', 'payment_made')");
    await looks();
    expect(await inIt()).toEqual(["asha"]);
  });

  it("takes only whoever all of it is true of, and nobody where one part is not known", async () => {
    for (const person of ["asha", "bina"]) await leadOf(person);
    await aConsent("asha", { purpose: "whatsapp_launches" });
    await visit("demo", "bina", { status: "completed", type: "consultation" });
    await aConsent("bina", { purpose: "whatsapp_launches" });
    await leadOf("chetan");
    await aFlow("number_left", ["lead", "agreed_to_launches"]);
    await looks();
    expect(await inIt()).toEqual(["asha"]);
    await run("DELETE FROM flow_runs");
    await run("UPDATE flow_versions SET definition = json_set(definition, '$.only_for', json_array('paid'))");
    await looks();
    expect(await inIt()).toEqual([]);
  });
});
