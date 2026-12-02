// A client a click-to-WhatsApp ad brought, end to end (ADR 0288, ADR 0345): the chat's first message, as MSG91 posts
// it with Meta's referral, kept as a touch with the ad's click ID; Care saving the chat as a lead, which makes that
// touch the person's first; a consultation booked for them; and the cron telling Meta of the booking as the chat's,
// to the dataset linked to our WhatsApp account, under the ad's click ID. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MetaSettings } from "../../../src/config/conversions.ts";
import type { Settings } from "../../../src/config/settings.ts";
import { conversionUpkeep } from "../../../src/domain/attribution/conversion-upkeep.ts";
import { sendConversions } from "../../../src/domain/attribution/conversion-sends.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createMetaConversions } from "../../../src/providers/conversions/meta.ts";
import { aVisit } from "../fixtures/index.ts";
import {
  appFor,
  fakeDependencies,
  fakeFetch,
  fakeQueue,
  json,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

const CARE = "care@maneman.test";
const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};
const MINUTE = 60_000;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

/** The ad's click ID, as Meta's referral carries it. */
const CTWA_CLID = "ARAkLkA8rmlFeiCktEJQ-QTwRiyYHAFDLMNDBH0CD3qpjd0HR4irJ6LEkR7JwFF4XvnO2E4Nx0-eM-GABDLOPaOdRMv-_zctGw";

/**
 * The chat's first message as MSG91's inbound webhook posts it: WhatsApp's own message, as a JSON string, carrying
 * Meta's referral for the ad the chat began from.
 */
const FROM_AD = {
  companyId: "12345",
  customerNumber: "919811112222",
  eventName: "",
  uuid: "wamid.HBgMOTE5ODExMTEyMjIyFQIAEhggQUQxMjM0NTY3ODkw",
  integratedNumber: "919800000000",
  direction: "0",
  contentType: "text",
  ts: "2026-09-21T12:00:00+05:30",
  messages: JSON.stringify([
    {
      from: "919811112222",
      id: "wamid.HBgMOTE5ODExMTEyMjIyFQIAEhggQUQxMjM0NTY3ODkw",
      timestamp: "1790000000",
      type: "text",
      text: { body: "Hi, I'd like to know more about hair systems." },
      referral: {
        source_url: "https://fb.me/2aBcDeFgH",
        source_id: "120262136366100371",
        source_type: "ad",
        headline: "Confidence restored.",
        body: "A free consultation at home.",
        media_type: "image",
        image_url: "https://scontent.example/ad.jpg",
        ctwa_clid: CTWA_CLID,
      },
    },
  ]),
};

const CHATS = { wabaId: "1801500000000000", datasetId: "1611700000000000", token: "meta-chats-token" };
const META: MetaSettings = {
  datasetId: "1234567890",
  token: "meta-test-token",
  testEventCode: null,
  chats: CHATS,
  audience: null,
};

const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;

beforeEach(async () => {
  await markDatabase();
  await listStaff(CARE, ["customer_care:manage:national"]);
});

describe("a chat a click-to-WhatsApp ad began", () => {
  it("keeps the ad's referral, and its booking reaches Meta as the chat's under the ad's click ID", async () => {
    const hook = await request(
      appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 } }),
      "/api/hooks/msg91",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify(FROM_AD),
      },
      { MESSAGE_QUEUE: fakeQueue() },
    );
    expect(hook.status).toBe(204);
    expect(
      await rows("SELECT via, mobile_e164, person_id, channel, ctwa_clid, ad_source_id, ad_source_url FROM touches"),
    ).toEqual([
      {
        via: "whatsapp",
        mobile_e164: "+919811112222",
        person_id: null,
        channel: "meta_ads",
        ctwa_clid: CTWA_CLID,
        ad_source_id: "120262136366100371",
        ad_source_url: "https://fb.me/2aBcDeFgH",
      },
    ]);

    // Care save the chat as a lead: the chat's touch is the person's first, and their channel Meta's ads.
    const chat = await env.DB.prepare("SELECT id FROM conversations").first<{ id: string }>();
    const saved = await request(
      opsAs(person(CARE)),
      `/api/conversations/${chat?.id ?? ""}/save`,
      {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Meera Iyer" }),
      },
      { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
    );
    const { person_id: personId } = await saved.json<{ person_id: string }>();
    expect(
      await rows(
        `SELECT pa.attributed_channel, t.ctwa_clid FROM leads l JOIN person_attribution pa ON pa.person_id = l.person_id
         JOIN touches t ON t.id = pa.first_touch_id`,
      ),
    ).toEqual([{ attributed_channel: "meta_ads", ctwa_clid: CTWA_CLID }]);

    // Ops book their consultation, and the cron's next run tells Meta.
    await aVisit({
      person_id: personId,
      type: "consultation",
      status: "scheduled",
      first_seen_at: later(10).toISOString(),
      window_start: later(2 * 24 * 60).toISOString(),
    });
    await env.DB.batch(
      conversionUpkeep(env.DB, "SELECT value FROM json_each(?1)", JSON.stringify([personId]), later(10).toISOString()),
    );
    const { fetch, calls } = fakeFetch({ "https://graph.facebook.com/": () => json({ events_received: 1 }) });
    await sendConversions(
      env.DB,
      { meta: createMetaConversions(META, false, { fetch, log: createLogger() }), google: null },
      {
        now: later(15),
        budget: createCallBudget(10),
        log: createLogger(),
        bookingPage: "https://maneman.test/book",
        sendsFrom: null,
        alerts: { alertOnce: () => Promise.resolve(), resolveAlert: () => Promise.resolve() },
      },
    );

    expect(calls.map((call) => call.url)).toEqual([`https://graph.facebook.com/v26.0/${CHATS.datasetId}/events`]);
    const body = JSON.parse(calls[0]?.body ?? "{}") as { data: unknown[]; access_token: string };
    expect(body.access_token).toBe(CHATS.token);
    expect(body.data).toEqual([
      {
        event_name: "LeadSubmitted",
        event_time: Math.floor(later(10).getTime() / 1000),
        event_id: expect.any(String) as string,
        action_source: "business_messaging",
        messaging_channel: "whatsapp",
        user_data: { whatsapp_business_account_id: CHATS.wabaId, ctwa_clid: CTWA_CLID },
      },
    ]);
    expect(await rows("SELECT event, meta_state FROM conversions WHERE event = 'consult_booked'")).toEqual([
      { event: "consult_booked", meta_state: "sent" },
    ]);
  });
});
