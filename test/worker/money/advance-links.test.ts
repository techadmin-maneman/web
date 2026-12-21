// An advance on the fit (src/domain/money/advance-links.ts, docs/decisions/0429-an-advance-on-the-fit.md): a share of
// the recommended hair system's fit price, worked out on the server, sent by ops from the console or by a technician
// from their own visit, one at a time, and recorded once Razorpay says it is paid.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { PAYMENT_LINKS } from "../../../src/policy/pay-by-link.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { aPackage } from "../fixtures/index.ts";
import { captureLogs, deliverRazorpay, markDatabase, NOW } from "../helpers.ts";
import { JOB, PERSON, SAMEER, working, type Working } from "../job-fixtures.ts";

let job: Working;
let payments: StubPayments;

interface Sent {
  readonly outcome: string;
  readonly amount: number | null;
}

const fromConsole = (body?: unknown) => job.opsPost(`/api/clients/${PERSON}/advance-link`, body);
const fromVisit = (body?: unknown, event = "advance-1") => job.post(`/api/tech/jobs/${JOB}/advance-link`, body, event);

const advances = () =>
  env.DB.prepare(
    "SELECT id, appointment_id, tier, price, share_percent, amount, amount_ex_gst, razorpay_link_id FROM advance_links ORDER BY created_at",
  ).all<{
    id: string;
    appointment_id: string | null;
    tier: string;
    price: number;
    share_percent: number;
    amount: number;
    amount_ex_gst: number;
    razorpay_link_id: string | null;
  }>();

/** Razorpay's word that an advance's link was paid. */
const linkPaid = (link: { id: string; reference_id: string }, amount: number) => ({
  entity: "event",
  event: "payment_link.paid",
  contains: ["payment_link", "order", "payment"],
  payload: {
    payment_link: { entity: { ...link, status: "paid", amount, amount_paid: amount } },
    payment: {
      entity: {
        id: "pay_advance_1",
        entity: "payment",
        amount,
        currency: "INR",
        status: "captured",
        order_id: "order_advance_1",
        method: "upi",
        contact: "+919810000001",
        notes: [],
        created_at: 1790067435,
      },
    },
  },
});

/** The client's profile, recommending `product`. */
const recommends = (product: string) =>
  env.DB.prepare(
    `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
       grey_percent, density_percent)
     VALUES ('hp-advance', ?1, 'ops@localhost', ?2, ?3, 8, 10, '1B', 0, 100)`,
  )
    .bind(PERSON, NOW.toISOString(), product)
    .run();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
  job = await working("consultation", { payments });
  // Rs. 45,000 the fit, with GST.
  await aPackage({ code: "natural", name: "Mane Man Natural", firstFit: 3_813_559, gstPercent: 18 });
});

describe("an advance link", () => {
  it("asks the share in Settings of the recommended fit's price today, whatever amount the request names", async () => {
    await recommends("natural");
    const answer = await fromConsole({ amount: 100 });
    expect(answer.status).toBe(200);
    const sent = await answer.json<Sent>();
    const [advance] = (await advances()).results;
    expect(advance?.share_percent).toBe(20);
    expect(sent).toEqual({ outcome: "sent", amount: advance?.amount });
    expect(advance?.amount).toBe(Math.round(((advance?.price ?? 0) * 20) / 10_000) * 100);
    expect(advance?.amount).toBeGreaterThan(100);
    expect(advance?.amount_ex_gst).toBe(Math.round(((advance?.amount ?? 0) * 100) / 118));
    expect(advance?.appointment_id).toBeNull();
    expect(payments.made.links.map((link) => link.amount)).toEqual([advance?.amount]);
    const message = await env.DB.prepare(
      "SELECT kind FROM outbound_messages WHERE person_id = ?1 AND kind = 'advance_link'",
    )
      .bind(PERSON)
      .first<string>("kind");
    expect(message).toBe("advance_link");
  });

  it("follows the share ops set", async () => {
    await recommends("natural");
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('payment_links', ?1, 'ops@localhost', ?2)",
    )
      .bind(JSON.stringify({ ...PAYMENT_LINKS, advance_percent: 30 }), NOW.toISOString())
      .run();
    const sent = await (await fromConsole()).json<Sent>();
    const [advance] = (await advances()).results;
    expect(advance?.share_percent).toBe(30);
    expect(sent.amount).toBe(Math.round(((advance?.price ?? 0) * 30) / 10_000) * 100);
  });

  it("is sent by the technician from their own visit alone, an amount in the request not read", async () => {
    await recommends("natural");
    const answer = await fromVisit({ amount: 100 });
    expect(answer.status).toBe(200);
    const [advance] = (await advances()).results;
    expect(advance?.appointment_id).toBe(JOB);
    expect((await answer.json<Sent>()).amount).toBe(advance?.amount);

    await env.DB.prepare("UPDATE advance_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(JOB, SAMEER).run();
    expect((await fromVisit(undefined, "advance-2")).status).toBe(404);
    expect((await advances()).results).toHaveLength(1);
  });

  it("is not sent for a client with no hair system recommended", async () => {
    expect(await (await fromConsole()).json<Sent>()).toEqual({ outcome: "no_system", amount: null });
    expect(payments.made.links).toEqual([]);
  });

  it("is sent one at a time: not while one is open, again once it has closed", async () => {
    await recommends("natural");
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
    expect(await (await fromConsole()).json<Sent>()).toEqual({ outcome: "open", amount: null });

    await env.DB.prepare("UPDATE advance_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
    const made = (await advances()).results;
    expect(made).toHaveLength(2);
    expect(new Set(made.map((advance) => advance.razorpay_link_id)).size).toBe(2);
  });

  it("refused by Razorpay, may be sent again at once", async () => {
    await recommends("natural");
    const make = payments.createPaymentLink.bind(payments);
    Object.assign(payments, { createPaymentLink: () => Promise.reject(new Error("amount exceeds maximum")) });
    expect((await fromConsole()).status).toBe(503);
    Object.assign(payments, { createPaymentLink: make });
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
  });

  it("paid, is the client's payment of kind advance, once however often Razorpay says so, and holds the next", async () => {
    await recommends("natural");
    await fromConsole();
    const [advance] = (await advances()).results;
    const event = linkPaid(
      { id: advance?.razorpay_link_id ?? "", reference_id: advance?.id ?? "" },
      advance?.amount ?? 0,
    );
    expect((await deliverRazorpay(event)).status).toBe(200);
    expect((await deliverRazorpay(event)).status).toBe(200);
    const paid = await env.DB.prepare(
      "SELECT kind, advance_link_id, person_id, amount, amount_ex_gst, gst_percent FROM payments",
    ).all();
    expect(paid.results).toEqual([
      {
        kind: "advance",
        advance_link_id: advance?.id,
        person_id: PERSON,
        amount: advance?.amount,
        amount_ex_gst: advance?.amount_ex_gst,
        gst_percent: 18,
      },
    ]);
    await env.DB.prepare("UPDATE advance_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("open");

    // Taken off a fit, it holds the next until that fit is done.
    await env.DB.prepare("UPDATE advance_links SET fit_id = ?1").bind(JOB).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("open");
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
  });
});
