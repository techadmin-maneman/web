// The PostHog cohorts on the ops surface (src/routes/ops/cohorts.ts): Growth › Cohorts, a cohort's page and a client's
// use, as the console reads them; the reads themselves are tested in test/worker/analytics/usage-console.test.ts.
// NOW is Monday 21 September 2026, 12 noon in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AWAITING_APPROVAL } from "../../../src/config/approved-templates.ts";
import { COHORT_TEMPLATES } from "../../../src/config/message-templates.ts";
import { keyPeople } from "../../../src/domain/analytics/usage-key.ts";
import type { App } from "../../../src/http/context.ts";
import {
  appFor,
  captureLogs,
  fakeDependencies,
  fakeFetch,
  fakeQueue,
  json,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { aConsent, anAddress } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { racedBy } from "../booking/raced-db.ts";
import { OTHER, PERSON, MOBILE, person } from "./ops-clients-fixtures.ts";
import { enforce, listStaff, opsAs, person as staff } from "./staff-fixtures.ts";

const AT = NOW.toISOString();
let ops: App;

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await person(PERSON, "Rohit Malhotra", MOBILE);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 5, ?1)",
    ).bind(AT),
    env.DB.prepare(
      "INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (41, ?1, '2026-09-20T06:00:00.000Z')",
    ).bind(PERSON),
  ]);
});

describe("GET /api/cohorts", () => {
  it("lists each open cohort with its members now, who has been in it, and both counts of it", async () => {
    const res = await request(ops, "/api/cohorts");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      cohorts: [
        {
          id: 41,
          name: "Booked, never paid",
          members: 1,
          not_contacted: 0,
          been: 1,
          booked_or_paid: 0,
          our_count: 1,
          posthog_count: 5,
          synced_at: AT,
        },
      ],
    });
  });

  it("counts only those who joined us in the days asked for, and refuses a day there is not", async () => {
    await env.DB.prepare("UPDATE people SET created_at = '2026-07-01T06:00:00.000Z'").run();
    const listed = async (query: string) => (await request(ops, `/api/cohorts?${query}`)).json();
    expect(await listed("joined_from=2026-09-15&joined_to=2026-09-21")).toMatchObject({ cohorts: [{ members: 0 }] });
    expect(await listed("joined_to=2026-07-01")).toMatchObject({ cohorts: [{ members: 1 }] });
    for (const none of [
      "joined_from=2026-02-31",
      "joined_from=0001-01-01&joined_to=2026-09-21",
      "joined_to=9999-12-31",
    ])
      for (const path of ["/api/cohorts", "/api/lead-groups"])
        expect((await request(ops, `${path}?${none}`)).status).toBe(400);
    // The first and the last day there may be are days like any other.
    expect((await request(ops, "/api/lead-groups?joined_from=2000-01-01&joined_to=2099-12-31")).status).toBe(200);
  });
});

describe("GET /api/cohorts/{id}", () => {
  it("gives the cohort and its members", async () => {
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(PERSON).run();
    const res = await request(ops, "/api/cohorts/41");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      cohort: { id: 41, name: "Booked, never paid" },
      members: [
        {
          id: PERSON,
          name: "Rohit Malhotra",
          mobile: MOBILE,
          status: "not_contacted",
          stage: "lead",
          channel: "direct",
          campaign: null,
          last: null,
          reach: "call",
        },
      ],
    });
  });

  it("finds no cohort that is not marked for the console", async () => {
    expect((await request(ops, "/api/cohorts/42")).status).toBe(404);
  });
});

describe("GET /api/clients/{id}/usage", () => {
  // Local and staging run the stub, which has no project to link to.
  it("gives the client's cohorts, and no PostHog page from the stub", async () => {
    const before = await (await request(ops, `/api/clients/${PERSON}/usage`)).json();
    expect(before).toEqual({
      measured: true,
      cohorts: [{ id: 41, name: "Booked, never paid", joined_at: "2026-09-20T06:00:00.000Z" }],
      actions: [],
      person_url: null,
    });

    await keyPeople(env.DB, "the secret the keys are made with, long enough", [PERSON], NOW);
    const after = await (await request(ops, `/api/clients/${PERSON}/usage`)).json();
    expect(after).toMatchObject({ actions: [], person_url: null });
  });

  it("still gives the client's cohorts, with no actions, when PostHog cannot be read", async () => {
    await person(OTHER, "Asha Rao", "+919810000002");
    await env.DB.prepare("INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (41, ?1, ?2)")
      .bind(OTHER, AT)
      .run();
    const key = (await keyPeople(env.DB, "the secret the keys are made with, long enough", [OTHER], NOW)).get(OTHER);
    const { fetch } = fakeFetch({ "https://eu.posthog.com/": () => json({ code: "error" }, 503) });
    const live = appFor(
      "local",
      fakeDependencies({ fetch }),
      { usage: { ...LOCAL_SETTINGS.usage, token: "phc_test_token", apiKey: "worker-key" } },
      "ops",
      { POSTHOG_PROVIDER: "posthog" },
    );

    expect(await (await request(live, `/api/clients/${OTHER}/usage`)).json()).toEqual({
      measured: true,
      cohorts: [{ id: 41, name: "Booked, never paid", joined_at: AT }],
      actions: null,
      person_url: `https://eu.posthog.com/project/384810/person/${String(key)}`,
    });
  });

  it("finds no client it does not know", async () => {
    expect((await request(ops, "/api/clients/00000000-0000-4000-8000-000000000000/usage")).status).toBe(404);
  });
});

/** Rohit takes news of launches on WhatsApp; Asha, in the cohort too, lets us call. */
async function twoMembers() {
  await aConsent(PERSON, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
  await person(OTHER, "Asha Rao", "+919810000002");
  await env.DB.batch([
    env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(OTHER),
    env.DB.prepare("INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (41, ?1, ?2)").bind(
      OTHER,
      AT,
    ),
  ]);
}

/** Rohit, who takes the message, lives in Gurgaon; Asha, who lets us call, in Delhi. */
async function oneInEachCity() {
  for (const [pincode, area, city] of [
    ["122018", "Sector 65", "Gurgaon"],
    ["110017", "Saket", "Delhi"],
  ] as const) {
    await writeRow("serviceable_pincodes", { pincode, area, city, served: 1 }, {});
  }
  await anAddress(PERSON, { pincode: "122018" });
  await anAddress(OTHER, { pincode: "110017" });
}

/** The console as Growth's lead in one city calls it. */
async function growthIn(city: string): Promise<App> {
  const email = `${city.toLowerCase()}-growth@maneman.in`;
  await enforce();
  await listStaff(email, [`growth:manage:city:${city}`]);
  return opsAs(staff(email));
}

/** A part of a cohort with nobody in it, as a send counts it. */
const NOBODY = { members: 0, sending: 0, to_call: 0, had_it: 0 };

const sendTo = (app: App, cohort: number, body: object, bindings = {}) =>
  request(
    app,
    `/api/cohorts/${String(cohort)}/sends`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify({ whom: "both", ...body }),
    },
    bindings,
  );

describe("POST /api/cohorts/{id}/sends", () => {
  it("says who a template would reach, and sends nothing until it is confirmed", async () => {
    await twoMembers();
    const res = await sendTo(ops, 41, { template: "cohort_consultation_v1", confirm: false });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      not_contacted: { members: 2, sending: 1, to_call: 1, had_it: 0 },
      contacted: NOBODY,
      sent: false,
    });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages").first("n")).toBe(0);
  });

  it("sends it in the paced line to who agreed, and records the send", async () => {
    await twoMembers();
    const queue = fakeQueue();
    const first = await sendTo(
      ops,
      41,
      { template: "cohort_consultation_v1", confirm: true },
      { MESSAGE_QUEUE: queue },
    );

    expect(await first.json()).toEqual({
      not_contacted: { members: 2, sending: 1, to_call: 1, had_it: 0 },
      contacted: NOBODY,
      sent: true,
    });
    const message = await env.DB.prepare("SELECT id, person_id, kind FROM outbound_messages").first();
    expect(message).toMatchObject({ person_id: PERSON, kind: "cohort_message" });
    expect(queue.sent).toEqual([expect.objectContaining({ message_id: message?.id })]);
    const audited = await env.DB.prepare(
      "SELECT subject_kind, subject_id, detail FROM audit_log WHERE action = 'cohort.send'",
    ).first<{ subject_kind: string; subject_id: string; detail: string }>();
    expect(audited).toMatchObject({ subject_kind: "cohort", subject_id: "41" });
    expect(JSON.parse(audited?.detail ?? "{}")).toEqual({
      template: "cohort_consultation_v1",
      whom: "both",
      sent: 1,
      to_call: 1,
    });
  });

  it("refuses a confirm with no one left to send it to, and neither sends nor logs it", async () => {
    await twoMembers();
    const queue = fakeQueue();
    const confirm = () =>
      sendTo(ops, 41, { template: "cohort_consultation_v1", confirm: true }, { MESSAGE_QUEUE: queue });
    await confirm();

    const again = await confirm();
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "nobody_to_send" } });
    expect(queue.sent).toHaveLength(1);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'cohort.send'").first("n")).toBe(1);
  });

  // Another confirm's rows come between this one's plan and its batch, which then writes only who they left.
  it.each([
    ["to some of them", [PERSON], { status: 200, sent: 1 }],
    ["to them all", [PERSON, OTHER], { status: 409, sent: 0 }],
  ])("sends and logs only those left where another send just went %s", async (_which, had, expected) => {
    await twoMembers();
    await aConsent(OTHER, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    const queue = fakeQueue();
    const sentFirst = () =>
      env.DB.batch(
        had.map((id) =>
          env.DB.prepare(
            `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
             VALUES (?1, 41, ?2, 'cohort_app_v1', ?3)`,
          ).bind(`first-${id}`, id, AT),
        ),
      );
    const res = await sendTo(
      ops,
      41,
      { template: "cohort_app_v1", confirm: true },
      { MESSAGE_QUEUE: queue, DB: racedBy(sentFirst, "INSERT INTO cohort_sends") },
    );

    expect(res.status).toBe(expected.status);
    const body = await res.json();
    expect(body).toMatchObject(expected.sent === 0 ? { error: { code: "nobody_to_send" } } : { sent: true });
    expect(queue.sent).toHaveLength(expected.sent);
    const logged = await env.DB.prepare(
      "SELECT json_extract(detail, '$.sent') AS sent FROM audit_log WHERE action = 'cohort.send'",
    ).all();
    expect(logged.results).toEqual(expected.sent === 0 ? [] : [{ sent: expected.sent }]);
  });

  it("reaches only the caller's own places", async () => {
    await twoMembers();
    await oneInEachCity();
    const queue = fakeQueue();
    const send = async (city: string) =>
      sendTo(await growthIn(city), 41, { template: "cohort_app_v1", confirm: true }, { MESSAGE_QUEUE: queue });

    const delhi = await send("Delhi");
    expect(delhi.status).toBe(409);
    expect(await delhi.json()).toMatchObject({ error: { code: "nobody_to_send" } });
    expect(queue.sent).toHaveLength(0);

    expect(await (await send("Gurgaon")).json()).toEqual({
      not_contacted: { members: 1, sending: 1, to_call: 0, had_it: 0 },
      contacted: NOBODY,
      sent: true,
    });
    expect(queue.sent).toHaveLength(1);
  });

  // Staging and production send through MSG91, which sends only what WhatsApp approved: a send would mark its members
  // as having had it, and skip every message.
  it("refuses a template WhatsApp has not approved yet, where MSG91 would send it", async () => {
    await twoMembers();
    const held = vi.spyOn(AWAITING_APPROVAL, "has").mockReturnValue(true);
    const msg91 = { authKey: "msg91-key", integratedNumber: "919800000000", webhookToken: "hook-token" };
    const live = appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91 } }, "ops");
    const res = await sendTo(live, 41, { template: "cohort_app_v1", confirm: false });

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "template_awaiting" } });

    held.mockRestore();
    for (const template of COHORT_TEMPLATES) {
      expect((await sendTo(live, 41, { template, confirm: false })).status, template).toBe(200);
    }
  });

  it("finds no cohort that is not marked for the console, and takes no template but a cohort's", async () => {
    expect((await sendTo(ops, 42, { template: "cohort_app_v1", confirm: false })).status).toBe(404);
    expect((await sendTo(ops, 41, { template: "launch_alert_v1", confirm: false })).status).toBe(400);
  });
});

describe("GET /api/cohorts/{id}/calls", () => {
  it("lists the members to call, with their numbers", async () => {
    await twoMembers();
    const res = await request(ops, "/api/cohorts/41/calls");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      calls: [{ id: OTHER, name: "Asha Rao", status: "not_contacted", city: null, mobile: "+919810000002" }],
    });
    expect((await request(ops, "/api/cohorts/42/calls")).status).toBe(404);
  });

  it("lists only those in the caller's own places", async () => {
    await twoMembers();
    await oneInEachCity();

    const gurgaon = await request(await growthIn("Gurgaon"), "/api/cohorts/41/calls");
    expect(await gurgaon.json()).toEqual({ calls: [] });
    const delhi = await request(await growthIn("Delhi"), "/api/cohorts/41/calls");
    expect(await delhi.json()).toEqual({
      calls: [{ id: OTHER, name: "Asha Rao", status: "not_contacted", city: "Delhi", mobile: "+919810000002" }],
    });
  });
});
