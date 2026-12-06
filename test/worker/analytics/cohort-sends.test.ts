// Growth's WhatsApp messages to a PostHog cohort's members (src/domain/analytics/cohort-sends.ts, ADR 0367): what each
// message says once its turn in the paced line comes. NOW is Monday 21 September 2026, 12 noon in India. Nothing here
// is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { PUBLIC_ORIGIN } from "../../../src/config/environments.ts";
import { composeCohortMessage } from "../../../src/domain/analytics/cohort-sends.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { aConsent, aPerson } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const LAUNCHES = { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" } as const;
const LATER = "2026-09-21T07:00:00.000Z";

let mobile = 0;
async function client(name: string): Promise<string> {
  mobile += 1;
  const { id = "" } = await aPerson({ name, mobile_e164: `+9198300${String(10000 + mobile)}` });
  return id;
}

async function sent(personId: string, template: string): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 9, ?1)",
    ).bind(NOW.toISOString()),
    env.DB.prepare(
      "INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at) VALUES (?1, 41, ?2, ?3, ?4)",
    ).bind(id, personId, template, NOW.toISOString()),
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
