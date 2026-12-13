// Sending the milestones waiting in usage_events to PostHog (src/domain/analytics/usage-sends.ts): due rows in one
// batch a run, each under the client's key with their facts, never their address; tried again after a
// failure, a longer wait each time, and given up once the waits run out; skipped where the client may no longer be
// measured, or the milestone was recorded long after it happened; and every row held an hour, ops told once, while
// PostHog refuses the token (docs/posthog/DESIGN.md). NOW is Monday 21 September 2026, 12 noon in India. Nothing here
// is a real person, number or address.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clientKeys } from "../../../src/domain/analytics/client-key.ts";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { sendUsageEvents } from "../../../src/domain/analytics/usage-sends.ts";
import { cohortMessageUsageEvent } from "../../../src/domain/attribution/usage-events.ts";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { UsageEventToSend, UsagePlatform, UsageSendOutcome } from "../../../src/providers/posthog/index.ts";
import { createStubUsage } from "../../../src/providers/posthog/stub.ts";
import { anAddress, aPerson, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const SECRET = "the secret the keys are made with, long enough";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const log = createLogger();
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

/** The alerts a run raised and let go, by key. */
let alerts: { raised: string[]; resolved: string[] };

/** A platform that answers each batch with what it is given, in turn, and keeps what it was sent. */
function scripted(...answers: UsageSendOutcome[]) {
  const sent: (readonly UsageEventToSend[])[] = [];
  const platform: UsagePlatform = {
    ...createStubUsage(log),
    send(events) {
      sent.push(events);
      return Promise.resolve(answers.shift() ?? { kind: "sent" });
    },
    forget: () => Promise.resolve({ kind: "sent" }),
  };
  return { sent, platform };
}

const run = async (platform: UsagePlatform, now = NOW) =>
  sendUsageEvents(env.DB, platform, {
    now,
    budget: createCallBudget(100),
    log,
    secret: SECRET,
    inputs: await readOpsInputs(env.DB, now),
    alerts: {
      alertOnce: (raised) => {
        alerts.raised.push(raised.key);
        return Promise.resolve();
      },
      resolveAlert: (key) => {
        alerts.resolved.push(key);
        return Promise.resolve();
      },
    },
  });

interface Row {
  id: string;
  state: string;
  tries: number;
  next_at: string | null;
  error: string | null;
  sent_at: string | null;
}

const rows = async () =>
  (
    await env.DB.prepare(
      "SELECT id, state, tries, next_at, error, sent_at FROM usage_events ORDER BY occurred_at",
    ).all<Row>()
  ).results;

/** Ravi, who came from a Meta ad, lives in Gurgaon and booked a consultation yesterday: one milestone waiting. */
async function booked(mobile = "+919810012345"): Promise<string> {
  const { id = "" } = await aPerson({ name: "Ravi Testname", mobile_e164: mobile });
  await env.DB.prepare(
    `INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122018', 'Sector 65', 'Gurgaon', 1)
     ON CONFLICT (pincode) DO NOTHING`,
  ).run();
  await anAddress(id, { line1: "Flat 12, Palm Grove", city: "Gurgaon", pincode: "122018" });
  await env.DB.prepare(
    `INSERT INTO person_attribution (person_id, attributed_channel, last_touch_channel, updated_at)
     VALUES (?1, 'meta_ads', 'meta_ads', ?2)`,
  )
    .bind(id, NOW.toISOString())
    .run();
  await aVisit({ person_id: id, type: "consultation", first_seen_at: later(-DAY / MINUTE).toISOString() });
  return id;
}

beforeEach(async () => {
  alerts = { raised: [], resolved: [] };
  await markDatabase();
});

describe("sending the milestones", () => {
  it("sends what is due in one batch, keyed, with the client's facts", async () => {
    const ravi = await booked();
    const vikram = await booked("+919810012346");
    const { sent, platform } = scripted();
    await run(platform);

    const keys = await clientKeys(SECRET, [ravi, vikram]);
    const [row] = await rows();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toHaveLength(2);
    expect(sent[0]?.find(({ distinctId }) => distinctId === keys.get(ravi))).toMatchObject({
      event: "consultation_booked",
      facts: {
        name: "Ravi Testname +919810012345",
        city: "Gurgaon",
        stage: "lead",
        standing: null,
        channel: "meta_ads",
        lead_month: "2026-09",
      },
    });
    expect(sent[0]?.map(({ uuid }) => uuid)).toContain(row?.id);
    expect(JSON.stringify(sent)).not.toMatch(/Palm Grove|122018/);
    expect(await rows()).toMatchObject([
      { state: "sent", sent_at: NOW.toISOString() },
      { state: "sent", sent_at: NOW.toISOString() },
    ]);
  });

  /** A lead who has booked nothing, sent a cohort's message: one milestone waiting. */
  async function messaged(): Promise<string> {
    const { id = "" } = await aPerson({ mobile_e164: "+919810012348" });
    const at = NOW.toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 5, ?1)",
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
         VALUES ('send-1', 41, ?1, 'cohort_app_v1', ?2)`,
      ).bind(id, at),
      cohortMessageUsageEvent(env.DB, "send-1", at),
    ]);
    return id;
  }

  it("says which message a cohort's was", async () => {
    await messaged();
    const { sent, platform } = scripted();
    await run(platform);

    expect(sent).toMatchObject([[{ event: "cohort_message_sent", properties: { template: "cohort_app_v1" } }]]);
  });

  const declined = (personId: string) =>
    env.DB.prepare(
      `INSERT INTO touches (id, at, via, person_id, channel, campaign_signal, ad_consent)
       VALUES ('touch-1', ?1, 'site', ?2, 'meta_ads', 1, 'denied')`,
    )
      .bind(NOW.toISOString(), personId)
      .run();

  it("skips a lead who declined cookies and has booked nothing", async () => {
    await declined(await messaged());
    const { sent, platform } = scripted();
    await run(platform);

    expect(sent).toEqual([]);
    expect(await rows()).toMatchObject([{ state: "skipped", error: "cookies_declined", tries: 0 }]);
  });

  it("sends a booking by one who declined cookies", async () => {
    await declined(await booked());
    const { sent, platform } = scripted();
    await run(platform);

    expect(sent).toMatchObject([[{ event: "consultation_booked" }]]);
  });

  it("waits 1, then 5 minutes after a failure, longer each time, and gives up once its waits run out", async () => {
    await booked();
    const { platform } = scripted(...Array.from({ length: 6 }, () => ({ kind: "failed" as const, error: "503" })));
    const waits: number[] = [];
    let at = NOW;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await run(platform, at);
      const [row] = await rows();
      const next = new Date(row?.next_at ?? "");
      waits.push((next.getTime() - at.getTime()) / MINUTE);
      at = next;
    }
    await run(platform, at);

    expect(waits).toEqual([1, 5, 30, 120, 720]);
    expect(await rows()).toMatchObject([{ state: "failed", tries: 6, error: "503" }]);
  });

  /** Each way a client may stop being measured after a milestone of theirs was recorded, and the reason kept. */
  const SINCE: readonly (readonly [string, string, (personId: string) => Promise<unknown>])[] = [
    [
      "became a test record",
      "test_record",
      (id) => env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(id).run(),
    ],
    [
      "was erased",
      "erased",
      (id) => env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(id, NOW.toISOString()).run(),
    ],
    [
      "stopped sharing",
      "sharing_stopped",
      (id) =>
        env.DB.prepare("UPDATE person_attribution SET sharing_stopped_at = ?2 WHERE person_id = ?1")
          .bind(id, NOW.toISOString())
          .run(),
    ],
    [
      "turned measurement off",
      "not_measured",
      (id) => recordUsageChoice(env.DB, { personId: id, measured: false, source: "app_profile", at: NOW }).run(),
    ],
  ];

  it.each(SINCE)("skips one who %s since", async (_since, why, made) => {
    const personId = await booked();
    await made(personId);
    const { sent, platform } = scripted();
    await run(platform);

    expect(sent).toEqual([]);
    expect(await rows()).toMatchObject([{ state: "skipped", error: why, tries: 0 }]);
  });

  it("skips a milestone recorded more than 7 days after it happened", async () => {
    const { id = "" } = await aPerson({ mobile_e164: "+919810012347" });
    // Booked ten days ago, and first recorded now, by a write since.
    await aVisit({ person_id: id, type: "consultation", first_seen_at: later((-10 * DAY) / MINUTE).toISOString() });
    const { sent, platform } = scripted();
    await run(platform);

    expect(sent).toEqual([]);
    expect(await rows()).toMatchObject([{ state: "skipped", error: "recorded_late" }]);
  });

  it("holds every row an hour and tells ops once when PostHog refuses the token", async () => {
    await booked();
    await booked("+919810012346");
    const { sent, platform } = scripted({ kind: "held", error: "401 invalid_api_key" });
    await run(platform);
    await run(platform, later(30));

    expect(sent).toHaveLength(1);
    expect(await rows()).toMatchObject([
      { state: "pending", tries: 0, next_at: later(60).toISOString() },
      { state: "pending", tries: 0, next_at: later(60).toISOString() },
    ]);
    expect(alerts.raised).toEqual(["usage_held"]);

    await run(platform, later(60));
    expect(await rows()).toMatchObject([{ state: "sent" }, { state: "sent" }]);
    expect(alerts.resolved).toEqual(["usage_held"]);
  });
});
