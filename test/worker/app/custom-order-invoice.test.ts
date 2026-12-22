// A custom order's payment in the client app, whose tax invoice is its fit's
// (docs/decisions/0428-where-books-stands-and-why.md). Every name, number and date here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import { aCustomOrder, aFittedPiece, aPayment, aPerson, aVisit } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const OTHER = "11111111-1111-4111-8111-111111111112";
const FIT = "22222222-2222-4222-8222-222222222222";
const FIT_AGAIN = "22222222-2222-4222-8222-222222222223";
const PAID = "33333333-3333-4333-8333-333333333333";
const RAZORPAY = "pay_order42";

let client: App;
let cookie: string;
let order: string;

const get = (path: string) => request(client, path, { headers: { Cookie: cookie } });

/** The payment's documents, as its page reads them. */
async function documents() {
  const entry = await (await get(`/api/payments/${PAID}`)).json<{ documents: Record<string, unknown> }>();
  return entry.documents;
}

const AFTER_VISIT = { invoice: null, invoice_comes: "after_visit", receipt: null };
const NEVER = { invoice: null, invoice_comes: "never", receipt: null };

const sent = (visit: string) =>
  env.DB.prepare("UPDATE appointments SET books_invoice_id = 'stub-41', invoice_issued_at = ?2 WHERE id = ?1")
    .bind(visit, NOW.toISOString())
    .run();
const carriedOn = (visit: string) =>
  env.DB.prepare("UPDATE custom_orders SET invoiced_fit_id = ?2 WHERE id = ?1").bind(order, visit).run();
const refunded = () =>
  env.DB.prepare("UPDATE custom_orders SET refunded_at = ?2 WHERE id = ?1").bind(order, NOW.toISOString()).run();

const aFit = (id: string, status: "completed" | "cancelled") =>
  aVisit({ id, person_id: CLIENT, type: "first_fit", tier: "standard", status });

beforeEach(async () => {
  client = appFor("local", fakeDependencies(), {}, "client");
  await markDatabase();
  await aPerson({ id: CLIENT });
  cookie = `mm_app=${await openSession(env.DB, { kind: "client", subjectId: CLIENT, deviceLabel: null, now: NOW })}`;
  await aPayment({ id: PAID, person_id: CLIENT, razorpay_payment_id: RAZORPAY, amount: 3_500_000 });
  const row = await aCustomOrder({ person_id: CLIENT, amount: 3_500_000, razorpay_payment_id: RAZORPAY });
  order = row.id ?? "";
});

describe("a custom order's invoice, on its payment's page", () => {
  it("comes after the visit from the day it is paid until the fit's invoice is sent, then is the fit's", async () => {
    expect(await documents()).toEqual(AFTER_VISIT);
    await aFit(FIT, "completed");
    await aFittedPiece(order, FIT);
    expect(await documents()).toEqual(AFTER_VISIT);
    await sent(FIT);
    await carriedOn(FIT);
    expect(await documents()).toEqual({ invoice: FIT, invoice_comes: null, receipt: null });
    const pdf = await get(`/api/documents/${FIT}`);
    expect(pdf.status).toBe(200);
    expect(await pdf.text()).toMatch(/^%PDF-/);
  });

  it("is that of the fit made again, where the first was cancelled", async () => {
    await aFit(FIT, "cancelled");
    expect(await documents()).toEqual(AFTER_VISIT);
    await aFit(FIT_AGAIN, "completed");
    await aFittedPiece(order, FIT_AGAIN);
    expect(await documents()).toEqual(AFTER_VISIT);
    await sent(FIT_AGAIN);
    await carriedOn(FIT_AGAIN);
    expect(await documents()).toMatchObject({ invoice: FIT_AGAIN });
  });

  it("never comes once the order is refunded, before Razorpay confirms it too", async () => {
    await refunded();
    expect(await documents()).toEqual(NEVER);
  });

  it("stays where the order was refunded after it was sent", async () => {
    await aFit(FIT, "completed");
    await sent(FIT);
    await carriedOn(FIT);
    await refunded();
    expect(await documents()).toMatchObject({ invoice: FIT, invoice_comes: null });
  });

  it("is not promised after the visit, nor opened, where the fit was invoiced without the order", async () => {
    await aFit(FIT, "completed");
    await aFittedPiece(order, FIT);
    await sent(FIT);
    expect(await documents()).toEqual({ invoice: null, invoice_comes: null, receipt: null });
  });

  it("waits still for its own fit, whatever other visit of the client's has been invoiced", async () => {
    await aFit(FIT, "completed");
    await sent(FIT);
    expect(await documents()).toEqual(AFTER_VISIT);
  });

  it("is not offered where the fit's record was deleted, as it would not open", async () => {
    await aFit(FIT, "completed");
    await sent(FIT);
    await carriedOn(FIT);
    await env.DB.prepare("UPDATE appointments SET deleted_at = ?1").bind(NOW.toISOString()).run();
    expect(await documents()).toMatchObject({ invoice: null });
  });

  it("says nothing of an order on a payment for something else", async () => {
    const other = "33333333-3333-4333-8333-333333333334";
    await aPayment({ id: other, person_id: CLIENT, razorpay_payment_id: "pay_else" });
    const entry = await (await get(`/api/payments/${other}`)).json();
    expect(entry).toMatchObject({ documents: { invoice: null, invoice_comes: null } });
  });

  it("is shown to its own client alone, and to nobody once they are erased", async () => {
    const own = cookie;
    await aPerson({ id: OTHER });
    cookie = `mm_app=${await openSession(env.DB, { kind: "client", subjectId: OTHER, deviceLabel: null, now: NOW })}`;
    expect((await get(`/api/payments/${PAID}`)).status).toBe(404);
    cookie = own;
    await erasePerson({ env, personId: CLIENT, now: NOW, log: createLogger() });
    expect((await get(`/api/payments/${PAID}`)).status).toBe(401);
  });
});
