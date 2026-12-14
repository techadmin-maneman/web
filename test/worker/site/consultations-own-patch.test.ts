// A service of the visitor's own patch, booked from /book (docs/decisions/0406-service-your-own-patch.md): the one visit
// the site takes payment for. NOW is Monday 21 September 2026, noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { aVisit } from "../fixtures/index.ts";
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
  await env.DB.prepare(
    "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at, city) VALUES ('t1', 't1', 'Imran Qureshi', 'IQ', 1, ?1, 'Gurgaon')",
  )
    .bind(NOW.toISOString())
    .run();
  await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
  // Priced from the day the migration ran, which is after these tests' noon.
  await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
  proved = await provedNumberCode("+919810000002");
  payments = createStubPayments();
});

/** Asks for it: 23 September at 9:30 am unless `body` says otherwise. */
const ask = (body: object = {}, settings: object = {}) =>
  request(
    site(settings, { payments }),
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

interface Answer {
  readonly state: string;
  readonly pay_url: string;
  readonly starts_at: string;
  readonly one_visit: boolean;
  readonly consultation: { readonly date: string } | null;
}
const answerTo = async (...asked: Parameters<typeof ask>) => (await ask(...asked)).json<Answer>();
const rows = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
const person = async () => (await rows<{ id: string }>("SELECT id FROM people"))[0]?.id ?? "";

describe("a service of their own patch from the site", () => {
  it("holds the slot until its link closes, tells them of it, and books nothing before it is paid", async () => {
    const answer = await ask();
    expect(answer.status).toBe(201);
    const { state, pay_url, starts_at, one_visit } = await answer.json<Answer>();
    expect({ state, starts_at, one_visit }).toEqual({ state: "to_pay", starts_at: MORNING, one_visit: false });
    expect(
      await rows("SELECT type, tier, amount, pay_by_link, confirmed_at, payment_link_url FROM slot_holds"),
    ).toEqual([
      {
        ...{ type: "service", tier: "own_patch", amount: 120_000, pay_by_link: 1 },
        ...{ confirmed_at: null, payment_link_url: pay_url },
      },
    ]);
    expect(await rows("SELECT id FROM appointments")).toEqual([]);
    expect(await rows("SELECT id FROM leads")).toHaveLength(1);
    expect(payments.made.links).toEqual([expect.objectContaining({ amount: 120_000 })]);
  });

  it("is booked once its link is paid", async () => {
    await ask();
    const [held] = await rows<{ id: string; link: string; reference: string }>(
      "SELECT id, payment_link_id AS link, reference FROM slot_holds",
    );
    if (held === undefined) throw new Error("no slot was held");
    const paid = { amount: 120_000, status: "paid", amount_paid: 120_000 };
    const payment = {
      ...{ id: "pay_1", entity: "payment", amount: 120_000, currency: "INR", status: "captured", method: "upi" },
      ...{ order_id: "order_1", contact: "+919810000002", notes: { hold_id: held.id, person_id: await person() } },
      created_at: Math.floor(NOW.getTime() / 1000) + 600,
    };
    const event = {
      ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
      payload: {
        payment_link: { entity: { id: held.link, reference_id: held.reference, ...paid } },
        payment: { entity: payment },
      },
    };
    const bindings = { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() };
    expect((await deliverRazorpay(event, { deps: fakeDependencies({ payments }), bindings })).status).toBe(200);
    expect(await rows("SELECT type, tier, status, window_start FROM appointments")).toEqual([
      { type: "service", tier: "own_patch", status: "scheduled", window_start: MORNING },
    ]);
    // Asked for again, it is the visit they have.
    expect(await answerTo()).toMatchObject({
      ...{ state: "not_booked", reason: "consultation_exists" },
      consultation: { date: "2026-09-23", starts_at: MORNING },
    });
    expect(await rows("SELECT kind FROM outbound_messages WHERE kind = 'consultation_exists'")).toHaveLength(1);
  });

  it("gives the same link back for the same time, and lets it go for another", async () => {
    const first = await answerTo();
    expect(await answerTo()).toMatchObject({ state: "to_pay", pay_url: first.pay_url, starts_at: MORNING });
    expect(payments.made.links).toHaveLength(1);

    const other = await answerTo({ starts_at: "2026-09-23T05:00:00.000Z" });
    expect(other.state).toBe("to_pay");
    expect(other.pay_url).not.toBe(first.pay_url);
    expect(payments.made.cancelledLinks).toHaveLength(1);
    expect(await rows("SELECT payment_link_url FROM slot_holds WHERE state = 'held'")).toEqual([
      { payment_link_url: other.pay_url },
    ]);
  });

  it("keeps the earlier link where Razorpay cannot say it is shut", async () => {
    const first = await answerTo();
    payments.cancelPaymentLink = () => Promise.reject(new Error("down"));
    payments.paymentLink = () => Promise.reject(new Error("down"));
    expect((await ask({ starts_at: "2026-09-23T05:00:00.000Z" })).status).toBe(503);
    expect(await rows("SELECT payment_link_url FROM slot_holds WHERE state = 'held'")).toEqual([
      { payment_link_url: first.pay_url },
    ]);
  });

  it.each([
    ["a first fit's", "type = 'first_fit', tier = 'standard'", "to_pay"],
    ["one paid a moment ago", "confirmed_at = created_at", "not_booked"],
    ["one still being made", "payment_link_url = NULL", "not_booked"],
    ["one of a window alone", "starts_at = NULL", "not_booked"],
  ])("takes no other link for its own: %s", async (_whose, as, state) => {
    await ask();
    await env.DB.prepare(`UPDATE slot_holds SET ${as}`).run();
    expect((await answerTo({ starts_at: "2026-09-23T06:30:00.000Z", window: "afternoon" })).state).toBe(state);
    expect(payments.made.cancelledLinks).toEqual([]);
  });

  it("makes another once the earlier one has closed", async () => {
    const first = await answerTo();
    await env.DB.prepare("UPDATE slot_holds SET expires_at = '2026-09-21T06:00:00.000Z'").run();
    const again = await answerTo();
    expect(again.state).toBe("to_pay");
    expect(again.pay_url).not.toBe(first.pay_url);
  });

  it("is not booked for a client we fitted, who books in the app", async () => {
    await ask();
    await env.DB.prepare("UPDATE slot_holds SET state = 'released'").run();
    await aVisit({ id: "fit-1", person_id: await person(), type: "first_fit", status: "completed" });
    expect(await answerTo()).toMatchObject({ state: "not_booked", reason: "book_in_app" });
    expect(payments.made.links).toHaveLength(1);
  });

  it("lets the slot go where Razorpay made no link, the lead kept", async () => {
    payments.createPaymentLink = () => Promise.reject(new Error("down"));
    expect((await ask()).status).toBe(503);
    expect(await rows("SELECT id FROM slot_holds WHERE state <> 'released'")).toEqual([]);
    expect(await rows("SELECT id FROM leads")).toHaveLength(1);
  });

  it("takes neither a discount code nor one visit with it", async () => {
    for (const extra of [{ one_visit: true }, { discount_code: "WEDDNG25" }]) {
      const answer = await ask(extra);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { fields: ["own_patch"] } });
    }
  });

  it("is sold only while clients book and pay for themselves", async () => {
    for (const settings of [{ selfServeBooking: false }, { selfServeConsultations: false }]) {
      const answer = await ask({}, settings);
      expect([answer.status, await rows("SELECT id FROM slot_holds")]).toEqual([422, []]);
      expect(await rows("SELECT id FROM consultation_requests")).toEqual([]);
    }
  });
});

describe("the days it is offered", () => {
  interface Day {
    readonly date: string;
    readonly price: number | null;
    readonly starts: readonly { readonly time: string; readonly open: boolean }[];
  }
  const daysOf = async (plan: string, settings: object = {}): Promise<readonly Day[]> => {
    const asked = `/api/availability/public?pincode=122018&plan=${plan}`;
    return (await (await request(site(settings, { payments }), asked)).json<{ days: Day[] }>()).days;
  };
  const openOn = (day: Day | undefined) => day?.starts.filter((start) => start.open).map((start) => start.time) ?? [];

  it("says what each costs to book, and nothing of the visits nothing is paid for", async () => {
    const days = await daysOf("own_patch");
    expect(days).toHaveLength(14);
    expect(new Set(days.map((day) => day.price))).toEqual(new Set([120_000]));
    expect(new Set((await daysOf("consultation")).map((day) => day.price))).toEqual(new Set([null]));
  });

  it("offers today only what its link can still be paid before", async () => {
    const [today] = await daysOf("own_patch");
    expect(today?.date).toBe("2026-09-21");
    const [first = ""] = openOn(today);
    const startsAt = new Date(`2026-09-21T${first}:00+05:30`).toISOString();
    expect(await answerTo({ date: "2026-09-21", window: "afternoon", starts_at: startsAt })).toMatchObject({
      state: "to_pay",
      starts_at: startsAt,
    });
  });

  it("offers no day while it cannot be paid for, and says no price", async () => {
    const days = await daysOf("own_patch", { selfServeBooking: false });
    expect(days.flatMap(openOn)).toEqual([]);
    expect(new Set(days.map((day) => day.price))).toEqual(new Set([null]));
  });
});
