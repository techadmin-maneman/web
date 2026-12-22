// Add-ons with a service of the visitor's own patch, booked from /book (docs/decisions/0431-add-ons.md): offered only
// once each has a price and minutes, they grow the visit and its price on the payment link, and are the visit's once the
// link is paid. Dye and a second add-on throughout. NOW is Monday 21 September 2026, noon in India. Every name and number
// here is made up.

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
import { addOnsSet, DYE, SCALP } from "../booking/add-on-fixtures.ts";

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

const dyeSet = () => addOnsSet(NOW);
const BOTH = ["dye", "scalp_care"];

interface Days {
  readonly add_ons: readonly { readonly code: string }[];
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

describe("add-ons with a service of their own hair patch from the site", () => {
  it("are offered nowhere until they have a price and minutes, and are refused when asked for", async () => {
    expect((await days("plan=own_patch")).add_ons).toEqual([]);
    expect((await ask({ add_ons: ["dye"] })).status).toBe(422);
    expect(await rows("SELECT id FROM slot_holds")).toEqual([]);
  });

  it("are offered with their own patch's service alone, and priced into each day with those asked", async () => {
    await dyeSet();
    const plain = await days("plan=own_patch");
    expect(plain.add_ons).toEqual([DYE, SCALP]);
    expect(plain.days.find((day) => day.date === "2026-09-23")?.price).toBe(120_000);
    const dyed = await days("plan=own_patch&add_ons=dye");
    expect(dyed.days.find((day) => day.date === "2026-09-23")?.price).toBe(200_000);
    const both = await days("plan=own_patch&add_ons=dye,scalp_care");
    expect(both.days.find((day) => day.date === "2026-09-23")?.price).toBe(250_000);
    expect((await days("plan=consultation")).add_ons).toEqual([]);
  });

  it("are asked for in the days as a hold takes them: twenty at most, each once", async () => {
    const asked = (codes: string) =>
      request(site(), `/api/availability/public?pincode=122018&plan=own_patch&add_ons=${codes}`);
    const many = Array.from({ length: 21 }, (_, at) => `a${String(at)}`).join(",");
    for (const codes of [many, "dye,dye", `a${"x".repeat(900)}`]) expect((await asked(codes)).status).toBe(400);
  });

  it("are refused with any plan but their own patch's service", async () => {
    await dyeSet();
    const answer = await ask({ own_patch: undefined, add_ons: ["dye"] });
    expect(answer.status).toBe(400);
  });

  it("hold the longer visit, put their prices on the link, and are the visit's once paid", async () => {
    await dyeSet();
    const plain = await ask();
    expect(plain.status).toBe(201);
    const [without] = await rows<{ minutes: number }>("SELECT minutes FROM slot_holds");
    // The same time again with add-ons is another price: a new link, the first let go.
    expect((await ask({ add_ons: BOTH })).status).toBe(201);
    expect(await rows("SELECT minutes, amount FROM slot_holds WHERE state = 'held'")).toEqual([
      { minutes: (without?.minutes ?? 0) + 50, amount: 250_000 },
    ]);
    expect(
      await rows(
        `SELECT x.add_on, x.minutes, x.amount FROM slot_hold_add_ons x JOIN slot_holds h ON h.id = x.hold_id
         WHERE h.state = 'held' ORDER BY x.add_on`,
      ),
    ).toEqual([
      { add_on: "dye", minutes: 30, amount: 80_000 },
      { add_on: "scalp_care", minutes: 20, amount: 50_000 },
    ]);
    expect(payments.made.links.at(-1)).toMatchObject({ amount: 250_000 });
    expect(payments.made.cancelledLinks).toHaveLength(1);
    // Asked again the same, in another order: the same link, nothing let go.
    expect((await ask({ add_ons: ["scalp_care", "dye"] })).status).toBe(201);
    expect(payments.made.cancelledLinks).toHaveLength(1);

    await linkPaid(250_000);
    expect(
      await rows(
        `SELECT d.add_on, d.added_from, d.minutes, d.amount, d.agreed_at IS NOT NULL AS agreed
         FROM appointment_add_ons d JOIN appointments a ON a.id = d.appointment_id WHERE a.tier = 'own_patch'
         ORDER BY d.add_on`,
      ),
    ).toEqual([
      { add_on: "dye", added_from: "booking", minutes: 30, amount: 80_000, agreed: 1 },
      { add_on: "scalp_care", added_from: "booking", minutes: 20, amount: 50_000, agreed: 1 },
    ]);
  });
});
