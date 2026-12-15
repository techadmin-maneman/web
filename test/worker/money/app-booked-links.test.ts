// A payment link on a visit booked in the client's app (src/domain/money/payment-links.ts;
// docs/decisions/0418-app-bookings-get-no-razorpay-texts.md): Razorpay never texts it nor reminds of it; it goes on
// WhatsApp, at once, as every link does. One booked anywhere else is texted as before. NOW is Monday 21 September 2026,
// 12 noon in India; every name, number and price is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resendLink, sendPaymentLink, type LinkDeps } from "../../../src/domain/money/payment-links.ts";
import { createLogger } from "../../../src/log.ts";
import type { StubPayments } from "../../../src/providers/payments/stub.ts";
import { aGenericFirstFit, aHold, aTechnician } from "../fixtures/index.ts";
import { captureLogs, fakeDependencies, LOCAL_SETTINGS, markDatabase, NOW, type TestDependencies } from "../helpers.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222222";
const FITTED = { appointmentId: VISIT, personId: PERSON, tier: "standard", day: "2026-09-24" };

let deps: TestDependencies;
let queued: string[];

function linkDeps(): LinkDeps {
  const messagingSettings = { ...LOCAL_SETTINGS.messaging, allowlist: ["+919810000001"] };
  const sendNow = (messageId: string) => {
    queued.push(messageId);
    return Promise.resolve();
  };
  return { ...deps, log: createLogger(), messagingSettings, sendNow };
}

const payments = () => deps.payments as StubPayments;
const linkMessages = async () =>
  (await env.DB.prepare("SELECT id FROM outbound_messages WHERE kind = 'payment_link'").all<{ id: string }>()).results;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await aTechnician({ id: "t1" });
  deps = fakeDependencies();
  queued = [];
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')",
    ).bind(PERSON, NOW.toISOString()),
    env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, tier, status, window_start, window_end, synced_at,
         service_city, one_visit)
       VALUES (?1, ?1, ?2, 'first_fit', 'standard', 'completed', '2026-09-24T04:30:00.000Z', '2026-09-24T07:30:00.000Z',
         ?3, 'Gurgaon', 'fitted')`,
    ).bind(VISIT, PERSON, NOW.toISOString()),
  ]);
});

/** The visit's booking, made where `from` says; one let go, where `state` says so. */
const bookedFrom = (from: "app" | "site" | "ops" | "whatsapp", state = "booked") =>
  aHold({
    type: "first_fit",
    person_id: PERSON,
    technician_id: "t1",
    appointment_id: VISIT,
    state,
    booked_from: from,
  });

describe("a link at the close of a visit booked in the app", () => {
  it("is made with no text or reminder from Razorpay, and goes on WhatsApp at once", async () => {
    await bookedFrom("app");
    expect(await sendPaymentLink(env.DB, linkDeps(), FITTED, NOW)).toBe("sent");
    expect(payments().made.links).toMatchObject([{ notify: false }]);
    const messages = await linkMessages();
    expect(messages).toHaveLength(1);
    expect(queued).toEqual(messages.map(({ id }) => id));
  });

  it.each([["site"], ["ops"], ["whatsapp"]] as const)("is texted by Razorpay where booked from %s", async (from) => {
    await bookedFrom(from);
    expect(await sendPaymentLink(env.DB, linkDeps(), FITTED, NOW)).toBe("sent");
    expect(payments().made.links).toMatchObject([{ notify: true }]);
    expect(queued).toHaveLength(1);
  });
});

it("goes by the booking that stands: one made in the app and let go, the visit booked by ops, is texted", async () => {
  await bookedFrom("app", "released");
  await bookedFrom("ops");
  await sendPaymentLink(env.DB, linkDeps(), FITTED, NOW);
  expect(payments().made.links).toMatchObject([{ notify: true }]);
});

describe("ops sending it again", () => {
  it("sends it on WhatsApp again, at once, and never has Razorpay text it", async () => {
    await bookedFrom("app");
    await sendPaymentLink(env.DB, linkDeps(), FITTED, NOW);
    const linkId = await env.DB.prepare("SELECT id FROM payment_links").first<string>("id");
    queued = [];
    expect(await resendLink(env.DB, linkDeps(), linkId ?? "", NOW)).toBe("resent");
    expect(payments().made.resent).toEqual([]);
    const messages = await linkMessages();
    expect(messages).toHaveLength(2);
    expect(queued).toEqual([messages[1]?.id]);
  });

  it("has Razorpay text it again where the visit was booked elsewhere", async () => {
    await bookedFrom("ops");
    await sendPaymentLink(env.DB, linkDeps(), FITTED, NOW);
    const linkId = await env.DB.prepare("SELECT id FROM payment_links").first<string>("id");
    expect(await resendLink(env.DB, linkDeps(), linkId ?? "", NOW)).toBe("resent");
    expect(payments().made.resent).toHaveLength(1);
  });
});
