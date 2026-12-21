// Dye booked with a consultation and fit in one visit (docs/decisions/0428-dye.md): it grows the time held, nothing is
// paid at booking, and its price joins the fit's, at the hair system's own dye price, on the client's approval and on
// the link; a visit that fits nothing lets it fall away. NOW is Monday 21 September 2026, 12 noon in India; the visit is
// today. Every name, number and price is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { aPerson } from "../fixtures/index.ts";
import { signedIn } from "../clients.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request, savedAddress } from "../helpers.ts";
import { JOB, PERSON } from "../job-fixtures.ts";
import { A_PIECE, closeAsDone, linkRow, NATURAL, oneVisit, toThePiece } from "./one-visit-fixtures.ts";
import { IMRAN, technician, theFirstFit } from "./client-booking-fixtures.ts";

/** Dye at Rs. 800 with 5% GST in it, and 30 minutes, from before today. */
async function dyeSet(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
       VALUES ('dye', 'standard', 76190, 5, '2026-01-01')`,
    ),
    env.DB.prepare(
      "INSERT INTO dye_minutes (id, minutes, updated_by, updated_at) VALUES (1, 30, 'ops@localhost', ?1)",
    ).bind(NOW.toISOString()),
  ]);
}

/** The visit booked with dye, as booking it writes it: agreed at booking, its price as it stood then. */
const bookedWithDye = () =>
  env.DB.prepare(
    `INSERT INTO appointment_dyes (appointment_id, added_at, added_from, minutes, amount, amount_ex_gst, gst_percent,
       agreed_at)
     VALUES (?1, ?2, 'booking', 30, 80000, 76190, 5, ?2)`,
  )
    .bind(JOB, NOW.toISOString())
    .run();

const dyeRemoved = () =>
  env.DB.prepare("SELECT removed_at FROM appointment_dyes WHERE appointment_id = ?1").bind(JOB).first("removed_at");

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

describe("dye booked in the app with a consultation and fit", () => {
  it("is offered by its minutes alone, holds the visit for them, and asks nothing at booking", async () => {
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
    expect(me.booking.one_visit).toEqual({ minutes: 120, dye_minutes: 30 });
    const offered = await (
      await request(app, "/api/availability?type=first_fit&one_visit=true&dye=true", { headers })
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
        dye: true,
      }),
    });
    expect(held.status).toBe(201);
    const row = await env.DB.prepare(
      "SELECT one_visit, minutes, amount, dye_minutes, dye_amount FROM slot_holds WHERE person_id = ?1",
    )
      .bind(id)
      .first();
    expect(row).toEqual({ one_visit: 1, minutes: 150, amount: 0, dye_minutes: 30, dye_amount: 80_000 });
  });
});

describe("dye on a consultation and fit, at the visit", () => {
  it("joins the fit's link at its price, and the link is for both", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await dyeSet();
    await bookedWithDye();
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    expect((await closeAsDone(job)).status).toBe(202);
    expect(await linkRow()).toMatchObject({ tier: NATURAL.tier, amount: NATURAL.amount + 80_000 });
    expect(payments.made.links[0]?.amount).toBe(NATURAL.amount + 80_000);
  });

  it("is priced as the hair system fitted has it, where ops set its own", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await dyeSet();
    await env.DB.prepare(
      `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
       VALUES ('dye_first_fit', ?1, 114286, 5, '2026-01-01')`,
    )
      .bind(NATURAL.tier)
      .run();
    await bookedWithDye();
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await closeAsDone(job);
    expect(await linkRow()).toMatchObject({ amount: NATURAL.amount + 120_000 });
  });

  it("falls away with a visit that fits nothing, and nothing is owed", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await dyeSet();
    await bookedWithDye();
    await toThePiece(job, { declined: true });
    await closeAsDone(job);
    expect(payments.made.links).toEqual([]);
    expect(await linkRow()).toBeNull();
    expect(await dyeRemoved()).toBe(NOW.toISOString());
  });

  it("shows on the client's approval on its own line, inside the price they pay", async () => {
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
      price: { amount: NATURAL.amount + 80_000 },
      dye: { amount: 80_000, gst_percent: 5 },
    });
  });
});
