// An add-on the technician added at a visit under way, as the client agrees to it in their app
// (src/domain/money/add-on-links.ts, src/routes/client/add-ons.ts, docs/decisions/0431-add-ons.md): what Home asks, the
// agreement written with the add-on's own payment link beside the visit's, the link asked of Razorpay at once or by the
// cron, and the agreements refused. Run with two add-ons, dye and Scalp care.
// NOW is Monday 21 September 2026, 12 noon in India. Every name, number and price here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { agreeToAddOn } from "../../../src/domain/money/add-on-links.ts";
import { paymentLinksOf } from "../../../src/domain/money/client-billing.ts";
import { owedPayments } from "../../../src/domain/money/one-visit-money.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { paidFor } from "../../../src/domain/visits/visit-paid.ts";
import { sendUnsentLinks } from "../../../src/domain/money/payment-links.ts";
import { unpaidLinks } from "../../../src/domain/money/payment-ledger.ts";
import { erasureBlockers } from "../../../src/domain/privacy/erasure.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { aHold, aPaymentLink } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, LOCAL_SETTINGS, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, JOB, PERSON, SAMEER, working, type Working } from "../job-fixtures.ts";
import { openClientSession } from "../referrals/referral-grants-fixtures.ts";
import { addOnLinkPaid, addOnsSet, DYE, SCALP } from "./add-on-fixtures.ts";

let job: Working;
let payments: StubPayments;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
});

/** Imran's service visit under way, the two add-ons on sale, and those named added by him. */
async function theVisit(...added: string[]) {
  job = await working("service", { payments });
  await env.DB.prepare("UPDATE appointments SET tier = 'standard' WHERE id = ?1").bind(JOB).run();
  await addOnsSet(NOW);
  await job.workTo("checklist");
  for (const code of added) {
    expect((await job.post(`/api/tech/jobs/${JOB}/add-ons`, { code }, `event-add-${code}`)).status).toBe(201);
  }
}

interface Asked {
  code: string;
  agreed: boolean;
  payment: string | null;
  url: string | null;
}

/** The client's own app: what Home asks, and their agreement. */
async function theirApp() {
  const app = appFor("local", fakeDependencies({ payments }), {}, "client");
  const headers = { Cookie: `mm_app=${await openClientSession(PERSON)}`, Origin: "https://maneman.test" };
  return {
    asked: async () =>
      (await (await request(app, "/api/me", { headers })).json<{ add_ons_asked: Asked[] }>()).add_ons_asked,
    agree: (code: string, price: number, visit = JOB) =>
      request(app, `/api/me/add-ons/${visit}/${code}/agree?price=${String(price)}`, { method: "POST", headers }),
  };
}

const links = () =>
  env.DB.prepare("SELECT add_on, amount, razorpay_link_id FROM payment_links ORDER BY add_on")
    .all<{ add_on: string | null; amount: number; razorpay_link_id: string | null }>()
    .then(({ results }) => results);
const agreedAt = (code: string) =>
  env.DB.prepare("SELECT agreed_at FROM appointment_add_ons WHERE appointment_id = ?1 AND add_on = ?2")
    .bind(JOB, code)
    .first<string | null>("agreed_at");
const technicianSees = async () =>
  (
    await (
      await job.get(`/api/tech/jobs/${JOB}/add-ons`)
    ).json<{
      added: { code: string; agreed: boolean; link: { sent: boolean; paid: boolean } | null }[];
    }>()
  ).added;

const linkDeps = () => ({
  ...fakeDependencies({ payments }),
  ...{ log: createLogger(), messagingSettings: LOCAL_SETTINGS.messaging, sendNow: () => Promise.resolve() },
});

describe("what Home asks", () => {
  it("is each add-on added at the visit, at its price and length, in the order ops added them", async () => {
    await theVisit(SCALP.code, DYE.code);
    const app = await theirApp();
    const waiting = { appointment_id: JOB, agreed: false, payment: null, url: null };
    expect(await app.asked()).toEqual([
      { ...waiting, code: DYE.code, name: DYE.name, minutes: 30, price: DYE.price.amount },
      { ...waiting, code: SCALP.code, name: SCALP.name, minutes: 20, price: SCALP.price.amount },
    ]);
  });

  it("is nothing where none was added, nor once the visit is closed", async () => {
    await theVisit();
    const app = await theirApp();
    expect(await app.asked()).toEqual([]);
    await job.post(`/api/tech/jobs/${JOB}/add-ons`, { code: DYE.code }, "event-add-dye");
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect(await app.asked()).toEqual([]);
  });
});

describe("the client's agreement", () => {
  it("writes the add-on's own link, asks Razorpay for it at once, and leaves the other waiting", async () => {
    await theVisit(DYE.code, SCALP.code);
    const app = await theirApp();
    expect((await app.agree(DYE.code, DYE.price.amount)).status).toBe(204);
    expect(await links()).toMatchObject([{ add_on: DYE.code, amount: DYE.price.amount }]);
    expect(payments.made.links).toHaveLength(1);
    expect(payments.made.links[0]).toMatchObject({
      amount: DYE.price.amount,
      description: "Mane Man · dye at the visit of Mon 21 Sep",
    });
    const [dye, scalp] = await app.asked();
    expect(dye).toMatchObject({ code: DYE.code, agreed: true, payment: "to_pay" });
    expect(dye?.url).not.toBeNull();
    expect(scalp).toMatchObject({ code: SCALP.code, agreed: false, payment: null });
    expect(await technicianSees()).toMatchObject([
      { code: DYE.code, agreed: true, link: { sent: true, paid: false } },
      { code: SCALP.code, agreed: false, link: null },
    ]);
  });

  it("gives each add-on a link of its own, none of them the visit's", async () => {
    await theVisit(DYE.code, SCALP.code);
    const app = await theirApp();
    await app.agree(DYE.code, DYE.price.amount);
    await app.agree(SCALP.code, SCALP.price.amount);
    expect(await links()).toMatchObject([
      { add_on: DYE.code, amount: DYE.price.amount },
      { add_on: SCALP.code, amount: SCALP.price.amount },
    ]);
    expect(payments.made.links.map((made) => made.description)).toEqual([
      "Mane Man · dye at the visit of Mon 21 Sep",
      "Mane Man · scalp care at the visit of Mon 21 Sep",
    ]);
  });

  it("stands as the first when pressed again, with one link", async () => {
    await theVisit(DYE.code);
    const app = await theirApp();
    await app.agree(DYE.code, DYE.price.amount);
    const first = await agreedAt(DYE.code);
    expect((await app.agree(DYE.code, DYE.price.amount)).status).toBe(204);
    expect(await agreedAt(DYE.code)).toBe(first);
    expect(await links()).toHaveLength(1);
    expect(payments.made.links).toHaveLength(1);
  });

  it("is agreed with no link where a credit pays for the visit", async () => {
    await theVisit();
    await aHold({ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, use_credit: 1 });
    await job.post(`/api/tech/jobs/${JOB}/add-ons`, { code: DYE.code }, "event-add-dye");
    const app = await theirApp();
    expect((await app.agree(DYE.code, 0)).status).toBe(204);
    expect(await links()).toEqual([]);
    expect(payments.made.links).toEqual([]);
    expect(await app.asked()).toMatchObject([{ code: DYE.code, agreed: true, payment: "free", url: null }]);
  });

  it("is refused at another price, an add-on not added, a visit not theirs or closed, and writes nothing", async () => {
    await theVisit(DYE.code);
    const app = await theirApp();
    expect((await app.agree(DYE.code, DYE.price.amount - 100)).status).toBe(404);
    expect((await app.agree(SCALP.code, SCALP.price.amount)).status).toBe(404);
    const another = "33333333-3333-4333-8333-333333333333";
    expect((await app.agree(DYE.code, DYE.price.amount, another)).status).toBe(404);
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect((await app.agree(DYE.code, DYE.price.amount)).status).toBe(404);
    expect(await agreedAt(DYE.code)).toBeNull();
    expect(await links()).toEqual([]);
  });

  it("is refused for an add-on taken off", async () => {
    await theVisit(DYE.code);
    await env.DB.prepare("UPDATE appointment_add_ons SET removed_at = ?2 WHERE appointment_id = ?1")
      .bind(JOB, NOW.toISOString())
      .run();
    expect((await (await theirApp()).agree(DYE.code, DYE.price.amount)).status).toBe(404);
    expect(await links()).toEqual([]);
  });

  it("is refused once the technician has sent the close, before the visit is marked done", async () => {
    await theVisit(DYE.code);
    await env.DB.prepare(
      `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
         superseded, updated_at) VALUES ('close-1', ?1, 'close-1', ?2, 'outcome', '{}', ?3, ?3, 0, ?3)`,
    )
      .bind(JOB, IMRAN, NOW.toISOString())
      .run();
    expect((await (await theirApp()).agree(DYE.code, DYE.price.amount)).status).toBe(404);
  });
});

describe("its link at Razorpay", () => {
  it("is asked for by the cron where nothing was asked after the agreement, naming the add-on", async () => {
    await theVisit(DYE.code);
    expect(
      await agreeToAddOn(env.DB, {
        personId: PERSON,
        appointmentId: JOB,
        code: DYE.code,
        price: DYE.price.amount,
        now: NOW,
      }),
    ).toMatchObject({ linked: true });
    expect(await sendUnsentLinks(env.DB, linkDeps(), NOW, createCallBudget(10))).toBe(1);
    expect(payments.made.links).toMatchObject([
      {
        amount: DYE.price.amount,
        description: "Mane Man · dye at the visit of Mon 21 Sep",
        notes: { appointment_id: JOB, person_id: PERSON },
      },
    ]);
    const [link] = await links();
    expect(link?.add_on).toBe(DYE.code);
    expect(link?.razorpay_link_id).not.toBeNull();
  });
});

describe("its link texted again by the technician", () => {
  const resend = (code: string, n: number) =>
    job.post(`/api/tech/jobs/${JOB}/add-ons/${code}/payment-link/resend`, undefined, `resend-${code}-${String(n)}`);

  it("texts that add-on's link three times a day at most, each link of the visit counted apart", async () => {
    await theVisit(DYE.code, SCALP.code);
    await aPaymentLink({ appointment_id: JOB, razorpay_link_id: "plink_own" });
    const app = await theirApp();
    await app.agree(DYE.code, DYE.price.amount);
    await app.agree(SCALP.code, SCALP.price.amount);
    for (const n of [1, 2, 3]) {
      const answer = await resend(DYE.code, n);
      expect(answer.status).toBe(200);
      expect(["resent", "sent", "not_texted"]).toContain((await answer.json<{ outcome: string }>()).outcome);
    }
    expect((await resend(DYE.code, 4)).status).toBe(429);
    expect((await resend(SCALP.code, 1)).status).toBe(200);
    expect((await job.post(`/api/tech/jobs/${JOB}/payment-link/resend`, undefined, "resend-own")).status).toBe(200);
  });

  it("goes on WhatsApp, never Razorpay's text, where the visit was booked in the app", async () => {
    await theVisit(DYE.code);
    await aHold({ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, booked_from: "app" });
    await (await theirApp()).agree(DYE.code, DYE.price.amount);
    expect((await resend(DYE.code, 1)).status).toBe(200);
    expect(payments.made.resent).toEqual([]);
  });

  it("is nothing for an add-on with no link yet, nor on another technician's visit", async () => {
    await theVisit(DYE.code, SCALP.code);
    await (await theirApp()).agree(DYE.code, DYE.price.amount);
    expect((await resend(SCALP.code, 1)).status).toBe(404);
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(JOB, SAMEER).run();
    expect((await resend(DYE.code, 1)).status).toBe(404);
  });

  it("says a paid link is paid, and sends nothing", async () => {
    await theVisit(DYE.code);
    await (await theirApp()).agree(DYE.code, DYE.price.amount);
    await addOnLinkPaid(payments, { visit: JOB, code: DYE.code, payment: "pay_dye_1" });
    const before = payments.made.links.length;
    expect(await (await resend(DYE.code, 1)).json()).toEqual({ outcome: "paid" });
    expect(payments.made.links).toHaveLength(before);
    const notSent = await env.DB.prepare(
      "SELECT subject_kind, subject_id FROM audit_log WHERE action = 'payment.link_not_sent'",
    ).all();
    expect(notSent.results).toEqual([{ subject_kind: "appointment", subject_id: JOB }]);
  });
});

describe("its link paid", () => {
  it("marks that link alone paid, leaves the visit's own link standing, and queues no receipt of the visit's", async () => {
    await theVisit(DYE.code, SCALP.code);
    await aPaymentLink({ appointment_id: JOB });
    const app = await theirApp();
    await app.agree(DYE.code, DYE.price.amount);
    await app.agree(SCALP.code, SCALP.price.amount);
    expect((await addOnLinkPaid(payments, { visit: JOB, code: DYE.code, payment: "pay_dye_1" })).status).toBe(200);
    const { results } = await env.DB.prepare(
      "SELECT add_on, razorpay_payment_id, paid_at IS NOT NULL AS paid, cancelled_at FROM payment_links ORDER BY add_on",
    ).all();
    expect(results).toEqual([
      { add_on: null, razorpay_payment_id: null, paid: 0, cancelled_at: null },
      { add_on: DYE.code, razorpay_payment_id: "pay_dye_1", paid: 1, cancelled_at: null },
      { add_on: SCALP.code, razorpay_payment_id: null, paid: 0, cancelled_at: null },
    ]);
    expect(payments.made.cancelledLinks).toEqual([]);
    const receipts = await env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages WHERE kind = 'link_paid'").first(
      "n",
    );
    expect(receipts).toBe(0);
    expect(await technicianSees()).toMatchObject([
      { code: DYE.code, link: { paid: true } },
      { code: SCALP.code, link: { paid: false } },
    ]);
  });

  it("gives its payment that link's reference, though another link of the visit asks the same amount", async () => {
    await theVisit(DYE.code, SCALP.code);
    const app = await theirApp();
    await app.agree(DYE.code, DYE.price.amount);
    await app.agree(SCALP.code, SCALP.price.amount);
    await env.DB.prepare("UPDATE payment_links SET amount = ?1 WHERE add_on = ?2")
      .bind(DYE.price.amount, SCALP.code)
      .run();
    expect((await addOnLinkPaid(payments, { visit: JOB, code: SCALP.code, payment: "pay_scalp_1" })).status).toBe(200);
    const reference = (id: string) =>
      env.DB.prepare("SELECT reference FROM payments WHERE razorpay_payment_id = ?1").bind(id).first("reference");
    const scalpLink = await env.DB.prepare("SELECT reference FROM payment_links WHERE add_on = ?1")
      .bind(SCALP.code)
      .first("reference");
    expect(await reference("pay_scalp_1")).toBe(scalpLink);
  });

  it("is not the visit's own payment: the visit reads as unpaid, and its payment as the add-on's alone", async () => {
    await theVisit(DYE.code);
    await (await theirApp()).agree(DYE.code, DYE.price.amount);
    expect((await addOnLinkPaid(payments, { visit: JOB, code: DYE.code, payment: "pay_dye_2" })).status).toBe(200);
    const recorded = await env.DB.prepare("SELECT kind FROM payments WHERE razorpay_payment_id = 'pay_dye_2'").first();
    expect(recorded).toEqual({ kind: "visit" });
    expect(await paidFor(env.DB, JOB)).toBeNull();
  });
});

describe("its link unpaid", () => {
  const owedTasks = async () =>
    (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks
      .filter((task) => task.group === "payment_owed")
      .map((task) => (task.facts as { product: string }).product);
  const owedInTheApp = async () => (await owedPayments(env.DB, PERSON, NOW)).map((owed) => owed.product);

  it("waits on Home while the visit is under way, then is owed by the add-on's name beside the visit's own", async () => {
    await theVisit(DYE.code);
    await aPaymentLink({ appointment_id: JOB, tier: "standard" });
    await (await theirApp()).agree(DYE.code, DYE.price.amount);
    const own = (await owedInTheApp())[0];
    expect(await owedInTheApp()).toEqual([own]);
    expect(await owedTasks()).toHaveLength(1);
    expect((await paymentLinksOf(env.DB, PERSON, NOW)).map((link) => link.product)).toContain(DYE.name);

    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect(await owedInTheApp()).toEqual([own, DYE.name]);
    const owedDye = (await owedPayments(env.DB, PERSON, NOW)).find((owed) => owed.product === DYE.name);
    expect(owedDye?.visit_id).toBe(JOB);
    expect(await owedTasks()).toEqual(expect.arrayContaining([DYE.name]));
    expect(await owedTasks()).toHaveLength(2);
  });

  it("holds up the client's erasure, and is on ops' unpaid list in the visit's city alone", async () => {
    await theVisit(DYE.code);
    await (await theirApp()).agree(DYE.code, DYE.price.amount);
    const dye = await env.DB.prepare("SELECT id FROM payment_links WHERE add_on = ?1")
      .bind(DYE.code)
      .first<string>("id");

    expect((await erasureBlockers(env.DB, PERSON, NOW)).links.map((link) => link.id)).toEqual([dye]);
    const listed = async (city: string) =>
      (await unpaidLinks(env.DB, { kind: "cities", cities: new Set([city]) }, 10)).map((link) => link.id);
    expect(await listed("Gurgaon")).toEqual([dye]);
    expect(await listed("Mumbai")).toEqual([]);
  });
});
