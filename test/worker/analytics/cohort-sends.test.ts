// Growth's WhatsApp messages to a PostHog cohort's members (src/domain/analytics/cohort-sends.ts, ADR 0367): what each
// message says once its turn in the paced line comes. NOW is Monday 21 September 2026, 12 noon in India. Nothing here
// is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { PUBLIC_ORIGIN } from "../../../src/config/environments.ts";
import {
  cohortSendPlan,
  cohortSendStatements,
  composeCohortMessage,
} from "../../../src/domain/analytics/cohort-sends.ts";
import { cohortMessageUsageEvents } from "../../../src/domain/attribution/usage-events.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { stopByReply } from "../../../src/domain/messages/stop-messages.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { aConsent, aPerson } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const LAUNCHES = { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" } as const;
const LATER = "2026-09-21T07:00:00.000Z";

let mobile = 0;
async function client(name: string, row: { readonly contactable?: number; readonly test_record?: number } = {}) {
  mobile += 1;
  const { id = "" } = await aPerson({ name, mobile_e164: `+9198300${String(10000 + mobile)}`, ...row });
  return id;
}

const mobileOf = async (personId: string): Promise<string> =>
  (await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(personId).first<string>("mobile_e164")) ??
  "";

const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const member = (personId: string, joined: string, left: string | null = null) =>
  env.DB.prepare("INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at, left_at) VALUES (41, ?1, ?2, ?3)")
    .bind(personId, joined, left)
    .run();

async function sent(personId: string, template: string, at = NOW.toISOString()): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 9, ?1)",
    ).bind(NOW.toISOString()),
    env.DB.prepare(
      "INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at) VALUES (?1, 41, ?2, ?3, ?4)",
    ).bind(id, personId, template, at),
  ]);
  return id;
}

beforeEach(async () => {
  await markDatabase();
});

describe("a cohort's message, when its turn comes", () => {
  it("asks them to book a consultation, by their first name, with the booking page", async () => {
    const asha = await client("Asha Rao");
    await aConsent(asha, LAUNCHES);
    const send = await sent(asha, "cohort_consultation_v1");

    expect(await composeCohortMessage(env.DB, send, asha, "staging")).toEqual({
      template: "cohort_consultation_v1",
      params: ["Asha", `${PUBLIC_ORIGIN.staging}/book`],
    });
  });

  it("sends them back to the app by their first name alone", async () => {
    const ravi = await client("Ravi Kumar");
    await aConsent(ravi, LAUNCHES);
    const send = await sent(ravi, "cohort_app_v1");

    expect(await composeCohortMessage(env.DB, send, ravi, "production")).toEqual({
      template: "cohort_app_v1",
      params: ["Ravi"],
    });
  });

  it("goes to no one who withdrew their consent while it waited", async () => {
    const neha = await client("Neha Jain");
    await aConsent(neha, LAUNCHES);
    await aConsent(neha, { ...LAUNCHES, granted: 0, created_at: LATER, source: "whatsapp_stop" });
    const send = await sent(neha, "cohort_consultation_v1");

    expect(await composeCohortMessage(env.DB, send, neha, "staging")).toEqual({
      skip: "no consent to WhatsApp about launches",
    });
  });

  it("goes to no one whose send is gone, as erasure deletes it, nor under a template no longer Growth's", async () => {
    const vikram = await client("Vikram Sethi");
    await aConsent(vikram, LAUNCHES);
    const retired = await sent(vikram, "launch_alert_v1");

    expect(await composeCohortMessage(env.DB, crypto.randomUUID(), vikram, "staging")).toEqual({
      skip: "no such send",
    });
    expect(await composeCohortMessage(env.DB, retired, vikram, "staging")).toEqual({
      skip: "not a cohort template",
    });
  });
});

describe("a client's cohort messages", () => {
  it("are theirs to see, by group and message, and go when they are erased", async () => {
    const asha = await client("Asha Rao");
    await sent(asha, "cohort_app_v1");

    expect((await readPersonData(env.DB, env.BACKUPS, asha)).cohort_sends).toEqual([
      { name: "Booked, never paid", template: "cohort_app_v1", created_at: NOW.toISOString() },
    ]);
    await erasePerson({ env, personId: asha, now: NOW, log: createLogger() });
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM cohort_sends WHERE person_id = ?1")
      .bind(asha)
      .first("n");
    expect(left).toBe(0);
  });
});

describe("a send to a cohort, before it is confirmed", () => {
  it("goes on WhatsApp to who agreed, puts on the call list who let us call, and holds back who had it lately", async () => {
    const people = {
      asha: await client("Asha Rao"),
      ravi: await client("Ravi Kumar"),
      kiran: await client("Kiran Shah"),
      neha: await client("Neha Jain", { contactable: 1 }),
      vikram: await client("Vikram Sethi", { contactable: 1 }),
      quiet: await client("Quiet Client"),
      gone: await client("Left Already"),
      test: await client("Test Client", { test_record: 1 }),
    };
    for (const who of [people.asha, people.ravi, people.kiran]) await aConsent(who, LAUNCHES);
    await sent(people.ravi, "cohort_consultation_v1", daysAgo(10));
    await sent(people.kiran, "cohort_consultation_v1", daysAgo(40));
    await sent(people.asha, "cohort_app_v1", daysAgo(2));
    await stopByReply(env.DB, { mobileE164: await mobileOf(people.vikram), requestId: "r-stop", now: NOW });
    await member(people.asha, daysAgo(3));
    await member(people.ravi, daysAgo(4));
    await member(people.kiran, daysAgo(5));
    await member(people.neha, daysAgo(6));
    await member(people.vikram, daysAgo(7));
    await member(people.quiet, daysAgo(8));
    await member(people.gone, daysAgo(9), daysAgo(1));
    await member(people.test, daysAgo(9));
    const plan = (gapDays: number) =>
      cohortSendPlan(env.DB, { cohortId: 41, template: "cohort_consultation_v1", reach: null, gapDays, now: NOW });

    expect(await plan(30)).toEqual({
      members: 6,
      sending: [people.asha, people.kiran],
      toCall: [{ id: people.neha, name: "Neha Jain", city: null, mobile_e164: await mobileOf(people.neha) }],
      hadIt: 1,
    });
    expect((await plan(5))?.sending).toEqual([people.asha, people.ravi, people.kiran]);
  });

  it("is nothing for a cohort closed or unknown", async () => {
    await env.DB.prepare(
      "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at, removed_at) VALUES (42, 'Closed', 1, ?1, ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    for (const cohortId of [42, 43]) {
      expect(
        await cohortSendPlan(env.DB, { cohortId, template: "cohort_app_v1", reach: null, gapDays: 30, now: NOW }),
      ).toBeNull();
    }
  });
});

describe("a send to a cohort, confirmed", () => {
  it("queues each member's message in the paced line and tells PostHog, and sends nothing again within the gap", async () => {
    const [asha, kiran] = [await client("Asha Rao"), await client("Kiran Shah")];
    await env.DB.prepare(
      "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 2, ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    const send = async () => {
      const { sends, statements } = await cohortSendStatements(env.DB, {
        cohortId: 41,
        template: "cohort_consultation_v1",
        sending: [asha, kiran],
        gapDays: 30,
        now: NOW,
      });
      const ids = sends.map((each) => each.id);
      await env.DB.batch([...statements, cohortMessageUsageEvents(env.DB, ids, NOW.toISOString())]);
      return sends;
    };

    const first = await send();
    expect(first.map((each) => each.personId)).toEqual([asha, kiran]);
    expect(first[1]?.delaySeconds).toBeGreaterThan(first[0]?.delaySeconds ?? 0);
    const queued = await env.DB.prepare(
      `SELECT m.id, m.person_id, m.kind, m.subject_kind, m.state, m.due_at, s.template, e.event, e.state AS told
       FROM outbound_messages m JOIN cohort_sends s ON s.id = m.subject_id
         JOIN usage_events e ON e.subject_id = s.id ORDER BY m.due_at`,
    ).all();
    expect(queued.results).toEqual(
      first.map((each) => ({
        id: each.messageId,
        person_id: each.personId,
        kind: "cohort_message",
        subject_kind: "cohort_send",
        state: "queued",
        due_at: each.dueAt,
        template: "cohort_consultation_v1",
        event: "cohort_message_sent",
        told: "pending",
      })),
    );

    await send();
    const counts = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM cohort_sends) AS sends, (SELECT COUNT(*) FROM outbound_messages) AS messages,
         (SELECT COUNT(*) FROM usage_events) AS events`,
    ).first();
    expect(counts).toEqual({ sends: 2, messages: 2, events: 2 });
  });
});
