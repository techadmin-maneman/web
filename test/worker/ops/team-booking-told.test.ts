// What a client hears of a visit staff booked for them, by both paths: booked at once, and by a payment link
// (docs/decisions/0479-told-of-their-own-visit.md). They were never asked about WhatsApp. NOW is Monday 21 September
// 2026, 12 noon in India; every name, number and price is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { isLost } from "../../../src/domain/attribution/lost-again.ts";
import { setLost } from "../../../src/domain/leads/lead-stages.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { aCallTo } from "../calls/someone-to-call.ts";
import { aGenericFirstFit } from "../fixtures/index.ts";
import { remindOfTomorrow } from "../flows/timed-pass.ts";
import { appFor, captureLogs, deliverRazorpay, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { bindings, holdOf, IMRAN, ROHIT, rohit, SERVICE_PRICE, technician, WEDNESDAY } from "./ops-visits-fixtures.ts";

/** Six in the evening in India, the day before the visit. */
const EVENING_BEFORE = new Date("2026-09-22T12:30:00.000Z");

let payments: StubPayments;

const book = async (kind: "consultation" | "service") => {
  const answer = await request(
    appFor("local", fakeDependencies({ payments }), {}, "ops"),
    "/api/visits",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify({ client: ROHIT, kind, date: WEDNESDAY, window: "evening" }),
    },
    bindings(),
  );
  expect(answer.status).toBe(201);
  return (await answer.json<{ hold_id: string }>()).hold_id;
};

/** Razorpay's word that the link of the hold was paid an hour on. */
async function pays(holdId: string) {
  const hold = await holdOf(holdId);
  const link = { id: hold?.payment_link_id, reference_id: hold?.reference, status: "paid" };
  const payment = {
    ...{ id: "pay_link_1", entity: "payment", amount: SERVICE_PRICE, currency: "INR", status: "captured" },
    ...{ order_id: "order_link_1", method: "upi", contact: "+919810000001" },
    notes: { hold_id: holdId, person_id: ROHIT },
    created_at: Math.floor(NOW.getTime() / 1000) + 3600,
  };
  const event = {
    ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
    payload: {
      payment_link: { entity: { ...link, amount: SERVICE_PRICE, amount_paid: SERVICE_PRICE } },
      payment: { entity: payment },
    },
  };
  const paid = await deliverRazorpay(event, { deps: fakeDependencies({ payments }) });
  expect(paid.status).toBe(200);
}

const says = (granted: boolean) =>
  env.DB.prepare(
    `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at)
     VALUES ('said', ?1, 'whatsapp_visits', 'whatsapp-visits-v1', ?2, ?3)`,
  )
    .bind(ROHIT, granted ? 1 : 0, NOW.toISOString())
    .run();

/** Everything waiting to go, sent as the queue sends it: the templates that reached WhatsApp. */
async function goesOut(at = NOW): Promise<string[]> {
  const sent: string[] = [];
  const messaging: MessagingProvider = {
    send: ({ template }) => {
      sent.push(template);
      return Promise.resolve({ ok: true, providerMessageId: crypto.randomUUID() });
    },
    connection: () => Promise.resolve({ open: true }),
  };
  const waiting = await env.DB.prepare(
    "SELECT id FROM outbound_messages WHERE state = 'queued' ORDER BY created_at, rowid",
  ).all<{ id: string }>();
  for (const { id: messageId } of waiting.results)
    await sendMessage({
      ...{ db: env.DB, config: config({ allowlist: ["+919810000001"] }), log, messageId },
      deps: fakeDependencies({ messaging, now: () => at }),
    });
  return sent;
}

/** What goes out the evening before the visit. */
async function theEveningBefore() {
  await remindOfTomorrow(EVENING_BEFORE);
  return goesOut(EVENING_BEFORE);
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  payments = createStubPayments();
  await technician(IMRAN, "Imran Qureshi", "IQ");
});

describe("a visit staff booked for a client never asked about WhatsApp", () => {
  it("is confirmed and reminded of where it is booked at once", async () => {
    await rohit();
    await book("consultation");
    expect(await goesOut()).toEqual(["consultation_booked_v2"]);
    // A demo's reminder asks about their hair too.
    expect(await theEveningBefore()).toEqual(["visit_reminder_questions_v1"]);
  });

  it("is confirmed and reminded of where a link pays for it", async () => {
    await rohit("fitted");
    const holdId = await book("service");
    expect(await goesOut()).toEqual(["payment_link_v1"]);
    await pays(holdId);
    expect(await goesOut()).toEqual(["visit_booked_v1"]);
    expect(await theEveningBefore()).toEqual(["visit_reminder_v1"]);
  });
});

describe("a visit staff booked for a client who said no to WhatsApp about visits", () => {
  it("is not told of, where it is booked at once", async () => {
    await rohit();
    await says(false);
    await book("consultation");
    expect(await goesOut()).toEqual([]);
    expect(await theEveningBefore()).toEqual([]);
  });

  it("is not told of, though never asked, where a call of ours found the number to be somebody else's", async () => {
    await rohit();
    await aCallTo(ROHIT, { state: "ended", result: "wrong_number", seconds: 12 }, NOW);
    await book("consultation");
    expect(await goesOut()).toEqual([]);
    expect(await theEveningBefore()).toEqual([]);
  });

  it("is not told of, though never asked and lost no more, where staff noted the number to be somebody else's", async () => {
    await rohit();
    const by = { actor: { kind: "staff", id: "asha@maneman.test" }, requestId: "r" } as const;
    const lost = { reason: "wrong_number", objection: null, tryOn: null, noContact: false };
    await setLost(env.DB, { ...by, personId: ROHIT, lost, now: new Date(NOW.getTime() - 3_600_000) });
    await book("consultation");
    expect(await isLost(env.DB, ROHIT)).toBe(false);
    expect(await goesOut()).toEqual([]);
    expect(await theEveningBefore()).toEqual([]);
  });

  it("has its link and its receipt, and no reminder", async () => {
    await rohit("fitted");
    await says(false);
    const holdId = await book("service");
    expect(await goesOut()).toEqual(["payment_link_v1"]);
    await pays(holdId);
    expect(await goesOut()).toEqual(["visit_booked_v1"]);
    expect(await theEveningBefore()).toEqual([]);
  });
});
