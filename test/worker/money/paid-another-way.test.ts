// A visit ops record as paid by UPI leaves no link to pay (src/domain/money/paid-another-way.ts;
// docs/decisions/0209-paid-at-the-visit-by-upi.md): through the cron, the payment's own batch and Razorpay's webhook,
// against a Razorpay that refuses to cancel what is paid or shut, and may lose any call, made or not.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { composePaymentLink, openPayLink, queuePayLink } from "../../../src/domain/money/pay-links.ts";
import { resendLink } from "../../../src/domain/money/payment-links.ts";
import { recordUpiPayment } from "../../../src/domain/money/upi-payments.ts";
import { createLogger } from "../../../src/log.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import { aPaymentLink, aPerson, aVisit } from "../fixtures/index.ts";
import {
  appFor,
  captureLogs,
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  LOCAL_CONFIG,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { interruptedDb, seeded, type CallEnds } from "../interrupted-db.ts";

const AMOUNT = 3_200_000;
const ADD_ON = 80_000;
const MINUTE = 60_000;
const OURS = "MM-2026-0841";

interface Held {
  id: string;
  reference_id: string;
  amount: number;
  status: string;
  order_id: string | null;
}

let clock: Date;
let links: Held[];
let falls: (call: string) => CallEnds | Promise<CallEnds>;
let asked: string[];
let visit: string;
let told: string[];

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  clock = NOW;
  links = [];
  asked = [];
  told = [];
  falls = () => "answered";
  const person = (await aPerson({ name: "Kabir Sood" })).id ?? "";
  visit = (await aVisit({ person_id: person, type: "first_fit", status: "completed", one_visit: "fitted" })).id ?? "";
});

const later = (minutes: number) => {
  clock = new Date(clock.getTime() + minutes * MINUTE);
};
const heldAt = (reference: string, over: Partial<Held> = {}): Held => {
  const id = `plink_${String(links.length + 1)}`;
  const link = { id, reference_id: reference, amount: AMOUNT, status: "created", order_id: null, ...over };
  links.push(link);
  return link;
};

/** Razorpay, holding `links`: each call is lost, before it is done or after, as `falls` says. */
function razorpay() {
  const call = async <Answer>(name: string, work: () => Answer): Promise<Answer> => {
    asked.push(name);
    const ends = await falls(name);
    const answer = ends === "unmade" ? null : work();
    if (ends === "answered") return answer as Answer;
    throw new Error("no answer");
  };
  const byId = (id: string) => {
    const link = links.find((each) => each.id === id);
    if (link === undefined) throw new ProviderError(400, "BAD_REQUEST_ERROR", "The id provided does not exist");
    return link;
  };
  return {
    ...createStubPayments(),
    createPaymentLink: ({ reference, amount }: { reference: string; amount: number }) =>
      call("create", () => {
        if (links.some((each) => each.reference_id === reference))
          throw new ProviderError(400, "BAD_REQUEST_ERROR", "reference_id already exists");
        return { id: heldAt(reference, { amount }).id, shortUrl: "https://rzp.io/i/new" };
      }),
    findPaymentLink: (reference: string) =>
      call("find", () => {
        const found = links.find((each) => each.reference_id === reference);
        return found === undefined ? null : { id: found.id, shortUrl: "https://rzp.io/i/found" };
      }),
    linksUnder: (reference: string) =>
      call("list", () => links.filter((each) => each.reference_id === reference).map((each) => ({ ...each }))),
    paymentLink: (id: string) => call("read", () => ({ ...byId(id) })),
    cancelPaymentLink: (id: string) =>
      call("cancel", () => {
        const link = byId(id);
        if (!["created", "partially_paid"].includes(link.status))
          throw new ProviderError(400, "BAD_REQUEST_ERROR", `link is ${link.status}`);
        link.status = "cancelled";
      }),
  };
}

const dependencies = () => {
  const now = () => clock;
  const alert = (text: string) => {
    told.push(text);
    return Promise.resolve(true);
  };
  const alertOnce = createAlertOnce({ db: env.DB, alert, now, environment: "local", log: createLogger() });
  return fakeDependencies({
    now,
    payments: razorpay(),
    alertOnce,
    resolveAlert: createResolveAlert({ db: env.DB, now }),
  });
};
const cron = (db: D1Database = env.DB) =>
  runCronJobs(
    CRON_JOBS.filter((each) => each.name === "payment_links"),
    {
      env: { ...env, DB: db, MESSAGE_QUEUE: fakeQueue() },
      deps: dependencies(),
      config: LOCAL_CONFIG,
      log: createLogger(),
    },
  );
const byUpi = (db: D1Database = env.DB) =>
  recordUpiPayment(
    db,
    { visitId: visit, utr: "412345678911" },
    { actor: { kind: "staff", id: "asha" }, requestId: "request-1", now: clock },
  );
const ourLink = (over: { razorpay_link_id: string | null; refused_at?: string }) =>
  aPaymentLink({ appointment_id: visit, reference: OURS, sent_at: NOW.toISOString(), ...over });
const neverMade = { razorpay_link_id: null, short_url: null, sent_at: null };
const addOnLink = () =>
  aPaymentLink({
    add_on_appointment_id: visit,
    add_on: "dye",
    amount: ADD_ON,
    refused_at: NOW.toISOString(),
    ...neverMade,
  });
/** An alert that asked ops to make the visit's link by hand. */
const askedForOne = () =>
  env.DB.prepare(
    `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at, told_at, last_told_at)
     VALUES (?1, ?2, 'Send the client a payment link', 1, ?3, ?3, ?3, ?3)`,
  )
    .bind(crypto.randomUUID(), `payment_link:${visit}`, NOW.toISOString())
    .run();
/** The open alerts about payment links; a lost call may leave the cron one of its own. */
const openAlerts = async () =>
  (
    await env.DB.prepare(
      "SELECT key FROM alerts WHERE resolved_at IS NULL AND (key LIKE 'payment_link%' OR key LIKE 'paid_elsewhere%') ORDER BY key",
    ).all<{ key: string }>()
  ).results.map(({ key }) => key);
/** The client pays the link; its payment as Razorpay tells of it. */
const pay = (link: Held) => {
  link.status = "paid";
  link.order_id = `order_${link.id}`;
  return () =>
    deliverRazorpay(
      {
        ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
        payload: {
          payment_link: { entity: { ...link } },
          payment: {
            entity: {
              ...{ id: `pay_${link.id}`, entity: "payment", amount: link.amount, currency: "INR", status: "captured" },
              ...{
                order_id: link.order_id,
                method: "upi",
                contact: "+919810000001",
                notes: [],
                created_at: 1790067435,
              },
            },
          },
        },
      },
      { deps: dependencies() },
    );
};
const twice = (link: Held) => `paid_elsewhere_link:${link.id}`;

describe("a visit recorded as paid by UPI", () => {
  it("has its open link closed, and nobody told", async () => {
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    await byUpi();
    await cron();
    expect([link.status, await openAlerts(), told]).toEqual(["cancelled", [], []]);
    asked = [];
    await cron();
    expect(asked).toEqual([]);
  });

  it("has its open link closed by the request, which answers before Razorpay does", async () => {
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    const razorpayAnswers = Promise.withResolvers<CallEnds>();
    falls = () => razorpayAnswers.promise;
    const after: Promise<unknown>[] = [];
    const recorded = await request(
      appFor("local", dependencies(), {}, "ops"),
      `/api/visits/${visit}/upi-payment`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
        body: JSON.stringify({ utr: "412345678911" }),
      },
      { MESSAGE_QUEUE: fakeQueue() },
      {
        waitUntil: (work: Promise<unknown>) => void after.push(work),
        passThroughOnException: () => undefined,
        props: {},
      },
    );
    expect([recorded.status, link.status]).toEqual([200, "created"]);
    razorpayAnswers.resolve("answered");
    await Promise.all(after);
    expect([link.status, asked, await openAlerts()]).toEqual(["cancelled", ["cancel"], []]);
  });

  it.each(["expired", "cancelled"])("says nothing of a link already %s", async (status) => {
    await ourLink({ razorpay_link_id: heldAt(OURS, { status }).id });
    await byUpi();
    await cron();
    expect([await openAlerts(), told]).toEqual([[], []]);
  });

  it("has no link made, and no alert left that asks for one", async () => {
    await ourLink(neverMade);
    await askedForOne();
    await byUpi();
    expect(await openAlerts()).toEqual([]);
    await cron();
    later(5);
    await cron();
    expect([links, asked.includes("create")]).toEqual([[], false]);
  });

  it("tells ops where Razorpay cannot say, and takes it back once the link is closed", async () => {
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    await byUpi();
    falls = () => "unmade";
    await cron();
    expect([await openAlerts(), told.length]).toEqual([[`paid_elsewhere_link:${visit}`], 1]);
    falls = () => "answered";
    later(5);
    await cron();
    expect([link.status, await openAlerts()]).toEqual(["cancelled", []]);
  });

  it("is told of once where its link was paid too, whenever Razorpay's word comes", async () => {
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    const word = pay(link);
    await byUpi();
    await cron();
    expect(await openAlerts()).toEqual([twice(link)]);
    expect(told[0]).toContain("unless one has gone back already");
    await env.DB.prepare("UPDATE alerts SET resolved_at = ?1").bind(clock.toISOString()).run();
    await word();
    expect([await openAlerts(), told.length]).toEqual([[], 1]);
  });

  it("is told of where the alert was kept and the run cut off before it was told", async () => {
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    pay(link);
    await byUpi();
    await env.DB.prepare(
      `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at) VALUES ('cut', ?1, 'kept', 1, ?2, ?2)`,
    )
      .bind(twice(link), NOW.toISOString())
      .run();
    await cron();
    expect(told).toHaveLength(1);
  });

  it.each([AMOUNT, AMOUNT - 50_000])("has one made by hand for %i closed, or told of once paid", async (amount) => {
    await ourLink({ ...neverMade, refused_at: NOW.toISOString() });
    await askedForOne();
    const [open, paid] = [heldAt(visit, { amount }), heldAt(visit, { amount })];
    pay(paid);
    await byUpi();
    await cron();
    expect([open.status, await openAlerts()]).toEqual(["cancelled", [twice(paid)]]);
  });

  it("leaves an add-on's link made by hand alone, open or paid", async () => {
    await ourLink({ ...neverMade, refused_at: NOW.toISOString() });
    await addOnLink();
    await askedForOne();
    const [open, paid] = [heldAt(visit, { amount: ADD_ON }), heldAt(visit, { amount: ADD_ON })];
    const word = pay(paid);
    await byUpi();
    await cron();
    await word();
    expect([open.status, await openAlerts()]).toEqual(["created", []]);
  });

  it("is told of where a link made by hand after it was settled is paid", async () => {
    await ourLink({ razorpay_link_id: heldAt(OURS).id });
    await byUpi();
    await cron();
    const late = heldAt(visit);
    await pay(late)();
    expect(await openAlerts()).toEqual([twice(late)]);
  });

  it("has our own address for its link closed, and its link not sent again", async () => {
    const { id = "" } = await ourLink({ razorpay_link_id: heldAt(OURS).id });
    const owner = env.DB.prepare("SELECT person_id FROM appointments WHERE id = ?1").bind(visit);
    const person = (await owner.first<string>("person_id")) ?? "";
    const made = { personId: person, subject: { kind: "payment_link", id }, amount: AMOUNT, what: "visit" } as const;
    const openUntil = new Date(NOW.getTime() + 60 * MINUTE);
    const sendNow = () => Promise.resolve();
    await queuePayLink(env.DB, { ...made, url: "https://rzp.io/i/x", openUntil }, NOW, {
      log: createLogger(),
      sendNow,
    });
    const token = (await env.DB.prepare("SELECT id FROM pay_links").first<string>("id")) ?? "";
    expect(await openPayLink(env.DB, token, NOW)).toBe("https://rzp.io/i/x");
    await byUpi();
    expect(await openPayLink(env.DB, token, NOW)).toBeNull();
    const message = await composePaymentLink(env.DB, { token, personId: person, origin: "https://maneman.test" }, NOW);
    expect(message).toEqual({ skip: "the payment link has closed" });
    const deps = { ...dependencies(), log: createLogger(), sendNow };
    const messagingSettings = LOCAL_CONFIG.settings.messaging;
    expect(await resendLink(env.DB, { ...deps, messagingSettings }, id, NOW)).toBe("paid");
  });

  it("has a link that lands as it is recorded closed by the cron, where the first cancel is lost", async () => {
    await ourLink(neverMade);
    falls = (call) => (call === "cancel" || call === "read" ? "unmade" : "answered");
    let isRecorded = false;
    const create = falls;
    falls = (call) => {
      if (call === "create") isRecorded = true;
      return create(call);
    };
    // The payment is recorded while Razorpay makes the link: the row is paid as the link is kept.
    const beside = interruptedDb(async () => {
      if (isRecorded) {
        isRecorded = false;
        await byUpi();
      }
      return "answered" as const;
    });
    await cron(beside);
    expect(links.map(({ status }) => status)).toEqual(["created"]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM pay_links").first("n")).toBe(0);
    falls = () => "answered";
    later(5);
    await cron();
    expect([links.map(({ status }) => status), await openAlerts()]).toEqual([["cancelled"], []]);
  });

  it("is told of where one made by hand was paid in part, and the rest is closed", async () => {
    await ourLink({ ...neverMade, refused_at: NOW.toISOString() });
    await askedForOne();
    const part = heldAt(visit, { status: "partially_paid", order_id: "order_part" });
    await byUpi();
    await cron();
    expect([part.status, await openAlerts()]).toEqual(["cancelled", [twice(part)]]);
  });

  it("is not told of where the link's payment has gone back already", async () => {
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    await byUpi();
    const word = pay(link);
    falls = () => "unmade";
    await word();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE payments SET status = 'refunded', refunded_amount = amount WHERE razorpay_order_id = ?1",
      ).bind(link.order_id),
      env.DB.prepare(
        `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
         SELECT 'refund-1', id, 'rfnd_1', amount, 'processed', ?1, ?1 FROM payments WHERE razorpay_order_id = ?2`,
      ).bind(NOW.toISOString(), link.order_id),
      env.DB.prepare("DELETE FROM alerts"),
    ]);
    falls = () => "answered";
    await cron();
    expect(await openAlerts()).toEqual([]);
  });

  it.each(Array.from({ length: 30 }, (_, nth) => nth + 1))(
    "leaves no link to pay, and tells ops of each one paid as well, whatever is lost, seed %i",
    async (seed) => {
      const next = seeded(seed);
      const chance = (of: number) => next() < of;
      const ends = (): CallEnds => (chance(0.5) ? "unmade" : "unanswered");
      const byHand = chance(0.4);
      const made = chance(0.6);
      if (made) {
        const link = heldAt(OURS, { status: chance(0.2) ? "expired" : "created" });
        await ourLink(chance(0.7) ? { razorpay_link_id: link.id } : neverMade);
      } else await ourLink(neverMade);
      if (byHand) {
        await askedForOne();
        heldAt(visit);
      }
      const words: (() => Promise<unknown>)[] = [];
      const steps: string[] = [];
      let isRecorded = false;
      for (let step = 0; step < 8; step += 1) {
        later(Math.floor(next() * 4));
        falls = () => (chance(0.35) ? ends() : "answered");
        const lost = 1 + Math.floor(next() * 30);
        const lossy = interruptedDb((nth) => (nth === lost ? ends() : "answered"));
        const roll = next();
        if (roll < 0.35 || step === 4) {
          steps.push("upi");
          await Promise.allSettled([byUpi(lossy), ...(chance(0.5) ? [cron()] : [])]);
        } else if (roll < 0.5) {
          const open = links.find((each) => each.status === "created");
          steps.push(`pay ${open?.id ?? "none"}`);
          if (open !== undefined && isRecorded) words.push(pay(open));
        } else {
          steps.push("cron");
          await Promise.allSettled([cron(lossy)]);
        }
        isRecorded =
          (await env.DB.prepare("SELECT 1 FROM payments WHERE razorpay_payment_id LIKE 'upi:%'").first()) !== null;
      }
      falls = () => "answered";
      if (!isRecorded) await byUpi();
      for (let run = 0; run < 4; run += 1) {
        later(5);
        await cron();
      }
      for (const word of words) await word();
      const where = `seed ${String(seed)}: ${steps.join("; ")}`;
      expect(
        links.filter((each) => each.status === "created"),
        where,
      ).toEqual([]);
      const paid = links.filter((each) => each.status === "paid").map(twice);
      expect(await openAlerts(), where).toEqual(paid.sort());
    },
  );
});
