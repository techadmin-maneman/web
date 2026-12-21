// Dye with a service of the visitor's own patch, booked from /book (docs/decisions/0428-dye.md): offered only once it has
// a price and minutes, it grows the visit and its price on the payment link, and is the visit's once the link is paid.
// NOW is Monday 21 September 2026, noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { aTechnician } from "../fixtures/index.ts";
import {
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  markDatabase,
  NOW,
  provedNumberCode,
  request,
} from "../helpers.ts";
import { ADDRESS, pincode, post, site, VISITOR } from "./consultations-fixtures.ts";

const MORNING = "2026-09-23T04:00:00.000Z";
let proved = "";
let payments: StubPayments;

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
  // Priced from the day the migration ran, which is after these tests' noon.
  await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
  proved = await provedNumberCode("+919810000002");
  payments = createStubPayments();
});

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

interface Days {
  readonly dye: { readonly minutes: number; readonly price: { readonly amount: number } } | null;
  readonly days: readonly { readonly date: string; readonly price: number | null }[];
}
const days = async (query: string) =>
  (await request(site(), `/api/availability/public?pincode=122018&${query}`)).json<Days>();

/** Asks for it: 23 September at 9:30 am, with `body` beside. */
const ask = (body: object = {}) =>
  request(
    site({}, { payments }),
    "/api/consultation",
    post({
      ...VISITOR,
      pincode: "122018",
      date: "2026-09-23",
      window: "morning",
      starts_at: MORNING,
      consent: true,
      terms: true,
      address: ADDRESS,
      number_code_id: proved,
      own_patch: true,
      ...body,
    }),
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
  );

const rows = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
const person = async () => (await rows<{ id: string }>("SELECT id FROM people"))[0]?.id ?? "";

/** Razorpay telling of the hold's link paid in full. */
async function linkPaid(amount: number): Promise<void> {
  const [held] = await rows<{ id: string; link: string; reference: string }>(
    "SELECT id, payment_link_id AS link, reference FROM slot_holds WHERE state = 'held'",
  );
  if (held === undefined) throw new Error("no slot was held");
  const payment = {
    ...{ id: "pay_1", entity: "payment", amount, currency: "INR", status: "captured", method: "upi" },
    ...{ order_id: "order_1", contact: "+919810000002", notes: { hold_id: held.id, person_id: await person() } },
    created_at: Math.floor(NOW.getTime() / 1000) + 600,
  };
  const event = {
    ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
    payload: {
      payment_link: {
        entity: { id: held.link, reference_id: held.reference, amount, status: "paid", amount_paid: amount },
      },
      payment: { entity: payment },
    },
  };
  const bindings = { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() };
  expect((await deliverRazorpay(event, { deps: fakeDependencies({ payments }), bindings })).status).toBe(200);
}

describe("dye with a service of their own hair patch from the site", () => {
  it("is offered nowhere until it has a price and minutes, and is refused when asked for", async () => {
    expect((await days("plan=own_patch")).dye).toBeNull();
    expect((await ask({ dye: true })).status).toBe(422);
    expect(await rows("SELECT id FROM slot_holds")).toEqual([]);
  });

  it("is offered with their own patch's service alone, and priced into each day with dye=true", async () => {
    await dyeSet();
    const plain = await days("plan=own_patch");
    expect(plain.dye).toMatchObject({ minutes: 30, price: { amount: 80_000 } });
    expect(plain.days.find((day) => day.date === "2026-09-23")?.price).toBe(120_000);
    const dyed = await days("plan=own_patch&dye=true");
    expect(dyed.days.find((day) => day.date === "2026-09-23")?.price).toBe(200_000);
    expect((await days("plan=consultation")).dye).toBeNull();
  });

  it("is refused with any plan but their own patch's service", async () => {
    await dyeSet();
    const answer = await ask({ own_patch: undefined, dye: true });
    expect(answer.status).toBe(400);
  });

  it("holds the longer visit, puts its price on the link, and is the visit's once paid", async () => {
    await dyeSet();
    const plain = await ask();
    expect(plain.status).toBe(201);
    const [without] = await rows<{ minutes: number }>("SELECT minutes FROM slot_holds");
    // The same time again with dye is another price: a new link, the first let go.
    expect((await ask({ dye: true })).status).toBe(201);
    expect(await rows("SELECT minutes, amount, dye_minutes, dye_amount FROM slot_holds WHERE state = 'held'")).toEqual([
      { minutes: (without?.minutes ?? 0) + 30, amount: 200_000, dye_minutes: 30, dye_amount: 80_000 },
    ]);
    expect(payments.made.links.at(-1)).toMatchObject({ amount: 200_000 });
    expect(payments.made.cancelledLinks).toHaveLength(1);

    await linkPaid(200_000);
    expect(
      await rows(
        `SELECT d.added_from, d.minutes, d.amount, d.agreed_at IS NOT NULL AS agreed
         FROM appointment_dyes d JOIN appointments a ON a.id = d.appointment_id WHERE a.tier = 'own_patch'`,
      ),
    ).toEqual([{ added_from: "booking", minutes: 30, amount: 80_000, agreed: 1 }]);
  });
});
