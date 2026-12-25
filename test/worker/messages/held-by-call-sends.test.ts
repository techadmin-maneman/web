// Every promotional message, whoever wrote it and whenever, asked again as it is sent (src/queues/messaging.ts): it waits
// while a call nobody has read may hold a wish that we stop. The kinds are those whose stop link says so
// (src/config/message-templates.ts). Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MessageKind } from "../../../src/config/message-kinds.ts";
import { STOP_LINKS } from "../../../src/config/message-templates.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase } from "../basics.ts";
import { aCallTo, MAY_HOLD_A_WISH, run } from "../calls/someone-to-call.ts";
import { aConsent, aLead, aTechnician, aVisit } from "../fixtures/index.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { log, message } from "./messaging-fixtures.ts";

/** Noon in India, and half past eight that evening, half an hour before the hours for promotions close. */
const NOON = new Date("2026-09-21T06:30:00.000Z");
const HALF_PAST_EIGHT = new Date("2026-09-21T15:00:00.000Z");
const NEXT_OPENING = "2026-09-22T03:30:00.000Z";
const later = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000);

const PROMOTES = (Object.keys(STOP_LINKS) as MessageKind[]).filter((kind) => STOP_LINKS[kind] === "whatsapp_launches");
/** What each is about, where that is not the person. */
const ABOUT: Partial<Record<MessageKind, string>> = {
  launch_alert: "400050",
  cohort_message: "send-1",
  fit_nudge: "demo",
  fit_last_nudge: "demo",
  review_request: "demo",
  referral_nudge: "demo",
};

const queued = (kind: MessageKind, at: Date) =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('m1', ?1, 'p', ?2, 'made_up', ?3, 'queued', ?1)`,
    ...[at.toISOString(), kind, ABOUT[kind] ?? "p"],
  );
const send = (now: Date) =>
  sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps: fakeDependencies({ now: () => now }), log, messageId: "m1" });
const due = () => env.DB.prepare("SELECT due_at FROM outbound_messages WHERE id = 'm1'").first("due_at");

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await insertPerson("p", "+919810000001", "Arjun Mehta");
  const at = later(NOON, -24 * 60).toISOString();
  await aConsent("p", { purpose: "whatsapp_launches", created_at: at });
  await aConsent("p", { purpose: "whatsapp_visits", created_at: at });
  await aLead("p", {});
  await aTechnician({ id: "t1" });
  await aVisit({ id: "demo", person_id: "p", type: "consultation", status: "completed", technician_id: "t1" });
  await run("INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES ('p', 'p', 'mono', ?1)", at);
  await run(
    `INSERT INTO serviceable_pincodes (pincode, city, area, served) VALUES ('400050', 'Mumbai', 'Bandra', 1)
     ON CONFLICT DO UPDATE SET served = 1`,
  );
  await run("INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Made up', 9, ?1)", at);
  await run(
    `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
     VALUES ('send-1', 41, 'p', 'cohort_app_v1', ?1)`,
    at,
  );
});

describe.each(PROMOTES)("%s", (kind) => {
  it.each(MAY_HOLD_A_WISH)("waits where %s, and goes once Care have reached them", async (_what, call) => {
    await queued(kind, later(NOON, -1));
    await aCallTo("p", call, later(NOON, -30));
    await send(NOON);
    expect(await message()).toMatchObject({ state: "queued", attempts: 0 });
    expect(await due()).toBe(later(NOON, 60).toISOString());
    await run(
      `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
       VALUES ('l', 'p', 'call', 'spoke', 'ops@maneman.in', ?1)`,
      later(NOON, 5).toISOString(),
    );
    await send(later(NOON, 60));
    expect(await message()).toMatchObject({ state: "sent" });
  });
});

it("is looked at again as the hours open where an hour on is past them", async () => {
  await queued("cohort_message", HALF_PAST_EIGHT);
  await aCallTo("p", { state: "placing" }, later(HALF_PAST_EIGHT, -30));
  await send(HALF_PAST_EIGHT);
  expect(await due()).toBe(NEXT_OPENING);
});

it("is not kept waiting where they no longer agree: it is not sent", async () => {
  await queued("cohort_message", NOON);
  await aCallTo("p", { state: "placing" }, later(NOON, -30));
  await aConsent("p", { purpose: "whatsapp_launches", granted: 0, created_at: NOON.toISOString() });
  await send(NOON);
  expect(await message()).toMatchObject({ state: "skipped" });
});

it.each(["own_patch_care", "next_service_reminder"] as const)("holds back no %s", async (kind) => {
  await queued(kind, NOON);
  await aCallTo("p", { state: "placing" }, later(NOON, -30));
  await send(NOON);
  expect(await message()).not.toMatchObject({ state: "queued" });
});
