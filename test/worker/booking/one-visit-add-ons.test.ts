// Add-ons booked with a consultation and fit in one visit (docs/decisions/0431-add-ons.md): they grow the time held,
// nothing is paid at booking, and their prices join the fit's, at the hair system's own add-on price where it has one, on
// the client's approval and on the link; a visit that fits nothing lets them fall away. Dye and a second add-on
// throughout. NOW is Monday 21 September 2026, 12 noon in India; the visit is today. Every name, number and price is made
// up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addOnsPaid } from "../../../src/domain/money/add-on-refunds.ts";
import { clientFitApproval } from "../../../src/domain/money/client-fit-approval.ts";
import { fitPaid, payForFit } from "../../../src/domain/money/fit-approvals.ts";
import { amountOff, discounted } from "../../../src/policy/discount-codes.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { aPerson } from "../fixtures/index.ts";
import { signedIn } from "../clients.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request, savedAddress } from "../helpers.ts";
import { JOB, PERSON } from "../job-fixtures.ts";
import { A_PIECE, closeAsDone, linkRow, NATURAL, oneVisit, toThePiece } from "./one-visit-fixtures.ts";
import { IMRAN, technician, theFirstFit } from "./client-booking-fixtures.ts";
import { addOnsSet } from "./add-on-fixtures.ts";

const dyeSet = () => addOnsSet(NOW);

/** The visit booked with dye and Scalp care, as booking it writes them: agreed at booking, priced as they stood then. */
const bookedWithDye = () =>
  env.DB.prepare(
    `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
       gst_percent, agreed_at)
     VALUES (?1, 'dye', ?2, 'booking', 30, 80000, 76190, 5, ?2), (?1, 'scalp_care', ?2, 'booking', 20, 50000, 47619, 5, ?2)`,
  )
    .bind(JOB, NOW.toISOString())
    .run();

const removedAt = async () =>
  (
    await env.DB.prepare("SELECT removed_at FROM appointment_add_ons WHERE appointment_id = ?1 ORDER BY add_on")
      .bind(JOB)
      .all<{ removed_at: string | null }>()
  ).results.map((row) => row.removed_at);

/** The prices before the code: each add-on's as booked, and all of them the listed price to the paisa. */
function expectListed(approval: Awaited<ReturnType<typeof clientFitApproval>>) {
  const listed = approval?.add_ons.map((addOn) => addOn.list_price.amount) ?? [];
  expect(listed).toEqual([80_000, 50_000]);
  const parts = approval?.list_parts;
  expect((parts?.hair_system.amount ?? 0) + (parts?.service_visit.amount ?? 0) + 130_000).toBe(
    approval?.list_price?.amount,
  );
  expect(approval?.list_price?.amount).toBe(NATURAL.amount + 130_000);
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

describe("add-ons booked in the app with a consultation and fit", () => {
  it("are offered by their minutes alone, hold the visit for them, and ask nothing at booking", async () => {
    const app = appFor("local", fakeDependencies(), {}, "client");
    await technician(IMRAN, "Imran Qureshi", "IQ");
    await theFirstFit();
    await dyeSet();
    const id = crypto.randomUUID();
    await aPerson({ id, name: "Kabir Sood" });
    await savedAddress(id, "122018");
    const session = await openSession(env.DB, { kind: "client", subjectId: id, deviceLabel: null, now: NOW });
    const headers = { Cookie: `mm_app=${session}`, "Content-Type": "application/json", Origin: "https://maneman.test" };

    const me = await (await request(app, "/api/me", { headers })).json<{ booking: { one_visit: unknown } }>();
    expect(me.booking.one_visit).toEqual({
      minutes: 120,
      add_ons: [
        { code: "dye", name: "Dye", minutes: 30 },
        { code: "scalp_care", name: "Scalp care", minutes: 20 },
      ],
    });
    const offered = await (
      await request(app, "/api/availability?type=first_fit&one_visit=true&add_ons=dye,scalp_care", { headers })
    ).json<{ days: { date: string; starts: { starts_at: string; open: boolean }[] }[] }>();
    const day = offered.days.find((each) => each.starts.some((start) => start.open));
    const start = day?.starts.find((each) => each.open);
    if (day === undefined || start === undefined) throw new Error("a start is open in the fortnight");

    const held = await request(app, "/api/holds", {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "first_fit",
        one_visit: true,
        date: day.date,
        starts_at: start.starts_at,
        add_ons: ["dye", "scalp_care"],
      }),
    });
    expect(held.status).toBe(201);
    const row = await env.DB.prepare("SELECT id, one_visit, minutes, amount FROM slot_holds WHERE person_id = ?1")
      .bind(id)
      .first<{ id: string; one_visit: number; minutes: number; amount: number }>();
    expect(row).toMatchObject({ one_visit: 1, minutes: 170, amount: 0 });
    const { results: parts } = await env.DB.prepare(
      "SELECT add_on, minutes, amount FROM slot_hold_add_ons WHERE hold_id = ?1 ORDER BY add_on",
    )
      .bind(row?.id)
      .all();
    expect(parts).toEqual([
      { add_on: "dye", minutes: 30, amount: 80_000 },
      { add_on: "scalp_care", minutes: 20, amount: 50_000 },
    ]);
  });
});

describe("add-ons on a consultation and fit, at the visit", () => {
  it("join the fit's link at their prices, and the link is for all", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await dyeSet();
    await bookedWithDye();
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    expect((await closeAsDone(job)).status).toBe(202);
    expect(await linkRow()).toMatchObject({ tier: NATURAL.tier, amount: NATURAL.amount + 130_000 });
    expect(payments.made.links[0]?.amount).toBe(NATURAL.amount + 130_000);
  });

  it("are priced as the hair system fitted has them, where ops set its own", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await dyeSet();
    await env.DB.prepare(
      `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
       VALUES ('add_on:dye:first_fit', ?1, 114286, 5, '2026-01-01')`,
    )
      .bind(NATURAL.tier)
      .run();
    await bookedWithDye();
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await closeAsDone(job);
    expect(await linkRow()).toMatchObject({ amount: NATURAL.amount + 120_000 + 50_000 });
  });

  it("fall away with a visit that fits nothing, and nothing is owed", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await dyeSet();
    await bookedWithDye();
    await toThePiece(job, { declined: true });
    await closeAsDone(job);
    expect(payments.made.links).toEqual([]);
    expect(await linkRow()).toBeNull();
    expect(await removedAt()).toEqual([NOW.toISOString(), NOW.toISOString()]);
  });

  it("taken off after the client went to pay let the order for them go, so it pays the fit only", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments }, { payBeforeFit: true });
    await dyeSet();
    await bookedWithDye();
    await job.workTo("piece");
    await job.post(`/api/tech/jobs/${JOB}/fit-approval`, { product: NATURAL.tier }, "event-ask-01");
    const given = { appointmentId: JOB, personId: PERSON, now: NOW };
    const before = await payForFit(env.DB, payments, given);
    expect(before).toMatchObject({ kind: "pay", amount: NATURAL.amount + 130_000 });
    expect((await job.remove(`/api/tech/jobs/${JOB}/add-ons/dye`)).status).toBe(204);

    // A payment on the order with dye in it is not the fit's: it is kept for ops to give back.
    const oldOrder = typeof before === "object" && before.kind === "pay" ? before.orderId : "";
    const late = { appointmentId: JOB, orderId: oldOrder, razorpayPaymentId: "pay_old", paidAt: NOW.toISOString() };
    expect(await fitPaid(env.DB, late, NOW)).toBe("off_its_order");
    const after = await payForFit(env.DB, payments, given);
    expect(after).toMatchObject({ kind: "pay", amount: NATURAL.amount + 50_000 });
  });

  it("show on the client's approval under a code in percent at what Books sells them for, its share off", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments }, { payBeforeFit: true });
    await dyeSet();
    await bookedWithDye();
    await job.workTo("piece");
    await job.post(`/api/tech/jobs/${JOB}/fit-approval`, { product: NATURAL.tier }, "event-ask-01");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES ('TENOFF', 'TENOFF', 'percent', 10, 1, 1, 1, 0, 'ops@example.test', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES ('u1', 'TENOFF', ?1, ?2, 'client', ?1, ?3)`,
      ).bind(PERSON, JOB, NOW.toISOString()),
    ]);
    const tenOff = { kind: "percent", value: 10, cap: null } as const;
    const less = (price: { amount: number; amount_ex_gst: number; gst_percent: number }) =>
      discounted(price, amountOff(tenOff, price.amount_ex_gst)).amount;
    const approval = await clientFitApproval(env.DB, JOB);
    const prices = approval?.add_ons.map((addOn) => addOn.price.amount);
    expect(prices).toEqual([
      less({ amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 }),
      less({ amount: 50_000, amount_ex_gst: 47_619, gst_percent: 5 }),
    ]);
    // The hair system and its service visit hold the rest of what is paid.
    const parts = approval?.parts;
    const sold = (prices ?? []).reduce((sum, amount) => sum + amount, 0);
    expect((parts?.hair_system.amount ?? 0) + (parts?.service_visit.amount ?? 0) + sold).toBe(approval?.price?.amount);
    expectListed(approval);
  });

  it("show on the client's approval under a capped code in percent at what the visit costs more with each", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments }, { payBeforeFit: true });
    await dyeSet();
    await bookedWithDye();
    await job.workTo("piece");
    await job.post(`/api/tech/jobs/${JOB}/fit-approval`, { product: NATURAL.tier }, "event-ask-01");
    // Rs. 100 at most, which the hair system alone reaches: nothing is left of it for the add-ons.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, cap, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES ('CAPPED', 'CAPPED', 'percent', 10, 10000, 1, 1, 1, 0, 'ops@example.test', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES ('u1', 'CAPPED', ?1, ?2, 'client', ?1, ?3)`,
      ).bind(PERSON, JOB, NOW.toISOString()),
    ]);
    const approval = await clientFitApproval(env.DB, JOB);
    expect(approval?.price?.amount).toBeLessThan(approval?.list_price?.amount ?? 0);
    const prices = approval?.add_ons.map((addOn) => addOn.price.amount);
    expect(prices).toEqual([80_000, 50_000]);
    // As the visit's invoice has them.
    const visit = { id: JOB, person_id: PERSON, type: "first_fit", tier: NATURAL.tier, one_visit: "fitted" } as const;
    const sold = await addOnsPaid(env.DB, { ...visit, window_start: NOW.toISOString(), service_city: null });
    expect(sold.map((addOn) => addOn.amount)).toEqual(prices);
    expectListed(approval);
  });

  it("show on the client's approval each on its own line, inside the price they pay", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments }, { payBeforeFit: true });
    await dyeSet();
    await bookedWithDye();
    await job.workTo("piece");
    await job.post(`/api/tech/jobs/${JOB}/fit-approval`, { product: NATURAL.tier }, "event-ask-01");
    const app = appFor("local", fakeDependencies({ payments }), { payBeforeFit: true }, "client");
    const visits = await (
      await request(app, "/api/visits", { headers: { Cookie: await signedIn(PERSON) } })
    ).json<{ upcoming: { fit_approval: unknown }[] }>();
    expect(visits.upcoming[0]?.fit_approval).toMatchObject({
      price: { amount: NATURAL.amount + 130_000 },
      add_ons: [
        { code: "dye", name: "Dye", price: { amount: 80_000, gst_percent: 5 } },
        { code: "scalp_care", name: "Scalp care", price: { amount: 50_000, gst_percent: 5 } },
      ],
    });
  });
});
