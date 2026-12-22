// The passes of each client's facts (src/domain/analytics/usage-facts.ts): PostHog is told each night of a keyed client
// whose facts changed since it was last told, and within minutes of one newly keyed, and of no one else; never of a
// test record, an erased client, one who stopped sharing or turned measurement off, or one it was told to forget
// (docs/posthog/DESIGN.md). NOW is Monday 21 September 2026, 12 noon in India. Nothing here is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { sendChangedFacts, sendNewFacts } from "../../../src/domain/analytics/usage-facts.ts";
import { keyPeople } from "../../../src/domain/analytics/usage-key.ts";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { UsageEventToSend, UsagePlatform, UsageSendOutcome } from "../../../src/providers/posthog/index.ts";
import { createStubUsage } from "../../../src/providers/posthog/stub.ts";
import { aPerson, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { eraseByMobile } from "../erasing.ts";
import { insertJob } from "../tryon-fixtures.ts";

const SECRET = "the secret the keys are made with, long enough";
const DAY = 24 * 60 * 60_000;
const log = createLogger();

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

const runOf = async (now: Date, calls: number) => ({
  now,
  budget: createCallBudget(calls),
  log,
  inputs: await readOpsInputs(env.DB, now),
});

const pass = async (platform: UsagePlatform, now = NOW, calls = 100) =>
  sendChangedFacts(env.DB, platform, await runOf(now, calls));

const newPass = async (platform: UsagePlatform, now = NOW) => sendNewFacts(env.DB, platform, await runOf(now, 100));

const factsKept = async (id: string) =>
  (
    await env.DB.prepare("SELECT facts_sent FROM usage_keys WHERE person_id = ?1")
      .bind(id)
      .first<{ facts_sent: string | null }>()
  )?.facts_sent;

/** A client PostHog measures under their key, as one who signed in to the app is. */
async function keyed(mobile: string): Promise<{ id: string; key: string }> {
  const { id = "" } = await aPerson({ mobile_e164: mobile });
  const key = (await keyPeople(env.DB, SECRET, [id], NOW)).get(id) ?? "";
  return { id, key };
}

/** Vikram, keyed, whose first fit was done yesterday: active now, lapsed a year on. */
async function fitted(): Promise<{ id: string; key: string }> {
  const vikram = await keyed("+919810012346");
  const start = new Date(NOW.getTime() - DAY).toISOString();
  await aVisit({ person_id: vikram.id, type: "first_fit", status: "completed", window_start: start });
  return vikram;
}

beforeEach(async () => {
  await markDatabase();
});

describe("the nightly facts pass", () => {
  it("tells PostHog of a client whose stage changed since, and of no one else", async () => {
    await keyed("+919810012345");
    const vikram = await fitted();
    const { sent, platform } = scripted();
    expect(await pass(platform)).toBe(2);
    expect(await pass(platform)).toBe(0);

    const yearOn = new Date(NOW.getTime() + 365 * DAY);
    expect(await pass(platform, yearOn)).toBe(1);
    expect(sent[1]).toHaveLength(1);
    expect(sent[1]?.[0]).toMatchObject({ event: "$set", distinctId: vikram.key, facts: { stage: "fitted" } });
    expect(await pass(platform, yearOn)).toBe(0);
  });

  it("names each client as PostHog's search reads them, their number with no space, and again once the name changes", async () => {
    const { id } = await keyed("+919810012345");
    await env.DB.prepare("UPDATE people SET name = 'Ravi Testname' WHERE id = ?1").bind(id).run();
    const { sent, platform } = scripted();
    await pass(platform);
    expect(sent[0]?.[0]?.facts?.name).toBe("Ravi Testname +919810012345");

    await env.DB.prepare("UPDATE people SET name = 'Ravi T' WHERE id = ?1").bind(id).run();
    expect(await pass(platform)).toBe(1);
    expect(sent[1]?.[0]?.facts?.name).toBe("Ravi T +919810012345");
  });

  it("names a lead whose number went to another client by their name alone, never our ID for them", async () => {
    const { id } = await keyed("+919810012345");
    await env.DB.prepare("UPDATE people SET name = 'Ravi Testname' WHERE id = ?1").bind(id).run();
    const { sent, platform } = scripted();
    await pass(platform);
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(id).run();

    expect(await pass(platform)).toBe(1);
    expect(sent[1]?.[0]?.facts?.name).toBe("Ravi Testname");
    expect(JSON.stringify(sent)).not.toContain(id);
  });

  it("names someone who has given us no name by their number alone", async () => {
    const { id } = await keyed("+919810012345");
    await env.DB.prepare("UPDATE people SET name = '' WHERE id = ?1").bind(id).run();
    const { sent, platform } = scripted();
    await pass(platform);
    expect(sent[0]?.[0]?.facts?.name).toBe("+919810012345");
  });

  it("tells it of a client newly keyed between nights, and leaves the rest to the night", async () => {
    const { id } = await keyed("+919810012345");
    const { sent, platform } = scripted();
    expect(await newPass(platform)).toBe(1);
    expect(sent[0]).toHaveLength(1);
    expect(sent[0]?.[0]?.facts?.name).toContain("+919810012345");

    await env.DB.prepare("UPDATE people SET name = 'Ravi T' WHERE id = ?1").bind(id).run();
    expect(await newPass(platform)).toBe(0);
    expect(await pass(platform)).toBe(1);
  });

  it("tries a client newly keyed again where PostHog did not take them, and leaves one keyed a day ago to the night", async () => {
    await keyed("+919810012345");
    const { sent, platform } = scripted({ kind: "failed", error: "503" });
    expect(await newPass(platform)).toBe(0);
    expect(await newPass(platform, new Date(NOW.getTime() + DAY + 1))).toBe(0);
    expect(sent).toHaveLength(1);

    expect(await newPass(platform, new Date(NOW.getTime() + DAY - 1))).toBe(1);
  });

  it("tells it nothing of a lead who declined cookies, until they leave their details again with an accept, or book", async () => {
    const { id } = await keyed("+919810012345");
    const answered = (at: Date, consent: string) =>
      env.DB.prepare(
        `INSERT INTO touches (id, at, via, person_id, channel, campaign_signal, ad_consent)
         VALUES (?1, ?2, 'site', ?3, 'meta_ads', 1, ?4)`,
      )
        .bind(crypto.randomUUID(), at.toISOString(), id, consent)
        .run();
    await answered(new Date(NOW.getTime() - 2 * DAY), "granted");
    await answered(new Date(NOW.getTime() - DAY), "denied");
    const { sent, platform } = scripted();
    expect([await newPass(platform), await pass(platform)]).toEqual([0, 0]);
    expect(sent).toEqual([]);

    await answered(NOW, "granted");
    expect(await newPass(platform)).toBe(1);

    await env.DB.prepare("UPDATE usage_keys SET facts_sent = NULL").run();
    await answered(new Date(NOW.getTime() + 1), "denied");
    expect(await newPass(platform)).toBe(0);
    await aVisit({ person_id: id, type: "consultation" });
    expect(await newPass(platform)).toBe(1);
  });

  it("tells it nothing of a lead who declined cookies as they claimed a try-on, though the claim's touch was lost", async () => {
    const { id } = await keyed("+919810012345");
    const before = new Date(NOW.getTime() - DAY).toISOString();
    await env.DB.prepare(
      `INSERT INTO touches (id, at, via, person_id, channel, campaign_signal, ad_consent)
       VALUES (?1, ?2, 'site', ?3, 'meta_ads', 1, 'granted')`,
    )
      .bind(crypto.randomUUID(), before, id)
      .run();
    await insertJob({ id: "job-1", person_id: id, number_proved_at: NOW.toISOString(), ad_consent: "denied" });
    const { sent, platform } = scripted();

    expect([await newPass(platform), await pass(platform)]).toEqual([0, 0]);
    expect(sent).toEqual([]);
  });

  it("keeps nothing of what it was told once the client is erased, even where that lands mid-pass", async () => {
    const { id } = await keyed("+919810012345");
    await pass(scripted().platform);
    expect(await factsKept(id)).toContain("+919810012345");
    await eraseByMobile("+919810012345");
    expect(await factsKept(id)).toBeNull();

    const vikram = await keyed("+919810012346");
    const midway: UsagePlatform = {
      ...scripted().platform,
      async send() {
        await eraseByMobile("+919810012346");
        return { kind: "sent" };
      },
    };
    await pass(midway);
    expect(await factsKept(vikram.id)).toBeNull();
  });

  /** Each client PostHog is never told of, however their facts change. */
  const NEVER: readonly (readonly [string, (personId: string) => Promise<unknown>])[] = [
    ["a test record", (id) => env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(id).run()],
    [
      "an erased client",
      (id) => env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(id, NOW.toISOString()).run(),
    ],
    [
      "a client who stopped sharing",
      (id) =>
        env.DB.prepare(
          `INSERT INTO person_attribution (person_id, attributed_channel, last_touch_channel, sharing_stopped_at, updated_at)
           VALUES (?1, 'meta_ads', 'meta_ads', ?2, ?2)`,
        )
          .bind(id, NOW.toISOString())
          .run(),
    ],
    [
      "a client who turned measurement off",
      (id) => recordUsageChoice(env.DB, { personId: id, measured: false, source: "app_profile", at: NOW }).run(),
    ],
    [
      "a client PostHog was told to forget",
      (id) =>
        env.DB.prepare("UPDATE usage_keys SET forgotten_at = ?2 WHERE person_id = ?1")
          .bind(id, NOW.toISOString())
          .run(),
    ],
  ];

  it.each(NEVER)("never tells it of %s", async (_who, made) => {
    const { id } = await keyed("+919810012345");
    await made(id);
    const { sent, platform } = scripted();

    expect(await pass(platform)).toBe(0);
    expect(await newPass(platform)).toBe(0);
    expect(sent).toEqual([]);
  });

  it("keeps what a failed batch held for the next night", async () => {
    await keyed("+919810012345");
    const { platform } = scripted({ kind: "failed", error: "503" });

    expect(await pass(platform)).toBe(0);
    expect(await pass(platform)).toBe(1);
  });

  it("stops where the run's calls are spent, and leaves the rest for the next night", async () => {
    await keyed("+919810012345");
    const { sent, platform } = scripted();

    expect(await pass(platform, NOW, 0)).toBe(0);
    expect(sent).toEqual([]);
    expect(await pass(platform)).toBe(1);
  });
});
