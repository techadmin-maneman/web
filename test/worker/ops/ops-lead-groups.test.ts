// The people who have not booked yet on the ops surface (src/routes/ops/lead-groups.ts): the cohorts, a cohort's
// people, its message and its call list. Who is in which is tested in test/worker/leads/lead-groups.test.ts, and the
// send's races in ./ops-cohorts.test.ts, whose code it shares. NOW is Monday 21 September 2026, 12 noon in India. Every
// name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { SEND_PART } from "../../../src/domain/analytics/cohort-sends.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import type { App } from "../../../src/http/context.ts";
import { aConsent, aPerson, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person as staff } from "./staff-fixtures.ts";

const AT = NOW.toISOString();
const SENT = { template: "cohort_consultation_v1", confirm: true, whom: "both" };
/** A part of a cohort with nobody in it, as a send counts it. */
const NOBODY = { members: 0, sending: 0, to_call: 0, had_it: 0 };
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

const LAST_7 = "joined_from=2026-09-15&joined_to=2026-09-21";

/** That they first reached us this many days ago. */
async function joined(id: string, days: number): Promise<void> {
  const at = new Date(NOW.getTime() - days * 86_400_000).toISOString();
  await env.DB.prepare("UPDATE leads SET created_at = ?2, pincode_at = ?2 WHERE person_id = ?1").bind(id, at).run();
}

/** Everyone a cohort's message was sent to. */
const sentTo = async () =>
  (await env.DB.prepare("SELECT person_id FROM cohort_sends").all<{ person_id: string }>()).results.map(
    (row) => row.person_id,
  );

const takesNews = (id: string) =>
  aConsent(id, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });

/** The one person there is, their lead and their consent copied until there are `count` such people. */
async function copiedUpTo(count: number): Promise<void> {
  const copied = async (table: string, changed: Record<string, string>) => {
    const { results } = await env.DB.prepare(`SELECT name FROM pragma_table_info('${table}')`).all<{ name: string }>();
    const names = results.map(({ name }) => name);
    await env.DB.prepare(
      `WITH RECURSIVE nth (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM nth WHERE n < ?1)
       INSERT INTO ${table} (${names.join(", ")})
       SELECT ${names.map((name) => changed[name] ?? `t.${name}`).join(", ")} FROM nth JOIN (SELECT * FROM ${table}) t`,
    )
      .bind(count - 1)
      .run();
  };
  await copied("people", { id: "'copy-' || n", mobile_e164: "'+9170000' || (10000 + n)" });
  for (const table of ["leads", "consents"])
    await copied(table, { id: `'${table}-' || n`, person_id: "'copy-' || n", request_id: "'copy-' || n" });
}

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
  it("lists the seven cohorts in the page's order, each by where its people stand", async () => {
    await sawTimes("Rohit Malhotra", "Gurgaon");
    const res = await request(ops, "/api/lead-groups");

    expect(res.status).toBe(200);
    const { groups, before } = await res.json<{ groups: { id: string }[]; before: null }>();
    expect(groups[0]).toEqual({
      id: "times",
      booked: 0,
      contacted: 0,
      not_contacted: 1,
      dont_contact: 0,
      lost: 0,
      before: null,
    });
    expect(before).toBeNull();
    expect(groups.map((group) => group.id)).toEqual(["times", "pincode", "code", "outside", "look", "wrote", "met"]);
  });

  it("sets the days asked for against the same number before, as their people stood then", async () => {
    const earlier = await sawTimes("Rohit Malhotra", "Gurgaon");
    await joined(earlier, 10);
    await sawTimes("Asha Rao", "Delhi");
    expect(await (await request(ops, `/api/lead-groups?${LAST_7}`)).json()).toMatchObject({
      groups: expect.arrayContaining([expect.objectContaining({ id: "times", not_contacted: 1 })]) as object[],
      before: { from: "2026-09-08", to: "2026-09-14", stood_on: "2026-09-14", came: 1, booked: 0 },
    });
  });
});

describe("GET /api/lead-groups/{id}", () => {
  it("gives its people with their place and source, and no number that is now someone else's", async () => {
    const rohit = await sawTimes("Rohit Malhotra", "Gurgaon", { mobile_e164: "+919810000001" });
    const asha = await sawTimes("Asha Rao", "Delhi");
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(asha).run();

    const { leads } = await (await request(ops, "/api/lead-groups/times")).json<{ leads: { id: string }[] }>();
    expect(leads).toHaveLength(2);
    expect(leads.find(({ id }) => id === asha)).toMatchObject({
      mobile: null,
      place: "Delhi",
      status: "dont_contact",
      reach: "none",
    });
    expect(leads.find(({ id }) => id === rohit)).toEqual({
      id: rohit,
      name: "Rohit Malhotra",
      mobile: "+919810000001",
      status: "not_contacted",
      channel: "direct",
      campaign: null,
      joined_at: AT,
      last: null,
      reach: "call",
      lead_group: "times",
      step: "new",
      visit_type: null,
      lost: null,
      place: "Gurgaon",
    });
  });

  it("says why someone was lost in words, and that a cohort's message was the last contact", async () => {
    const rohit = await sawTimes("Rohit Malhotra", "Gurgaon");
    const asha = await sawTimes("Asha Rao", "Delhi");
    await writeRow("person_attribution", { person_id: rohit, lost_reason: "price", lost_at: AT, updated_at: AT }, {});
    await writeRow(
      "cohort_sends",
      { id: "s1", lead_group: "times", person_id: asha, template: "cohort_consultation_v1", created_at: AT },
      {},
    );
    const { leads } = await (
      await request(ops, "/api/lead-groups/times")
    ).json<{ leads: { id: string; lost: string | null }[] }>();
    expect(leads.find(({ id }) => id === rohit)).toMatchObject({ status: "lost", step: "lost", last: null });
    expect(leads.find(({ id }) => id === rohit)?.lost).not.toBe("price");
    expect(leads.find(({ id }) => id === asha)).toMatchObject({
      status: "contacted",
      last: { kind: "messaged", at: AT, way: null, outcome: null },
    });
  });

  it("gives everyone nobody has contacted, whichever cohort they are in", async () => {
    const times = await sawTimes("Rohit Malhotra", "Gurgaon");
    const booked = await sawTimes("Neha Iyer", "Gurgaon");
    await aVisit({ person_id: booked, type: "consultation" });
    const { leads } = await (
      await request(ops, "/api/lead-groups/not_contacted")
    ).json<{ leads: { id: string; lead_group: string }[] }>();
    expect(leads.map((lead) => [lead.id, lead.lead_group])).toEqual([[times, "times"]]);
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
    expect(groups[0]).toMatchObject({ id: "times", not_contacted: 1 });
  });
});

describe("the days they joined in", () => {
  it("keep the list, its people, their call list and their message to the same people", async () => {
    await joined(await sawTimes("Rohit Malhotra", "Gurgaon"), 60);
    await sawTimes("Asha Rao", "Delhi");
    const seen = async (from: string) => {
      const days = { joined_from: from, joined_to: "2026-09-21" };
      const query = new URLSearchParams(days).toString();
      const answers = ["", "/times", "/times/calls"].map(async (path) =>
        (await request(ops, `/api/lead-groups${path}?${query}`)).json<{
          groups?: { not_contacted: number }[];
          leads?: [];
          calls?: [];
        }>(),
      );
      const [list, people, toCall] = await Promise.all(answers);
      const plan = await (
        await sendTo(ops, "times", { ...SENT, ...days, confirm: false })
      ).json<{ not_contacted: { members: number } }>();
      return [
        list?.groups?.[0]?.not_contacted,
        people?.leads?.length,
        toCall?.calls?.length,
        plan.not_contacted.members,
      ];
    };
    expect(await seen("2026-09-15")).toEqual([1, 1, 1, 1]);
    expect(await seen("2026-06-24")).toEqual([2, 2, 2, 2]);
  });

  it("are the only people a message is sent to", async () => {
    const old = await sawTimes("Rohit Malhotra", "Gurgaon");
    await joined(old, 60);
    const recent = await sawTimes("Asha Rao", "Delhi");
    for (const id of [old, recent]) await takesNews(id);
    const sent = await sendTo(
      ops,
      "times",
      { ...SENT, joined_from: "2026-09-15", joined_to: "2026-09-21" },
      { MESSAGE_QUEUE: fakeQueue() },
    );
    expect(sent.status).toBe(200);
    expect(await sentTo()).toEqual([recent]);
  });
});

describe("POST /api/lead-groups/{id}/sends", () => {
  it("says who it would reach, then sends it once, named in Activity and in their copy of their data", async () => {
    const rohit = await sawTimes("Rohit Malhotra", "Gurgaon");
    await takesNews(rohit);
    await sawTimes("Asha Rao", "Delhi");
    const queue = fakeQueue();

    const asked = await sendTo(ops, "times", { ...SENT, confirm: false });
    expect(await asked.json()).toEqual({
      not_contacted: { members: 2, sending: 1, to_call: 1, had_it: 0 },
      contacted: NOBODY,
      sent: false,
    });
    const sent = await sendTo(ops, "times", SENT, { MESSAGE_QUEUE: queue });
    expect(await sent.json()).toEqual({
      not_contacted: { members: 2, sending: 1, to_call: 1, had_it: 0 },
      contacted: NOBODY,
      sent: true,
    });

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

  // D1 takes only so many statements from one request, and one part failing must not cost the rest, nor send twice.
  it("goes to a thousand and more in parts, and after a part that failed, sends only to the rest", async () => {
    const many = SEND_PART + 50;
    await takesNews(await sawTimes("Rohit Malhotra", "Gurgaon"));
    await copiedUpTo(many);
    const queue = fakeQueue();
    const failsAfterOne = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: (statements: D1PreparedStatement[]) =>
        queue.sent.length > 0 ? Promise.reject(new Error("D1_ERROR: overloaded")) : env.DB.batch(statements),
    } as unknown as D1Database;

    const failed = await sendTo(ops, "times", SENT, { MESSAGE_QUEUE: queue, DB: failsAfterOne });
    expect(failed.status).toBe(500);
    expect([queue.sent.length, (await sentTo()).length]).toEqual([SEND_PART, SEND_PART]);

    const again = await sendTo(ops, "times", SENT, { MESSAGE_QUEUE: queue });
    expect(await again.json()).toMatchObject({ not_contacted: { sending: 50 }, sent: true });
    expect([queue.sent.length, new Set(await sentTo()).size, (await sentTo()).length]).toEqual([many, many, many]);
    const turns = await env.DB.prepare("SELECT COUNT(DISTINCT due_at) AS n FROM outbound_messages").first<number>("n");
    expect(turns).toBe(many);
    const logged = await env.DB.prepare(
      "SELECT SUM(detail ->> '$.sent') AS n FROM audit_log WHERE action = 'cohort.send'",
    ).first<number>("n");
    expect(logged).toBe(many);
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
    expect(await asked.json()).toMatchObject({ contacted: { sending: 0, had_it: 1 } });
  });

  it("goes to those chosen of the people shown, and never to one booked, lost or not to be contacted", async () => {
    const names = ["Untouched", "Not shown", "Called", "Booked", "Lost", "Stopped"] as const;
    const people = {} as Record<(typeof names)[number], string>;
    for (const name of names) {
      people[name] = await sawTimes(name, "Gurgaon");
      await takesNews(people[name]);
    }
    await writeRow(
      "lead_contacts",
      { id: "c1", person_id: people.Called, way: "call", outcome: "no_answer", at: AT, logged_by: "g@maneman.test" },
      {},
    );
    await aVisit({ person_id: people.Booked, type: "consultation" });
    await writeRow(
      "person_attribution",
      { person_id: people.Lost, lost_reason: "price", lost_at: AT, updated_at: AT },
      {},
    );
    await aConsent(people.Stopped, {
      purpose: "whatsapp_launches",
      notice_version: "whatsapp-launches-v1",
      granted: 0,
      created_at: "2026-09-21T07:00:00.000Z",
      source: "whatsapp_stop",
    });
    const among = names.filter((name) => name !== "Not shown").map((name) => people[name]);
    const send = (whom: string) => sendTo(ops, "times", { ...SENT, whom, among }, { MESSAGE_QUEUE: fakeQueue() });

    expect(await (await send("not_contacted")).json()).toMatchObject({
      not_contacted: { members: 1, sending: 1 },
      contacted: { members: 1, sending: 0 },
    });
    expect(await sentTo()).toEqual([people.Untouched]);
    expect((await send("contacted")).status).toBe(200);
    expect((await sentTo()).toSorted()).toEqual([people.Untouched, people.Called].toSorted());
    expect((await send("both")).status).toBe(409);
  });

  it("goes to everyone nobody has contacted, each in their own cohort, but those outside our area", async () => {
    const times = await sawTimes("Rohit Malhotra", "Gurgaon");
    const outside = await sawTimes("Asha Rao", "Delhi");
    await env.DB.prepare("UPDATE leads SET pincode_served = 0 WHERE person_id = ?1").bind(outside).run();
    for (const id of [times, outside]) await takesNews(id);
    const sent = await sendTo(ops, "not_contacted", SENT, { MESSAGE_QUEUE: fakeQueue() });
    expect(await sent.json()).toMatchObject({ not_contacted: { members: 1, sending: 1 }, sent: true });
    expect(await env.DB.prepare("SELECT person_id, lead_group FROM cohort_sends").all()).toMatchObject({
      results: [{ person_id: times, lead_group: "times" }],
    });
    const { entries } = await (await request(ops, "/api/activity?limit=50")).json<{ entries: object[] }>();
    expect(entries).toContainEqual(
      expect.objectContaining({ subject: { kind: "lead_group", id: "not_contacted", label: "Not contacted" } }),
    );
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
    // Nobody calls someone who has booked.
    await aVisit({ person_id: await sawTimes("Kabir Sethi", "Delhi"), type: "consultation" });
    expect(await (await request(ops, "/api/lead-groups/times/calls")).json()).toEqual({
      calls: [{ id: asha, name: "Asha Rao", status: "not_contacted", city: "Delhi", mobile: "+919810000002" }],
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
