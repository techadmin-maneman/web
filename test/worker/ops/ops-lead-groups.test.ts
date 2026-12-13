// The people who have not booked yet on the ops surface (src/routes/ops/lead-groups.ts): the cohorts, a cohort's
// people, its message and its call list. Who is in which is tested in test/worker/leads/lead-groups.test.ts, and the
// send's races in ./ops-cohorts.test.ts, whose code it shares. NOW is Monday 21 September 2026, 12 noon in India. Every
// name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import type { App } from "../../../src/http/context.ts";
import { aConsent, aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person as staff } from "./staff-fixtures.ts";

const AT = NOW.toISOString();
const SENT = { template: "cohort_consultation_v1", confirm: true };
let ops: App;

/** Someone who saw the times in this city and picked none. */
async function sawTimes(name: string, city: string, row: { readonly mobile_e164?: string } = {}) {
  const { id = "" } = await aPerson({ name, contactable: 1, ...row });
  await writeRow(
    "leads",
    {
      id: crypto.randomUUID(),
      person_id: id,
      created_at: AT,
      source: "form",
      request_id: "r",
      city,
      pincode: city === "Delhi" ? "110017" : "122018",
      pincode_at: AT,
      pincode_served: 1,
    },
    {},
  );
  return id;
}

const takesNews = (id: string) =>
  aConsent(id, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });

const sendTo = (app: App, group: string, body: object, bindings = {}) =>
  request(
    app,
    `/api/lead-groups/${group}/sends`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    bindings,
  );

/** The console as a member of staff with these roles calls it. */
async function consoleAs(email: string, roles: Parameters<typeof listStaff>[1]): Promise<App> {
  await enforce();
  await listStaff(email, roles);
  return opsAs(staff(email));
}

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  for (const [pincode, area, city] of [
    ["122018", "Sector 65", "Gurgaon"],
    ["110017", "Saket", "Delhi"],
  ] as const) {
    await writeRow("serviceable_pincodes", { pincode, area, city, served: 1 }, {});
  }
});

describe("GET /api/lead-groups", () => {
  it("lists the seven cohorts in the page's order, with who stopped today", async () => {
    await sawTimes("Rohit Malhotra", "Gurgaon");
    const res = await request(ops, "/api/lead-groups");

    expect(res.status).toBe(200);
    const { groups } = await res.json<{ groups: { id: string }[] }>();
    expect(groups[0]).toEqual({ id: "times", leads: 1, joined_today: 1, newest_at: AT });
    expect(groups.map((group) => group.id)).toEqual(["times", "pincode", "code", "outside", "look", "wrote", "met"]);
  });
});

describe("GET /api/lead-groups/{id}", () => {
  it("gives its people with their place and source, and no number that is now someone else's", async () => {
    const rohit = await sawTimes("Rohit Malhotra", "Gurgaon", { mobile_e164: "+919810000001" });
    const asha = await sawTimes("Asha Rao", "Delhi");
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(asha).run();

    expect(await (await request(ops, "/api/lead-groups/times")).json()).toEqual({
      leads: [
        { id: asha, name: "Asha Rao", mobile: null, place: "Delhi", channel: "direct", at: AT, reach: "none" },
        {
          id: rohit,
          name: "Rohit Malhotra",
          mobile: "+919810000001",
          place: "Gurgaon",
          channel: "direct",
          at: AT,
          reach: "call",
        },
      ],
    });
  });

  it("is empty for a cohort with no one in it, and refuses one there is not", async () => {
    expect(await (await request(ops, "/api/lead-groups/look")).json()).toEqual({ leads: [] });
    expect((await request(ops, "/api/lead-groups/booked")).status).toBe(400);
  });

  it("gives only the people in the caller's own places", async () => {
    await sawTimes("Rohit Malhotra", "Gurgaon");
    const asha = await sawTimes("Asha Rao", "Delhi");
    const delhi = await consoleAs("delhi-growth@maneman.in", ["growth:view:city:Delhi"]);

    expect(await (await request(delhi, "/api/lead-groups/times")).json()).toMatchObject({ leads: [{ id: asha }] });
    expect(await (await request(delhi, "/api/lead-groups/times/calls")).json()).toMatchObject({
      calls: [{ id: asha }],
    });
    const { groups } = await (await request(delhi, "/api/lead-groups")).json<{ groups: object[] }>();
    expect(groups[0]).toMatchObject({ id: "times", leads: 1 });
  });
});

describe("how long someone stays in their cohort", () => {
  it("is ops' to set, for the list, its people, their call list and their message alike", async () => {
    await sawTimes("Rohit Malhotra", "Gurgaon");
    const eightDaysAgo = new Date(NOW.getTime() - 8 * 86_400_000).toISOString();
    await env.DB.prepare("UPDATE leads SET created_at = ?1, pincode_at = ?1").bind(eightDaysAgo).run();
    const seen = async (app: App) => {
      const answers = ["/api/lead-groups", "/api/lead-groups/times", "/api/lead-groups/times/calls"].map(async (path) =>
        (await request(app, path)).json<{ groups?: { leads: number }[]; leads?: []; calls?: [] }>(),
      );
      const [list, people, toCall] = await Promise.all(answers);
      const plan = await (await sendTo(app, "times", { ...SENT, confirm: false })).json<{ members: number }>();
      return [list?.groups?.[0]?.leads, people?.leads?.length, toCall?.calls?.length, plan.members];
    };
    expect(await seen(ops)).toEqual([1, 1, 1, 1]);

    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('lead_group_days', '7', 'ops@localhost', ?1)",
    )
      .bind(AT)
      .run();
    expect(await seen(appFor("local", fakeDependencies(), {}, "ops"))).toEqual([0, 0, 0, 0]);
  });
});

describe("POST /api/lead-groups/{id}/sends", () => {
  it("says who it would reach, then sends it once, named in Activity and in their copy of their data", async () => {
    const rohit = await sawTimes("Rohit Malhotra", "Gurgaon");
    await takesNews(rohit);
    await sawTimes("Asha Rao", "Delhi");
    const queue = fakeQueue();

    const asked = await sendTo(ops, "times", { ...SENT, confirm: false });
    expect(await asked.json()).toEqual({ members: 2, sending: 1, to_call: 1, had_it: 0, sent: false });
    const sent = await sendTo(ops, "times", SENT, { MESSAGE_QUEUE: queue });
    expect(await sent.json()).toEqual({ members: 2, sending: 1, to_call: 1, had_it: 0, sent: true });

    expect(queue.sent).toHaveLength(1);
    expect(await env.DB.prepare("SELECT person_id, cohort_id, lead_group FROM cohort_sends").all()).toMatchObject({
      results: [{ person_id: rohit, cohort_id: null, lead_group: "times" }],
    });
    expect((await sendTo(ops, "times", SENT)).status).toBe(409);
    const { entries } = await (await request(ops, "/api/activity?limit=50")).json<{ entries: object[] }>();
    expect(entries).toContainEqual(
      expect.objectContaining({
        action: "cohort.send",
        subject: { kind: "lead_group", id: "times", label: "Saw the times, picked none" },
      }),
    );
    expect((await readPersonData(env.DB, env.BACKUPS, rohit)).cohort_sends).toMatchObject([
      { name: "Saw the times, picked none", template: "cohort_consultation_v1" },
    ]);
  });

  // Opening the message's panel asks who it would reach, which Activity listed as a message sent.
  it("is written as asking until it is confirmed", async () => {
    await sendTo(ops, "times", { ...SENT, confirm: false });
    const { entries } = await (await request(ops, "/api/activity?limit=50")).json<{ entries: object[] }>();
    expect(entries).toEqual([]);
    expect(await env.DB.prepare("SELECT json_extract(detail, '$.asks') AS asks FROM audit_log").all()).toMatchObject({
      results: expect.arrayContaining([{ asks: 1 }]) as object[],
    });
  });

  it("holds back who had it as a PostHog cohort's member", async () => {
    const rohit = await sawTimes("Rohit Malhotra", "Gurgaon");
    await takesNews(rohit);
    await writeRow("usage_cohorts", { posthog_id: 41, name: "Booked, never paid", posthog_count: 1 }, {});
    await writeRow(
      "cohort_sends",
      { id: "s1", cohort_id: 41, person_id: rohit, template: "cohort_consultation_v1", created_at: AT },
      {},
    );
    const asked = await sendTo(ops, "times", { ...SENT, confirm: false });
    expect(await asked.json()).toMatchObject({ sending: 0, had_it: 1 });
  });

  it("sends nothing to those outside our area, nor a message but the invitation to book", async () => {
    expect((await sendTo(ops, "outside", SENT)).status).toBe(400);
    expect((await sendTo(ops, "times", { ...SENT, template: "cohort_app_v1" })).status).toBe(400);
  });

  it("is Growth's to send, and Care's only to see", async () => {
    const care = await consoleAs("care@maneman.in", ["clients_care:manage:national"]);
    expect((await request(care, "/api/lead-groups/times")).status).toBe(200);
    expect((await sendTo(care, "times", SENT)).status).toBe(403);
  });
});

describe("GET /api/lead-groups/{id}/calls", () => {
  it("lists those reached by a call, with their numbers", async () => {
    await takesNews(await sawTimes("Rohit Malhotra", "Gurgaon"));
    const asha = await sawTimes("Asha Rao", "Delhi", { mobile_e164: "+919810000002" });
    expect(await (await request(ops, "/api/lead-groups/times/calls")).json()).toEqual({
      calls: [{ id: asha, name: "Asha Rao", city: "Delhi", mobile: "+919810000002" }],
    });
  });

  it("says where someone in none of our cities is by the pincode they gave", async () => {
    const { id = "" } = await aPerson({ name: "Neha Iyer", contactable: 1 });
    await writeRow(
      "leads",
      {
        id: crypto.randomUUID(),
        person_id: id,
        created_at: AT,
        source: "form",
        request_id: "r",
        number_proved_at: AT,
        pincode: "400050",
        pincode_at: AT,
        pincode_served: 0,
      },
      {},
    );
    expect(await (await request(ops, "/api/lead-groups/outside/calls")).json()).toMatchObject({
      calls: [{ id, city: "400050" }],
    });
  });
});
