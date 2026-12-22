// The GST within an advance and a custom order's payment, as the client app reads them
// (src/domain/money/client-payments.ts). Every person, number and amount here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import type { App } from "../../../src/http/context.ts";
import {
  aCustomOrder,
  aFittedPiece,
  aGenericFirstFit,
  anAdvance,
  aPayment,
  aPerson,
  aRefund,
  aVisit,
} from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const FIT = "22222222-2222-4222-8222-222222222222";
const PAID = "33333333-3333-4333-8333-333333333333";
const REFUND = "44444444-4444-4444-8444-444444444444";
const RAZORPAY = "pay_order42";

const NO_SPLIT = { amount_ex_gst: null, gst_percent: null };
const AT_18 = { amount: 3_540_000, amount_ex_gst: 3_000_000, gst_percent: 18 };

let client: App;
let cookie: string;

const get = (path: string) => request(client, path, { headers: { Cookie: cookie } });
const entry = async (id: string) => (await get(`/api/payments/${id}`)).json<Record<string, unknown>>();
const listed = async () => (await (await get("/api/payments")).json<{ entries: { id: string }[] }>()).entries;

/** The hair system's price from a day, at a GST rate. */
const priced = (from: string, gst: number) =>
  env.DB.prepare(
    `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
     SELECT DISTINCT item, tier, 2800000, ?2, ?1 FROM price_book WHERE item = 'hair_system'
     ON CONFLICT DO UPDATE SET gst_percent = excluded.gst_percent`,
  )
    .bind(from, gst)
    .run();

beforeEach(async () => {
  client = appFor("local", fakeDependencies(), {}, "client");
  await markDatabase();
  await aGenericFirstFit();
  await aPerson({ id: CLIENT });
  cookie = `mm_app=${await openSession(env.DB, { kind: "client", subjectId: CLIENT, deviceLabel: null, now: NOW })}`;
});

describe("an advance's payment", () => {
  it("has no GST in it, nor has its refund, though its link's split is kept", async () => {
    const { payment } = await anAdvance({ person_id: CLIENT }, { id: PAID });
    await aRefund({ id: REFUND, payment_id: PAID, amount: 600_000 });
    expect(payment.gst_percent).toBe(18);
    expect(await entry(PAID)).toMatchObject({ purpose: "advance", amount: 600_000, ...NO_SPLIT });
    expect(await entry(REFUND)).toMatchObject({ kind: "refund", ...NO_SPLIT });
    expect(await listed()).toEqual([expect.objectContaining(NO_SPLIT), expect.objectContaining(NO_SPLIT)]);
  });
});

describe("a custom order's payment", () => {
  let order: string;

  beforeEach(async () => {
    await aPayment({ id: PAID, person_id: CLIENT, razorpay_payment_id: RAZORPAY, amount: 3_540_000 });
    const row = await aCustomOrder({
      ...{ person_id: CLIENT, product: "standard", amount: 3_540_000, razorpay_payment_id: RAZORPAY },
    });
    order = row.id ?? "";
  });

  it("holds the GST its hair system is sold at today until it is fitted, as its refund does", async () => {
    await priced("2026-09-20", 18);
    await aRefund({ id: REFUND, payment_id: PAID, amount: 3_540_000 });
    expect(await entry(PAID)).toMatchObject(AT_18);
    expect(await entry(REFUND)).toMatchObject(AT_18);
    expect(await listed()).toEqual([expect.objectContaining(AT_18), expect.objectContaining(AT_18)]);
  });

  it("holds the GST of the day of its fit once that is done, as the fit's invoice does", async () => {
    await priced("2026-09-10", 18);
    await priced("2026-09-20", 12);
    expect(await entry(PAID)).toMatchObject({ gst_percent: 12 });
    await aVisit({
      ...{ id: FIT, person_id: CLIENT, type: "first_fit", tier: "standard", status: "completed" },
      ...{ window_start: "2026-09-15T04:30:00.000Z", window_end: "2026-09-15T06:30:00.000Z" },
    });
    await aFittedPiece(order, FIT);
    expect(await entry(PAID)).toMatchObject(AT_18);
  });

  it("holds today's where the day of its fit had none", async () => {
    await priced("2026-09-10", 0);
    await priced("2026-09-20", 18);
    await aVisit({
      ...{ id: FIT, person_id: CLIENT, type: "first_fit", tier: "standard", status: "completed" },
      ...{ window_start: "2026-09-15T04:30:00.000Z", window_end: "2026-09-15T06:30:00.000Z" },
    });
    await aFittedPiece(order, FIT);
    expect(await entry(PAID)).toMatchObject(AT_18);
  });
});

describe("a payment for neither", () => {
  it("has no split where no rate was recorded", async () => {
    await aPayment({ id: PAID, person_id: CLIENT, razorpay_payment_id: "pay_else", amount: 200_000 });
    expect(await entry(PAID)).toMatchObject({ amount: 200_000, ...NO_SPLIT });
  });
});
