// A demo changed, at the visit, into a service of the hair patch the client came with (src/domain/booking/demo-to-service.ts,
// docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): what is offered, the change, the client's word on our
// care line and the price, the payment link that goes with it, what a discount code or a free service visit takes off
// it, and what becomes of it where the work can't be done.
// NOW is Monday 21 September 2026, 12 noon in India. Every name, number and price here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { acceptOwnPatch } from "../../../src/domain/clients/own-patch.ts";
import { NO_GST } from "../../../src/config/gst.ts";
import { raiseBooksInvoices } from "../../../src/domain/books/books-invoices.ts";
import { syncBooks } from "../../../src/domain/books/books-sync.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createStubBooks } from "../../../src/providers/books/stub.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { agreeToPrice } from "../../../src/domain/money/changed-demos.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { enterOnVisit } from "../../../src/domain/money/discount-code-visits.ts";
import { composePaymentLink, openPayLink } from "../../../src/domain/money/pay-links.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { erasureBlockers, eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { closeLinkUnpaid } from "../../../src/domain/money/payment-link-close.ts";
import { sendUnsentLinks } from "../../../src/domain/money/payment-links.ts";
import { createPaymentsProvider, type PaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { createLogger } from "../../../src/log.ts";
import { amountOff, discounted } from "../../../src/policy/discount-codes.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { aVisit } from "../fixtures/index.ts";
import { addOnsSet, DYE } from "./add-on-fixtures.ts";
import {
  appFor,
  captureLogs,
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { IMRAN, JOB, PERSON, SAMEER, working, type Working } from "../job-fixtures.ts";
import { openClientSession } from "../referrals/referral-grants-fixtures.ts";

const PRICE = 120_000;
const path = (step: string) => `/api/tech/jobs/${JOB}/${step}`;
const CANNOT = { outcome: "partial", reason: "cannot_service", cannot_service: true };

let job: Working;
let payments: StubPayments;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
});

/** Imran's demo under way, its before photographs up, the service on sale. */
async function theDemo(paidBy: PaymentsProvider = payments) {
  job = await working("consultation", { payments: paidBy });
  await env.DB.batch([
    env.DB.prepare("UPDATE technicians SET city = 'Gurgaon'"),
    env.DB.prepare(
      `INSERT OR IGNORE INTO serviceable_pincodes (pincode, area, city, served, centre_lat, centre_lng)
       VALUES ('122018', 'Sector 65', 'Gurgaon', 1, 28.398, 77.07)`,
    ),
    env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'"),
  ]);
  await job.workTo("checklist");
}

const offered = async () =>
  (await job.get(path("service-instead"))).json<{ offer: Record<string, unknown> | null; refusal: string | null }>();
const change = () => job.post(path("service-instead"), undefined, "event-change-01");
interface Card {
  type: string;
  badge: string;
  steps: string[];
  may_be_service: boolean;
  own_patch: { accepted_at: string | null; price: number | null } | null;
  payment_link: { url: string | null; paid: boolean; closed: boolean } | null;
  progress: { steps_done: string[] };
}
const card = async () => (await job.get(`/api/tech/jobs/${JOB}`)).json<Card>();

/** The client's own app: what it is asked, and their agreement. */
async function theirApp() {
  const app = appFor("local", fakeDependencies({ payments }), {}, "client");
  const headers = { Cookie: `mm_app=${await openClientSession(PERSON)}`, Origin: "https://maneman.test" };
  return {
    home: async () =>
      (await request(app, "/api/me", { headers })).json<{
        own_patch: unknown;
        payments_due?: unknown[];
        add_ons_asked: { code: string; price: number }[];
      }>(),
    agree: (query: string) =>
      request(app, `/api/me/own-patch/accept?wording=2026-12-20${query}`, { method: "POST", headers, body: "{}" }),
    agreeToAddOn: (code: string, price: number) =>
      request(app, `/api/me/add-ons/${JOB}/${code}/agree?price=${String(price)}`, { method: "POST", headers }),
  };
}

const visitRow = () =>
  env.DB.prepare("SELECT type, tier, status, window_start, window_end FROM appointments WHERE id = ?1")
    .bind(JOB)
    .first();
const links = () => env.DB.prepare("SELECT tier, amount, paid_at, cancelled_at, razorpay_link_id FROM payment_links");

/** Razorpay's word that the link is paid. */
async function paid(event = "evt-1", amount = PRICE) {
  const link = await env.DB.prepare("SELECT razorpay_link_id AS id, reference FROM payment_links").first<{
    id: string;
    reference: string;
  }>();
  const entity = { id: link?.id, reference_id: link?.reference, status: "paid", amount, amount_paid: amount };
  const payment = {
    ...{ id: "pay_changed_1", entity: "payment", amount, currency: "INR", status: "captured" },
    ...{ order_id: "order_changed_1", method: "upi", contact: "+919810000001", notes: [], created_at: 1790067435 },
  };
  const body = {
    ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
    payload: { payment_link: { entity }, payment: { entity: payment } },
  };
  return deliverRazorpay(body, { eventId: event, deps: fakeDependencies({ payments }) });
}

/** The passes that raise the visit's invoice in Books, and record its payment against it, two hours on. */
function booksPass() {
  const books = createStubBooks();
  const now = new Date(NOW.getTime() + 2 * 3_600_000);
  const { alertOnce, resolveAlert } = fakeDependencies();
  const basis = { db: env.DB, deps: { books, alertOnce, resolveAlert }, now, log: createLogger() };
  const budget = createCallBudget(Infinity);
  const options = {
    ...{ refundAccountId: null, settlementAccounts: null, billAccounts: null },
    ...{ labelAsTest: true, gst: NO_GST },
  };
  return {
    books,
    raise: () => raiseBooksInvoices({ ...basis, options, budget }),
    record: () => syncBooks({ ...basis, options, budget }),
  };
}

const linkDeps = () => ({
  ...fakeDependencies({ payments }),
  ...{ log: createLogger(), messagingSettings: LOCAL_SETTINGS.messaging, sendNow: () => Promise.resolve() },
});

/** The hair patch photographed, as "Can't be serviced" needs. */
const photographed = () =>
  env.DB.batch([
    env.DB.prepare(
      "INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES ('ps1', ?1, 'after', ?2)",
    ).bind(JOB, NOW.toISOString()),
    env.DB.prepare(
      `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
       VALUES ('ph1', 'ps1', 'hair', 'photos/ph1.jpg', 'image/jpeg', 10, ?1, ?1)`,
    ).bind(NOW.toISOString()),
  ]);

describe("what is offered", () => {
  beforeEach(() => theDemo());

  it("is the service from now, what it takes and what it costs, at a demo under way", async () => {
    expect((await card()).may_be_service).toBe(true);
    expect(await offered()).toEqual({
      offer: { minutes: 60, ends_at: "2026-09-21T07:30:00.000Z", price: PRICE },
      refusal: null,
    });
  });

  it("is nothing where the drive to the next visit leaves no room, and changes nothing", async () => {
    await aVisit({
      ...{ id: "visit-next", person_id: PERSON, type: "service", status: "scheduled", technician_id: IMRAN },
      ...{ window_start: "2026-09-21T07:40:00.000Z", window_end: "2026-09-21T09:10:00.000Z" },
    });
    expect(await offered()).toEqual({ offer: null, refusal: "no_room" });
    expect((await change()).status).toBe(409);
    expect(await visitRow()).toMatchObject({ type: "consultation" });
  });

  it("is nothing to a client we have fitted, whose card does not say it", async () => {
    await aVisit({ id: "visit-fit", person_id: PERSON, type: "first_fit", status: "completed" });
    expect((await card()).may_be_service).toBe(false);
    expect(await offered()).toEqual({ offer: null, refusal: "not_offered" });
    expect((await change()).status).toBe(404);
  });

  it("is nothing at a demo not started, closed, or another technician's", async () => {
    await env.DB.prepare("UPDATE appointments SET status = 'dispatched' WHERE id = ?1").bind(JOB).run();
    expect((await offered()).refusal).toBe("not_offered");
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect((await change()).status).toBe(404);
    await env.DB.prepare("UPDATE appointments SET status = 'in_progress', technician_id = ?2 WHERE id = ?1")
      .bind(JOB, SAMEER)
      .run();
    expect((await change()).status).toBe(404);
  });
});

it("is not offered while no payment is taken online, as it is paid for by a link", async () => {
  await theDemo(createPaymentsProvider("none", null, { fetch, log: createLogger() }));
  expect((await card()).may_be_service).toBe(false);
  expect((await offered()).refusal).toBe("not_offered");
  expect((await change()).status).toBe(404);
});

describe("the change", () => {
  beforeEach(() => theDemo());

  it("makes the visit the service, once, and marks the client without welcoming them", async () => {
    const made = { changed_at: NOW.toISOString(), minutes: 60, price: PRICE };
    for (const answer of [await change(), await change()]) {
      expect(answer.status).toBe(201);
      expect(await answer.json()).toEqual(made);
    }
    expect(await visitRow()).toEqual({
      ...{ type: "service", tier: "own_patch", status: "in_progress" },
      ...{ window_start: "2026-09-21T07:30:00.000Z", window_end: "2026-09-21T09:00:00.000Z" },
    });
    const marks = env.DB.prepare("SELECT kind, recorded_from FROM current_patches WHERE person_id = ?1").bind(PERSON);
    expect((await marks.all()).results).toEqual([{ kind: "not_known", recorded_from: "booking" }]);
    const welcomes = "SELECT COUNT(*) AS n FROM outbound_messages WHERE kind LIKE 'own_patch%'";
    expect(await env.DB.prepare(welcomes).first("n")).toBe(0);
  });

  it("keeps the before photographs, does the tasks and the profile again, and is paid for by link", async () => {
    await job.post(path("checklist"), { done: [] }, "event-demo-tasks-01");
    expect((await card()).progress.steps_done).toEqual(["before_photos", "checklist"]);
    await change();
    const changed = await card();
    expect(changed).toMatchObject({
      ...{ type: "service", badge: "at_visit", may_be_service: false, payment_link: null },
      own_patch: { accepted_at: null, price: PRICE },
      progress: { steps_done: ["before_photos"] },
    });
    expect(changed.steps).toEqual(
      expect.arrayContaining(["before_photos", "checklist", "consumables", "profile", "after_photos", "outcome"]),
    );
    const held = await job.post(path("checklist"), { done: [] }, "event-service-tasks-01");
    expect(await held.json()).toMatchObject({ error: { code: "own_patch_not_accepted" } });
  });

  it("leaves the demo they asked for on the site booked", async () => {
    await env.DB.prepare(
      `INSERT INTO consultation_requests (id, person_id, created_at, booked, pincode, requested_date, requested_window)
       VALUES ('cr-1', ?1, ?2, 1, '122018', '2026-09-21', 'afternoon')`,
    )
      .bind(PERSON, NOW.toISOString())
      .run();
    await change();
    expect(await env.DB.prepare("SELECT booked FROM consultation_requests WHERE id = 'cr-1'").first("booked")).toBe(1);
  });
});

describe("the client's word", () => {
  beforeEach(() => theDemo());

  it("is asked with the price, though they accepted the line before, and sends the link as they give it", async () => {
    await acceptOwnPatch(env.DB, { personId: PERSON, wording: "2026-12-20", now: NOW });
    await change();
    expect((await card()).own_patch?.accepted_at).toBeNull();
    expect((await job.post(path("own-patch-request"), {}, "event-ask-01")).status).toBe(200);
    const alerts = env.DB.prepare("SELECT COUNT(*) AS n FROM client_app_alerts WHERE kind = 'own_patch_asked'");
    expect(await alerts.first("n")).toBe(1);
    const app = await theirApp();
    const asked = { price: PRICE, minutes: 60, payment: "no_link", url: null };
    expect((await app.home()).own_patch).toEqual({ accepted: false, changed: asked });

    expect((await app.agree(`&price=${String(PRICE)}`)).status).toBe(204);
    expect((await app.agree(`&price=${String(PRICE)}`)).status).toBe(204);
    expect(payments.made.links).toHaveLength(1);
    expect(payments.made.links[0]).toMatchObject({ amount: PRICE });
    const { own_patch: home } = (await app.home()) as { own_patch: { accepted: boolean; changed: { url: string } } };
    expect(home).toMatchObject({ accepted: true, changed: { payment: "to_pay" } });
    expect(home.changed.url).toMatch(/^https:/);
    expect(await card()).toMatchObject({
      own_patch: { accepted_at: NOW.toISOString(), price: PRICE },
      payment_link: { paid: false, closed: false },
    });
    expect((await job.post(path("checklist"), { done: [] }, "event-service-tasks-01")).status).toBe(202);
  });

  it("is to the price shown: an app that shows none, or another, agrees to the line alone", async () => {
    await change();
    const app = await theirApp();
    await app.agree("");
    await app.agree("&price=100");
    expect((await card()).own_patch?.accepted_at).toBeNull();
    expect((await links().all()).results).toEqual([]);
  });

  it("is kept with its link or not at all, so a failure between them leaves nothing unpayable", async () => {
    await change();
    await env.DB.prepare(
      `CREATE TRIGGER no_agreement BEFORE UPDATE OF agreed_at ON changed_demos BEGIN SELECT RAISE(ABORT, 'lost'); END`,
    ).run();
    await expect(agreeToPrice(env.DB, { personId: PERSON, price: PRICE, now: NOW })).rejects.toThrow("lost");
    expect((await links().all()).results).toEqual([]);
    await env.DB.prepare("DROP TRIGGER no_agreement").run();
    const app = await theirApp();
    expect((await app.agree(`&price=${String(PRICE)}`)).status).toBe(204);
    expect(await links().first()).toMatchObject({ amount: PRICE });
    expect(payments.made.links).toHaveLength(1);
  });

  it("leaves a link the cron asks for where nothing was asked of Razorpay after it", async () => {
    await change();
    expect(await agreeToPrice(env.DB, { personId: PERSON, price: PRICE, now: NOW })).toMatchObject({
      appointmentId: JOB,
    });
    expect(await sendUnsentLinks(env.DB, linkDeps(), NOW, createCallBudget(10))).toBe(1);
    expect(payments.made.links).toMatchObject([{ amount: PRICE }]);
  });

  it("stands where Razorpay can't make the link, which is asked for again", async () => {
    payments.createPaymentLink = () => Promise.reject(new ProviderError(503, "http_503", "Razorpay is down"));
    await change();
    const app = await theirApp();
    expect((await app.agree(`&price=${String(PRICE)}`)).status).toBe(204);
    expect((await app.home()).own_patch).toMatchObject({ accepted: true, changed: { payment: "no_link", url: null } });
    expect(await card()).toMatchObject({ payment_link: { url: null, paid: false } });
    expect(await links().first()).toMatchObject({ tier: "own_patch", amount: PRICE, razorpay_link_id: null });
    // Ops see one that could not be sent at once, as the visit is under way.
    const tasks = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    expect(JSON.stringify(tasks)).toContain("payment_owed");
  });

  it("leaves no link open where the visit closes as one that can't be serviced while Razorpay makes it", async () => {
    const made = payments.createPaymentLink.bind(payments);
    payments.createPaymentLink = async (link) => {
      await env.DB.prepare(
        `INSERT INTO visit_outcomes (id, appointment_id, started_at, ended_at, outcome, partial_reason, updated_at)
         VALUES (?1, ?2, ?3, ?3, 'partial', 'cannot_service', ?3)`,
      )
        .bind(crypto.randomUUID(), JOB, NOW.toISOString())
        .run();
      return made(link);
    };
    await change();
    const app = await theirApp();
    expect((await app.agree(`&price=${String(PRICE)}`)).status).toBe(204);
    const link = await links().first<{ cancelled_at: string | null; razorpay_link_id: string }>();
    expect(link?.cancelled_at).toBe(NOW.toISOString());
    expect(payments.made.cancelledLinks).toEqual([link?.razorpay_link_id]);
  });
});

describe("a discount code or a free service visit", () => {
  beforeEach(() => theDemo());

  /** A code ops made, of `kind` and `value` (per cent, or paise before GST). */
  const aCode = (code: string, kind: "percent" | "amount", value: number) =>
    env.DB.prepare(
      `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
         once_per_client, created_by, created_at)
       VALUES (?1, ?1, ?2, ?3, 1, 1, 1, 0, 'ops@example.test', ?4)`,
    )
      .bind(code, kind, value, NOW.toISOString())
      .run();
  const entered = (code: string) =>
    enterOnVisit(env.DB, { visitId: JOB, text: code, by: { kind: "technician", id: IMRAN }, requestId: "r1" }, NOW);
  /** The service's price as it was changed at, less what the code takes off before GST. */
  const lessCode = async (off: (exGst: number) => number) => {
    const listed = await env.DB.prepare("SELECT amount, amount_ex_gst, gst_percent FROM changed_demos").first<{
      amount: number;
      amount_ex_gst: number;
      gst_percent: number;
    }>();
    if (listed === null) throw new Error("no changed demo");
    return discounted(listed, off(listed.amount_ex_gst)).amount;
  };
  const changedOf = async (app: Awaited<ReturnType<typeof theirApp>>) =>
    ((await app.home()).own_patch as { changed: { price: number; payment: string } }).changed;

  it("entered after the change takes its share off, and the link is for what is left", async () => {
    await aCode("TENOFF", "percent", 10);
    await change();
    expect(await entered("TENOFF")).toMatchObject({ kind: "applied" });
    const price = await lessCode((exGst) => amountOff({ kind: "percent", value: 10, cap: null }, exGst));
    expect(price).toBeLessThan(PRICE);
    const app = await theirApp();
    expect(await changedOf(app)).toMatchObject({ price, payment: "no_link" });
    expect((await card()).own_patch?.price).toBe(price);

    // An app still showing the price before the code agrees to the line alone.
    await app.agree(`&price=${String(PRICE)}`);
    expect((await links().all()).results).toEqual([]);
    expect((await app.agree(`&price=${String(price)}`)).status).toBe(204);
    expect(payments.made.links).toMatchObject([{ amount: price }]);
    expect(await links().first()).toMatchObject({ amount: price });
    // Agreed to, its price is settled.
    await env.DB.prepare("UPDATE discount_code_uses SET removed_at = ?1").bind(NOW.toISOString()).run();
    await aCode("MORE", "percent", 50);
    expect(await entered("MORE")).toEqual({ kind: "price_settled" });
  });

  it("of a fixed amount comes off once", async () => {
    await aCode("FLAT200", "amount", 20_000);
    await change();
    await entered("FLAT200");
    const price = await lessCode(() => 20_000);
    const app = await theirApp();
    expect((await app.agree(`&price=${String(price)}`)).status).toBe(204);
    expect(payments.made.links).toMatchObject([{ amount: price }]);
  });

  it("that takes it all is agreed to with no link, and is nothing to pay at the visit", async () => {
    await aCode("ALLOFF", "percent", 100);
    await change();
    await entered("ALLOFF");
    const app = await theirApp();
    expect(await changedOf(app)).toMatchObject({ price: 0, payment: "no_link" });
    expect((await app.agree("&price=0")).status).toBe(204);
    expect(await changedOf(app)).toMatchObject({ price: 0, payment: "free" });
    expect((await links().all()).results).toEqual([]);
    expect(payments.made.links).toEqual([]);
    expect(await card()).toMatchObject({ own_patch: { accepted_at: NOW.toISOString(), price: 0 } });
    expect((await card()).badge).not.toBe("pay_at_visit");
    expect((await job.post(path("checklist"), { done: [] }, "event-service-tasks-01")).status).toBe(202);
  });

  it("held by the client makes it free, used as they agree, and given back where it can't be serviced", async () => {
    const granted = { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: NOW } as const;
    await grantCredits(env.DB, granted).run();
    expect((await offered()).offer).toMatchObject({ price: 0 });
    expect((await change()).status).toBe(201);
    const app = await theirApp();
    expect(await changedOf(app)).toMatchObject({ price: 0, payment: "no_link" });
    expect((await app.agree("&price=0")).status).toBe(204);
    expect((await app.agree("&price=0")).status).toBe(204);
    expect(await changedOf(app)).toMatchObject({ price: 0, payment: "free" });
    expect(payments.made.links).toEqual([]);
    const ledger = env.DB.prepare("SELECT kind FROM credit_ledger WHERE source_id = ?1 ORDER BY created_at, kind");
    expect((await ledger.bind(JOB).all()).results).toEqual([{ kind: "redeem" }]);

    await photographed();
    expect((await job.post(path("outcome"), CANNOT, "event-close-01")).status).toBe(202);
    expect((await ledger.bind(JOB).all()).results).toEqual([{ kind: "redeem" }, { kind: "restore" }]);
  });

  it("held by the client and used as they agree pays for the add-ons the technician adds after", async () => {
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    await addOnsSet(NOW);
    expect((await change()).status).toBe(201);
    expect((await (await theirApp()).agree("&price=0")).status).toBe(204);

    const { offered: onTheDay } = await (await job.get(path("add-ons"))).json<{ offered: { price: number }[] }>();
    expect(onTheDay.map((each) => each.price)).toEqual([0, 0]);
  });

  // The technician may add one before the client has looked at the change: it is then priced as the change is paid.
  const addedFirst = async () => {
    await addOnsSet(NOW);
    expect((await change()).status).toBe(201);
    expect((await job.post(path("add-ons"), { code: "dye" }, "event-add-dye")).status).toBe(201);
  };
  const askedOf = async (app: Awaited<ReturnType<typeof theirApp>>) => (await app.home()).add_ons_asked;

  it("held by the client and used as they agree pays for an add-on the technician added before", async () => {
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    await addedFirst();
    const app = await theirApp();
    // Asked for only once the change is agreed, and not agreed to before it.
    expect(await askedOf(app)).toEqual([]);
    expect((await app.agreeToAddOn("dye", 80_000)).status).toBe(404);
    expect(payments.made.links).toEqual([]);
    expect((await app.agree("&price=0")).status).toBe(204);
    expect(await askedOf(app)).toMatchObject([{ code: "dye", price: 0 }]);
    expect((await app.agreeToAddOn("dye", 0)).status).toBe(204);
    expect(payments.made.links).toEqual([]);
  });

  it("entered before the client agrees takes its share off an add-on the technician added before", async () => {
    await aCode("TENOFF", "percent", 10);
    await addedFirst();
    await entered("TENOFF");
    const price = await lessCode((exGst) => amountOff({ kind: "percent", value: 10, cap: null }, exGst));
    const app = await theirApp();
    expect((await app.agree(`&price=${String(price)}`)).status).toBe(204);
    const dye = discounted(DYE.price, amountOff({ kind: "percent", value: 10, cap: null }, DYE.price.amount_ex_gst));
    expect(await askedOf(app)).toMatchObject([{ code: "dye", price: dye.amount }]);
  });

  it("of a share with a limit takes only what the visit left of it off an add-on added before", async () => {
    await aCode("CAPPED", "percent", 10);
    await addedFirst();
    const share = { kind: "percent", value: 10, cap: null } as const;
    const listed = await env.DB.prepare("SELECT amount_ex_gst FROM changed_demos").first<number>("amount_ex_gst");
    const onVisit = amountOff(share, listed ?? 0);
    await env.DB.prepare("UPDATE discount_codes SET cap = ?1")
      .bind(onVisit + 1_000)
      .run();
    await entered("CAPPED");
    const price = await lessCode(() => onVisit);
    const app = await theirApp();
    expect((await app.agree(`&price=${String(price)}`)).status).toBe(204);
    expect(await askedOf(app)).toMatchObject([{ code: "dye", price: discounted(DYE.price, 1_000).amount }]);
    // Kept as priced under that code, so the next add-on finds nothing left.
    const use = await env.DB.prepare(
      "SELECT x.code_use_id = u.id AS its FROM appointment_add_ons x, discount_code_uses u WHERE x.add_on = 'dye'",
    ).first();
    expect(use).toEqual({ its: 1 });
  });

  // An add-on keeps the price it was added at: a code already on the visit then took its share once, and a credit makes
  // it free, whether or not it is still offered.
  const dyeRow = () =>
    env.DB.prepare("SELECT amount FROM appointment_add_ons WHERE appointment_id = ?1 AND add_on = 'dye'")
      .bind(JOB)
      .first<number>("amount");
  const switchedOff = () => env.DB.prepare("UPDATE add_ons SET offered = 0 WHERE code = 'dye'").run();

  it("entered before an add-on was added takes its share off it once, though it is no longer offered", async () => {
    await aCode("TENOFF", "percent", 10);
    await addOnsSet(NOW);
    expect((await change()).status).toBe(201);
    await entered("TENOFF");
    expect((await job.post(path("add-ons"), { code: "dye" }, "event-add-dye")).status).toBe(201);
    // Added an hour after the code went on, as the suite's one clock cannot show.
    const anHourOn = new Date(NOW.getTime() + 3_600_000).toISOString();
    await env.DB.prepare("UPDATE appointment_add_ons SET added_at = ?1 WHERE add_on = 'dye'").bind(anHourOn).run();
    const once = discounted(DYE.price, amountOff({ kind: "percent", value: 10, cap: null }, DYE.price.amount_ex_gst));
    expect(await dyeRow()).toBe(once.amount);
    await switchedOff();
    const price = await lessCode((exGst) => amountOff({ kind: "percent", value: 10, cap: null }, exGst));
    expect((await (await theirApp()).agree(`&price=${String(price)}`)).status).toBe(204);
    expect(await dyeRow()).toBe(once.amount);
  });

  it("taken off and entered again after an add-on was added under it takes no second share", async () => {
    await aCode("TENOFF", "percent", 10);
    await addOnsSet(NOW);
    expect((await change()).status).toBe(201);
    await entered("TENOFF");
    expect((await job.post(path("add-ons"), { code: "dye" }, "event-add-dye")).status).toBe(201);
    const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();
    // Added an hour after the code went on; the code taken off at two hours and entered again at three.
    await env.DB.prepare("UPDATE appointment_add_ons SET added_at = ?1 WHERE add_on = 'dye'").bind(later(1)).run();
    await env.DB.prepare("UPDATE discount_code_uses SET removed_at = ?1").bind(later(2)).run();
    await env.DB.prepare(
      `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
       SELECT 'use-again', code_id, person_id, appointment_id, given_by, given_by_id, ?1 FROM discount_code_uses`,
    )
      .bind(later(3))
      .run();
    const once = discounted(DYE.price, amountOff({ kind: "percent", value: 10, cap: null }, DYE.price.amount_ex_gst));
    const price = await lessCode((exGst) => amountOff({ kind: "percent", value: 10, cap: null }, exGst));
    expect((await (await theirApp()).agree(`&price=${String(price)}`)).status).toBe(204);
    expect(await dyeRow()).toBe(once.amount);
  });

  const half = (exGst: number) => amountOff({ kind: "percent", value: 50, cap: null }, exGst);
  const takenOff = () => env.DB.prepare("UPDATE discount_code_uses SET removed_at = ?1").bind(NOW.toISOString()).run();

  it("swapped for another after an add-on was added under it takes the other's share off alone", async () => {
    await aCode("TENOFF", "percent", 10);
    await aCode("HALF", "percent", 50);
    await addOnsSet(NOW);
    expect((await change()).status).toBe(201);
    await entered("TENOFF");
    expect((await job.post(path("add-ons"), { code: "dye" }, "event-add-dye")).status).toBe(201);
    await takenOff();
    expect(await entered("HALF")).toMatchObject({ kind: "applied" });
    const price = await lessCode(half);
    expect((await (await theirApp()).agree(`&price=${String(price)}`)).status).toBe(204);
    expect(await dyeRow()).toBe(discounted(DYE.price, half(DYE.price.amount_ex_gst)).amount);
  });

  it("taken off before an add-on was added, and another entered after, takes the other's share off it", async () => {
    await aCode("TENOFF", "percent", 10);
    await aCode("HALF", "percent", 50);
    await addOnsSet(NOW);
    expect((await change()).status).toBe(201);
    await entered("TENOFF");
    await takenOff();
    expect((await job.post(path("add-ons"), { code: "dye" }, "event-add-dye")).status).toBe(201);
    expect(await dyeRow()).toBe(DYE.price.amount);
    expect(await entered("HALF")).toMatchObject({ kind: "applied" });
    const price = await lessCode(half);
    expect((await (await theirApp()).agree(`&price=${String(price)}`)).status).toBe(204);
    expect(await dyeRow()).toBe(discounted(DYE.price, half(DYE.price.amount_ex_gst)).amount);
  });

  it("held by the client makes an add-on added before free, though it is no longer offered", async () => {
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    await addedFirst();
    await switchedOff();
    expect((await (await theirApp()).agree("&price=0")).status).toBe(204);
    expect(await dyeRow()).toBe(0);
  });

  it("goes to Books with the code taken off once", async () => {
    await aCode("TENOFF", "percent", 10);
    await change();
    await entered("TENOFF");
    const price = await lessCode((exGst) => amountOff({ kind: "percent", value: 10, cap: null }, exGst));
    await (await theirApp()).agree(`&price=${String(price)}`);
    expect((await paid("evt-1", price)).status).toBe(200);
    await env.DB.batch([
      env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB),
      env.DB.prepare("UPDATE services SET books_item_id = 'item-own' WHERE tier = 'own_patch'"),
    ]);
    const { books, raise, record } = booksPass();
    expect(await raise()).toMatchObject({ raised: 1, issued: 1 });
    await record();
    expect(books.made.applied).toEqual([expect.objectContaining({ amount: price })]);
    // Its line is the price it was changed at, less the code once: what was paid.
    const sold = books.made.invoices.map(({ line }) => line.rate - line.discount);
    expect(sold).toEqual([price]);
  });
});

describe("the payment", () => {
  beforeEach(() => theDemo());

  const eraseThem = () =>
    eraseAndQueue({ ...env, CRM_QUEUE: fakeQueue() }, PERSON, {
      audit: {
        ...{ surface: "ops", action: "person.erase", requestId: "erase" },
        actor: { kind: "staff", id: "asha@maneman.test" },
      },
      ...{ payments, alertOnce: fakeDependencies().alertOnce, requestId: "erase", now: NOW, log: createLogger() },
    });

  const agreedTo = async () => {
    await change();
    const app = await theirApp();
    await app.agree(`&price=${String(PRICE)}`);
    return app;
  };

  it("is the visit's, prepaid from then on, and goes to Books against its invoice", async () => {
    const app = await agreedTo();
    expect((await paid()).status).toBe(200);
    expect(await card()).toMatchObject({ badge: "prepaid", payment_link: { paid: true } });
    expect((await app.home()).own_patch).toMatchObject({ changed: { payment: "paid" } });
    const payment = env.DB.prepare(
      "SELECT appointment_id, kind, status, amount FROM payments WHERE razorpay_payment_id = 'pay_changed_1'",
    );
    expect(await payment.first()).toEqual({ appointment_id: JOB, kind: "visit", status: "captured", amount: PRICE });

    await env.DB.batch([
      env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB),
      env.DB.prepare("UPDATE services SET books_item_id = 'item-own' WHERE tier = 'own_patch'"),
    ]);
    const { books, raise, record } = booksPass();
    expect(await raise()).toMatchObject({ raised: 1, issued: 1 });
    await record();
    expect(books.made.applied).toEqual([expect.objectContaining({ amount: PRICE })]);
  });

  it("unpaid after the visit, is the client's to pay and ops' to follow up, by the service's name", async () => {
    await agreedTo();
    const owed = async () => JSON.stringify(await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS));
    expect(await owed()).not.toContain("payment_owed");
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    expect(await owed()).toContain("payment_owed");
    expect(await owed()).toContain("Service, your own patch");
    expect((await erasureBlockers(env.DB, PERSON, NOW)).links).toHaveLength(1);
  });

  it("closes unpaid with a visit that can't be serviced, and ops are left nothing to chase", async () => {
    await agreedTo();
    await photographed();
    expect((await job.post(path("outcome"), CANNOT, "event-close-01")).status).toBe(202);
    const link = await links().first<{ cancelled_at: string; razorpay_link_id: string }>();
    expect(link?.cancelled_at).toBe(NOW.toISOString());
    expect(payments.made.cancelledLinks).toEqual([link?.razorpay_link_id]);
    expect(await card()).toMatchObject({ payment_link: { paid: false, closed: true } });
    expect(payments.made.refunds).toEqual([]);
    const tasks = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    expect(JSON.stringify(tasks)).not.toContain("payment_owed");
    // Nor does it hold up their erasure.
    expect((await erasureBlockers(env.DB, PERSON, NOW)).links).toEqual([]);
  });

  it("is stopped at our own address too, and its message not sent, once the link closes with the visit", async () => {
    await agreedTo();
    const token = (await env.DB.prepare("SELECT id FROM pay_links").first<string>("id")) ?? "";
    const sent = { token, personId: PERSON, origin: "https://maneman.test" };
    expect(await openPayLink(env.DB, token, NOW)).toMatch(/^https:/);
    expect(await composePaymentLink(env.DB, sent, NOW)).toHaveProperty("template");
    await photographed();
    await job.post(path("outcome"), CANNOT, "event-close-01");
    expect(await openPayLink(env.DB, token, NOW)).toBeNull();
    expect(await composePaymentLink(env.DB, sent, NOW)).toEqual({ skip: "the payment link has closed" });
  });

  it("is ops' to close where Razorpay won't cancel the link, and an erasure asks again", async () => {
    await agreedTo();
    await photographed();
    const cancel = payments.cancelPaymentLink.bind(payments);
    payments.cancelPaymentLink = () => Promise.reject(new ProviderError(503, "http_503", "Razorpay is down"));
    expect((await job.post(path("outcome"), CANNOT, "event-close-01")).status).toBe(202);
    const id = await env.DB.prepare("SELECT razorpay_link_id AS id FROM payment_links").first<string>("id");
    const alerts = env.DB.prepare("SELECT key FROM alerts WHERE resolved_at IS NULL");
    expect((await alerts.all()).results).toEqual([{ key: `unserviced_link:${String(id)}` }]);
    payments.cancelPaymentLink = cancel;
    await eraseThem();
    expect(payments.made.cancelledLinks).toEqual([id]);
  });

  it("is asked of Razorpay no more by an erasure once the link closed there", async () => {
    await agreedTo();
    await photographed();
    await job.post(path("outcome"), CANNOT, "event-close-01");
    expect(payments.made.cancelledLinks).toHaveLength(1);
    await eraseThem();
    expect(payments.made.cancelledLinks).toHaveLength(1);
  });

  it("is in their data export, with the price they agreed to", async () => {
    await agreedTo();
    const held = (await readPersonData(env.DB, env.BACKUPS, PERSON)) as { changed_demos: unknown[] };
    expect(held.changed_demos).toHaveLength(1);
    expect(held.changed_demos[0]).toMatchObject({
      ...{ visit: "2026-09-21T07:30:00.000Z", changed_at: NOW.toISOString(), minutes: 60, amount: PRICE },
      agreed_at: NOW.toISOString(),
    });
  });

  it("is asked of Razorpay again where a close was cut off before Razorpay answered", async () => {
    await agreedTo();
    await photographed();
    await env.DB.prepare("UPDATE payment_links SET cancelled_at = ?1").bind(NOW.toISOString()).run();
    expect((await job.post(path("outcome"), CANNOT, "event-close-01")).status).toBe(202);
    const link = await links().first<{ cancelled_at: string; razorpay_link_id: string }>();
    expect(payments.made.cancelledLinks).toEqual([link?.razorpay_link_id]);
    expect(link?.cancelled_at).toBe(NOW.toISOString());
  });

  /** A link Razorpay made whose answer never came: it has no Razorpay ID here. */
  const madeUnanswered = () => {
    const make = payments.createPaymentLink.bind(payments);
    const made: string[] = [];
    payments.createPaymentLink = async (link) => {
      made.push((await make(link)).id);
      throw new ProviderError(504, "http_504", "Razorpay did not answer");
    };
    return { made, restore: () => (payments.createPaymentLink = make) };
  };

  it("is found by its reference and cancelled where its making never answered", async () => {
    const unanswered = madeUnanswered();
    await agreedTo();
    unanswered.restore();
    expect(await links().first()).toMatchObject({ razorpay_link_id: null, cancelled_at: null });
    const failed = env.DB.prepare("SELECT 1 FROM alerts WHERE key = ?1 AND resolved_at IS NULL").bind(
      `payment_link_failed:${JOB}`,
    );
    expect(await failed.first()).not.toBeNull();
    await photographed();
    expect((await job.post(path("outcome"), CANNOT, "event-close-01")).status).toBe(202);
    expect(payments.made.cancelledLinks).toEqual(unanswered.made);
    expect(unanswered.made).toHaveLength(1);
    // Closed with its visit, the link is asked for no more, so its failures are over too.
    expect(await failed.first()).toBeNull();
  });

  it("is ops' to find by its reference where Razorpay can't say whether it made it", async () => {
    const unanswered = madeUnanswered();
    await agreedTo();
    unanswered.restore();
    payments.findPaymentLink = () => Promise.reject(new ProviderError(503, "http_503", "Razorpay is down"));
    await photographed();
    expect((await job.post(path("outcome"), CANNOT, "event-close-01")).status).toBe(202);
    expect(payments.made.cancelledLinks).toEqual([]);
    const reference = await env.DB.prepare("SELECT reference FROM payment_links").first<string>("reference");
    const alert = env.DB.prepare("SELECT message FROM alerts WHERE key = ?1 AND resolved_at IS NULL");
    const raised = await alert.bind(`unserviced_link:${String(reference)}`).first<string>("message");
    expect(raised).toContain(`the payment link with reference ${String(reference)}`);
  });

  it("is cancelled at Razorpay once where the close found it before it landed", async () => {
    const make = payments.createPaymentLink.bind(payments);
    payments.createPaymentLink = async (link) => {
      const made = await make(link);
      await env.DB.prepare(
        `INSERT INTO visit_outcomes (id, appointment_id, started_at, ended_at, outcome, partial_reason, updated_at)
         VALUES (?1, ?2, ?3, ?3, 'partial', 'cannot_service', ?3)`,
      )
        .bind(crypto.randomUUID(), JOB, NOW.toISOString())
        .run();
      const deps = { payments, alertOnce: fakeDependencies().alertOnce, log: createLogger() };
      await closeLinkUnpaid(env.DB, deps, JOB, NOW);
      return made;
    };
    await agreedTo();
    const link = await links().first<{ razorpay_link_id: string }>();
    expect(payments.made.cancelledLinks).toEqual([link?.razorpay_link_id]);
  });

  it("goes back in full where the paid visit can't be serviced", async () => {
    await agreedTo();
    await paid();
    await photographed();
    await job.post(path("outcome"), CANNOT, "event-close-01");
    expect(payments.made.refunds).toHaveLength(1);
    expect(payments.made.cancelledLinks).toEqual([]);
  });

  it("goes back too where it lands just after the link closed with the visit, once", async () => {
    await agreedTo();
    await photographed();
    await job.post(path("outcome"), CANNOT, "event-close-01");
    await paid("evt-1");
    await paid("evt-2");
    expect(payments.made.refunds).toHaveLength(1);
  });
});
