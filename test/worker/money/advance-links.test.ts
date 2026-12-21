// An advance on the fit (src/domain/money/advance-links.ts, docs/decisions/0432-an-advance-on-the-fit.md): a share of
// the recommended hair system's fit price, worked out on the server, sent by ops from the console or by a technician
// from their own visit, one at a time, and recorded once Razorpay says it is paid.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { PAYMENT_LINKS } from "../../../src/policy/pay-by-link.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { aHold, anAdvance, aPackage } from "../fixtures/index.ts";
import { appFor, captureLogs, deliverRazorpay, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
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
    "SELECT id, appointment_id, tier, price, share_percent, amount, amount_ex_gst, razorpay_link_id, refused_at FROM advance_links ORDER BY created_at",
  ).all<{
    id: string;
    appointment_id: string | null;
    tier: string;
    price: number;
    share_percent: number;
    amount: number;
    amount_ex_gst: number;
    razorpay_link_id: string | null;
    refused_at: string | null;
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
  // A technician sends it from a demo closed as done.
  await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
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
    const status = (to: string) =>
      env.DB.prepare("UPDATE appointments SET status = ?2 WHERE id = ?1").bind(JOB, to).run();
    await status("in_progress");
    expect((await fromVisit(undefined, "advance-3")).status).toBe(404);
    await status("completed");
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

  it("refused by Razorpay, is marked so and may be sent again at once", async () => {
    await recommends("natural");
    const make = payments.createPaymentLink.bind(payments);
    const refusal = new ProviderError(400, "BAD_REQUEST_ERROR", "amount exceeds maximum");
    Object.assign(payments, { createPaymentLink: () => Promise.reject(refusal) });
    expect((await fromConsole()).status).toBe(503);
    expect((await advances()).results.map((advance) => advance.refused_at)).toEqual([NOW.toISOString()]);
    Object.assign(payments, { createPaymentLink: make });
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
    expect((await advances()).results).toHaveLength(2);
  });

  it("unanswered by Razorpay, stays open, and the next send keeps the link it made rather than make a second", async () => {
    await recommends("natural");
    const make = payments.createPaymentLink.bind(payments);
    Object.assign(payments, {
      createPaymentLink: async (link: Parameters<typeof make>[0]) => {
        await make(link);
        throw new Error("The operation was aborted due to timeout");
      },
    });
    expect((await fromConsole()).status).toBe(503);
    const [unanswered] = (await advances()).results;
    expect(unanswered).toMatchObject({ refused_at: null, razorpay_link_id: null });
    Object.assign(payments, { createPaymentLink: make });

    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
    const kept = (await advances()).results;
    expect(kept).toHaveLength(1);
    expect(kept[0]?.razorpay_link_id).toMatch(/^plink_stub_/);
    expect(payments.made.links).toHaveLength(1);
    expect(await (await fromConsole()).json<Sent>()).toEqual({ outcome: "open", amount: null });
  });

  it("unanswered by Razorpay, is asked again and texted once when two send it at once", async () => {
    await recommends("natural");
    const make = payments.createPaymentLink.bind(payments);
    Object.assign(payments, { createPaymentLink: () => Promise.reject(new Error("The operation was aborted")) });
    expect((await fromConsole()).status).toBe(503);
    let asks = 0;
    Object.assign(payments, {
      createPaymentLink: (link: Parameters<typeof make>[0]) => {
        asks += 1;
        return make(link);
      },
    });

    const outcomes = await Promise.all([fromConsole(), fromConsole()].map(async (sent) => (await sent).json<Sent>()));
    expect(outcomes.map((sent) => sent.outcome).sort()).toEqual(["open", "sent"]);
    expect(asks).toBe(1);
    const texted = await env.DB.prepare("SELECT COUNT(*) AS n FROM pay_links WHERE subject_kind = 'advance'").first();
    expect(texted).toEqual({ n: 1 });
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
    await env.DB.prepare("UPDATE appointments SET status = 'scheduled' WHERE id = ?1").bind(JOB).run();
    await env.DB.prepare("UPDATE advance_links SET fit_id = ?1").bind(JOB).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("open");
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
  });

  // Razorpay sends payment.captured and payment_link.paid apart, in either order: the link's notes on the payment keep
  // it an advance from the first, so the Books sync never takes it for a visit's in between.
  it("is kind advance from the payment's own capture, heard before the link's paid event", async () => {
    await recommends("natural");
    await fromConsole();
    const [advance] = (await advances()).results;
    const paid = linkPaid(
      { id: advance?.razorpay_link_id ?? "", reference_id: advance?.id ?? "" },
      advance?.amount ?? 0,
    );
    const payment = { ...paid.payload.payment.entity, notes: { advance_link_id: advance?.id, person_id: PERSON } };
    const captured = {
      entity: "event",
      event: "payment.captured",
      contains: ["payment"],
      payload: { payment: { entity: payment } },
    };
    expect((await deliverRazorpay(captured)).status).toBe(200);
    const kept = () => env.DB.prepare("SELECT kind, advance_link_id FROM payments").all();
    expect((await kept()).results).toEqual([{ kind: "advance", advance_link_id: advance?.id }]);
    // The link is paid by its capture alone, so a link whose paid event never comes is not offered again.
    const link = await env.DB.prepare("SELECT razorpay_payment_id, paid_at FROM advance_links").first();
    expect(link).toEqual({ razorpay_payment_id: "pay_advance_1", paid_at: NOW.toISOString() });
    await env.DB.prepare("UPDATE advance_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("open");
    expect((await deliverRazorpay(paid)).status).toBe(200);
    expect((await kept()).results).toEqual([{ kind: "advance", advance_link_id: advance?.id }]);
  });

  it("keeps a payment whose notes name another client's advance link a visit's", async () => {
    await recommends("natural");
    await fromConsole();
    const [advance] = (await advances()).results;
    const paid = linkPaid({ id: "plink_other", reference_id: "other" }, 100_000);
    const notes = { advance_link_id: advance?.id, person_id: "99999999-9999-4999-8999-999999999999" };
    const payment = { ...paid.payload.payment.entity, contact: "+919810000099", notes };
    const captured = {
      entity: "event",
      event: "payment.captured",
      contains: ["payment"],
      payload: { payment: { entity: payment } },
    };
    expect((await deliverRazorpay(captured)).status).toBe(200);
    const kept = await env.DB.prepare("SELECT kind, advance_link_id FROM payments").all();
    expect(kept.results).toEqual([{ kind: "visit", advance_link_id: null }]);
  });

  // A client writes a Checkout payment's notes: naming their own advance there must not make a visit's payment the
  // advance, nor the advance paid.
  it("keeps the client's own Checkout payment naming their advance a visit's, and the advance unpaid", async () => {
    await recommends("natural");
    await fromConsole();
    const [advance] = (await advances()).results;
    const amount = advance?.amount ?? 0;
    await aHold({ person_id: PERSON, technician_id: SAMEER, razorpay_order_id: "order_hold_1", amount });
    const notes = { advance_link_id: advance?.id, person_id: PERSON };
    const paid = linkPaid({ id: "plink_other", reference_id: "other" }, amount).payload.payment.entity;
    const captured = (payment: object) => ({
      entity: "event",
      event: "payment.captured",
      contains: ["payment"],
      payload: { payment: { entity: { ...paid, notes, ...payment } } },
    });
    // On one of our orders, and with no order for another amount.
    await deliverRazorpay(captured({ id: "pay_checkout_1", order_id: "order_hold_1" }));
    await deliverRazorpay(captured({ id: "pay_checkout_2", order_id: undefined, amount: amount + 100 }));
    const kept = await env.DB.prepare("SELECT kind, advance_link_id FROM payments ORDER BY razorpay_payment_id").all();
    expect(kept.results).toEqual([
      { kind: "visit", advance_link_id: null },
      { kind: "visit", advance_link_id: null },
    ]);
    const link = await env.DB.prepare("SELECT razorpay_payment_id, paid_at FROM advance_links").first();
    expect(link).toEqual({ razorpay_payment_id: null, paid_at: null });
  });

  it("counts only the payment its link was paid by", async () => {
    await recommends("natural");
    await anAdvance({ person_id: PERSON, razorpay_payment_id: "pay_link" }, { razorpay_payment_id: "pay_noted" });
    await env.DB.prepare("UPDATE advance_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    expect((await (await fromConsole()).json<Sent>()).outcome).toBe("sent");
  });
});

interface Record {
  advance: { state: string; hair_system: string | null; amount: number | null; price: number | null } | null;
  payment_links: {
    purpose: string;
    product: string;
    amount: number;
    reference: string | null;
    short_url: string | null;
    state: string;
  }[];
  payments: { kind: string; purpose?: string; hair_system?: string | null; amount: number }[];
}

interface Owed {
  purpose: string;
  visit_id: string | null;
  amount: number;
  product: string;
  url: string | null;
}

const record = async () => (await job.opsGet(`/api/clients/${PERSON}`)).json<Record>();

async function owed(): Promise<Owed[]> {
  const cookie = `mm_app=${await openSession(env.DB, { kind: "client", subjectId: PERSON, deviceLabel: null, now: NOW })}`;
  const answer = await request(appFor("local", fakeDependencies(), {}, "client"), "/api/payments", {
    headers: { Cookie: cookie },
  });
  expect(answer.status).toBe(200);
  return (await answer.json<{ owed: Owed[] }>()).owed;
}

describe("an advance as ops and the client read it", () => {
  it("is offered on the record for the share of the recommended fit's price, or says why not", async () => {
    expect((await record()).advance).toEqual({
      state: "no_system",
      hair_system: null,
      price: null,
      share_percent: null,
      amount: null,
      hours: null,
    });
    await recommends("natural");
    const { advance } = await record();
    expect(advance).toEqual({
      state: "ready",
      hair_system: "Mane Man Natural",
      price: advance?.price,
      share_percent: 20,
      amount: Math.round(((advance?.price ?? 0) * 20) / 10_000) * 100,
      hours: PAYMENT_LINKS.advance_hours,
    });
    expect(advance?.price).toBeGreaterThan(0);

    await fromConsole();
    expect((await record()).advance).toBeNull();
  });

  it("sent, is a Payment link and owed on To pay until it closes, then lapsed and no longer owed", async () => {
    await recommends("natural");
    const { amount } = await (await fromConsole()).json<Sent>();
    const [link] = (await record()).payment_links;
    expect(link).toMatchObject({
      purpose: "advance",
      product: "Mane Man Natural",
      amount,
      reference: null,
      state: "open",
    });
    expect(await owed()).toEqual([
      {
        purpose: "advance",
        visit_id: null,
        date: "2026-09-21",
        amount,
        product: "Mane Man Natural",
        url: link?.short_url,
      },
    ]);

    await env.DB.prepare("UPDATE advance_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    expect((await record()).payment_links[0]?.state).toBe("lapsed");
    expect(await owed()).toEqual([]);
  });

  it("paid, shows its payment's reference and is an entry naming its hair system, owed no longer", async () => {
    await recommends("natural");
    await fromConsole();
    const [advance] = (await advances()).results;
    await deliverRazorpay(
      linkPaid({ id: advance?.razorpay_link_id ?? "", reference_id: advance?.id ?? "" }, advance?.amount ?? 0),
    );
    const reference = await env.DB.prepare("SELECT reference FROM payments").first<string>("reference");
    const { payment_links, payments: entries } = await record();
    expect(payment_links[0]).toMatchObject({ purpose: "advance", state: "paid", reference });
    expect(reference).not.toBeNull();
    expect(entries.filter((entry) => entry.kind === "payment")).toMatchObject([
      { purpose: "advance", hair_system: "Mane Man Natural", amount: advance?.amount },
    ]);
    expect(await owed()).toEqual([]);
  });
});

interface Card {
  advance: { state: string; amount: number | null; hours: number | null; url: string | null } | null;
}

const card = async () => (await job.get(`/api/tech/jobs/${JOB}`)).json<Card>();
const resend = () => job.post(`/api/tech/jobs/${JOB}/advance-link/resend`, undefined, "advance-resend");
const texted = () =>
  env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE person_id = ?1 AND kind = 'advance_link'")
    .bind(PERSON)
    .first<number>("n");

describe("an advance on a demo's close", () => {
  it("says what one would ask for, or that no hair system is recommended", async () => {
    expect((await card()).advance).toMatchObject({ state: "no_system", amount: null });
    await recommends("natural");
    const { advance } = await card();
    expect(advance).toMatchObject({ state: "not_sent", hours: PAYMENT_LINKS.advance_hours, url: null });
    expect(advance?.amount).toBe((await (await fromVisit()).json<Sent>()).amount);
  });

  it("names no hair system, price or share for a demo not yet unlocked", async () => {
    await recommends("natural");
    const later = new Date(NOW.getTime() + 3 * 86_400_000).toISOString();
    await env.DB.prepare("UPDATE appointments SET window_start = ?1 WHERE id = ?2").bind(later, JOB).run();
    expect((await card()).advance ?? null).toBeNull();
  });

  it("sent, shows its link and texts it again three times a day at most", async () => {
    await recommends("natural");
    await fromVisit();
    const { advance } = await card();
    expect(advance?.state).toBe("sent");
    const url = await env.DB.prepare("SELECT short_url FROM advance_links").first<string>("short_url");
    expect(advance?.url).toBe(url);
    expect(url).not.toBeNull();
    for (let time = 0; time < 3; time += 1) {
      expect(await (await resend()).json()).toEqual({ outcome: "resent" });
    }
    expect(await texted()).toBe(4);
    expect((await resend()).status).toBe(429);
  });

  it("closed unpaid, may be sent anew and is not texted again", async () => {
    await recommends("natural");
    await fromVisit();
    await env.DB.prepare("UPDATE advance_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    expect((await card()).advance?.state).toBe("closed");
    expect(await (await resend()).json()).toEqual({ outcome: "not_open" });
    expect(await texted()).toBe(1);
  });

  it("paid, says so", async () => {
    await recommends("natural");
    await fromVisit();
    const [advance] = (await advances()).results;
    await deliverRazorpay(
      linkPaid({ id: advance?.razorpay_link_id ?? "", reference_id: advance?.id ?? "" }, advance?.amount ?? 0),
    );
    expect((await card()).advance).toMatchObject({ state: "paid", amount: advance?.amount, url: null });
  });

  it("is texted again from the technician's own visit alone", async () => {
    await recommends("natural");
    await fromVisit();
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(JOB, SAMEER).run();
    expect((await resend()).status).toBe(404);
    expect(await texted()).toBe(1);
  });
});
