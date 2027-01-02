// A visit ops record as paid by UPI leaves no link to pay (src/domain/money/paid-another-way.ts;
// docs/decisions/0209-paid-at-the-visit-by-upi.md): through the cron, the payment's own batch and Razorpay's webhook,
// against a Razorpay that refuses to cancel what is paid or shut, and may lose any call, made or not.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { composePaymentLink, openPayLink, queuePayLink } from "../../../src/domain/money/pay-links.ts";
import { settlePaidAnotherWay } from "../../../src/domain/money/paid-another-way.ts";
import { resendLink } from "../../../src/domain/money/payment-links.ts";
import { recordUpiPayment } from "../../../src/domain/money/upi-payments.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { MANUAL_MARK } from "../../../src/policy/upi.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { createPaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import { aPayment, aPaymentLink, aPerson, aRefund, aVisit } from "../fixtures/index.ts";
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
  amount_paid: number;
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
  const unpaid = { amount_paid: 0, status: "created", order_id: null };
  const link = { id, reference_id: reference, amount: AMOUNT, ...unpaid, ...over };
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
    // As loosely as a search may: one whose reference only begins the same is listed too.
    linksUnder: (reference: string) =>
      call("list", () => links.filter((each) => each.reference_id.startsWith(reference)).map((each) => ({ ...each }))),
    paymentLink: (id: string) => call("read", () => ({ ...byId(id) })),
    cancelPaymentLink: (id: string) =>
      call("cancel", () => {
        const link = byId(id);
        // As Razorpay's documents say: one paid in part is refused too.
        if (link.status !== "created") throw new ProviderError(400, "BAD_REQUEST_ERROR", `link is ${link.status}`);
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
const addOnLink = (amount: number) =>
  aPaymentLink({
    add_on_appointment_id: visit,
    add_on: "dye",
    amount,
    refused_at: NOW.toISOString(),
    ...neverMade,
  });
/** Another client's fitted visit, with its link's row, older than the one under test. */
const another = async (over: { razorpay_link_id: string | null; paid_at?: string }) => {
  const person = (await aPerson({ name: "Neel Bose" })).id ?? "";
  const other =
    (await aVisit({ person_id: person, type: "first_fit", status: "completed", one_visit: "fitted" })).id ?? "";
  const before = new Date(NOW.getTime() - MINUTE).toISOString();
  await aPaymentLink({ appointment_id: other, reference: null, sent_at: null, created_at: before, ...over });
};
const settledAt = () =>
  env.DB.prepare("SELECT razorpay_cancelled_at FROM payment_links WHERE appointment_id = ?1")
    .bind(visit)
    .first<string>("razorpay_cancelled_at");
const settleNow = () =>
  env.DB.prepare("UPDATE payment_links SET razorpay_cancelled_at = ?2 WHERE appointment_id = ?1")
    .bind(visit, clock.toISOString())
    .run();
/** The database, with `work` done before the first call to it after Razorpay is asked `name`; that call ends as `falls` says. */
const justAfter = (name: string, work: () => Promise<unknown>) => {
  const ends = falls;
  let isNext = false;
  let isDone = false;
  falls = (call) => {
    isNext ||= call === name;
    return ends(call);
  };
  return interruptedDb(async () => {
    if (isNext && !isDone) {
      isDone = true;
      await work();
    }
    return "answered" as const;
  });
};
/** An alert that asked ops to make the visit's link by hand: refused, or failed as often as it is tried. */
const askedForOne = (key = "payment_link") =>
  env.DB.prepare(
    `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at, told_at, last_told_at)
     VALUES (?1, ?2, 'Send the client a payment link', 1, ?3, ?3, ?3, ?3)`,
  )
    .bind(crypto.randomUUID(), `${key}:${visit}`, NOW.toISOString())
    .run();
/** The open alerts about payment links; a lost call may leave the cron one of its own. */
const openAlerts = async () =>
  (
    await env.DB.prepare(
      "SELECT key FROM alerts WHERE resolved_at IS NULL AND (key LIKE 'payment_link%' OR key LIKE 'paid_elsewhere%') ORDER BY key",
    ).all<{ key: string }>()
  ).results.map(({ key }) => key);
/** The client pays part of the link, as one made by hand may allow. */
const payPart = (link: Held) => {
  Object.assign(link, { status: "partially_paid", amount_paid: 10_000, order_id: `order_${link.id}` });
};
/** The client pays the link, or the `last` of it; its payment as Razorpay tells of it. */
const pay = (link: Held, last = link.amount) => {
  link.status = "paid";
  link.amount_paid = link.amount;
  link.order_id = `order_${link.id}`;
  return () =>
    deliverRazorpay(
      {
        ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
        payload: {
          payment_link: { entity: { ...link } },
          payment: {
            entity: {
              ...{ id: `pay_${link.id}`, entity: "payment", amount: last, currency: "INR", status: "captured" },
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
const inPart = (link: Held) => `${twice(link)}:part`;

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
    expect([link.status, asked, await openAlerts()]).toEqual(["cancelled", ["list", "cancel"], []]);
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

  it.each([
    [AMOUNT, "payment_link"],
    [AMOUNT - 50_000, "payment_link_failed"],
  ])("has one made by hand for %i, as %s asked, closed, or told of once paid", async (amount, key) => {
    await ourLink({ ...neverMade, refused_at: NOW.toISOString() });
    await askedForOne(key);
    const [open, paid] = [heldAt(visit, { amount }), heldAt(visit, { amount })];
    pay(paid);
    await byUpi();
    await cron();
    expect([open.status, await openAlerts()]).toEqual(["cancelled", [twice(paid)]]);
  });

  it.each([ADD_ON, AMOUNT])("leaves an add-on's link for %i, made by hand, alone, open or paid", async (amount) => {
    await ourLink({ ...neverMade, refused_at: NOW.toISOString() });
    await addOnLink(amount);
    await askedForOne();
    const [open, paid] = [heldAt(visit, { amount }), heldAt(visit, { amount })];
    const word = pay(paid);
    await byUpi();
    await cron();
    await word();
    expect([open.status, await openAlerts()]).toEqual(["created", []]);
  });

  it("has one by hand for neither's amount left open beside an add-on, and told of once paid", async () => {
    await ourLink({ ...neverMade, refused_at: NOW.toISOString() });
    await addOnLink(ADD_ON);
    await askedForOne();
    const link = heldAt(visit, { amount: AMOUNT - 50_000 });
    await byUpi();
    await cron();
    expect([link.status, await openAlerts()]).toEqual(["created", []]);
    await pay(link)();
    expect(await openAlerts()).toEqual([twice(link)]);
  });

  it("leaves a link alone that Razorpay lists under a reference like its own", async () => {
    await ourLink(neverMade);
    const other = heldAt(`${OURS}-2`);
    await byUpi();
    await cron();
    expect(other.status).toBe("created");
  });

  it("is not one whose own link paid it: nothing is closed, and nobody told", async () => {
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    await pay(link)();
    asked = [];
    await cron();
    expect([asked, told]).toEqual([[], []]);
  });

  it("is asked about for as long as its link may be open, and no longer", async () => {
    await ourLink({ razorpay_link_id: heldAt(OURS).id });
    await byUpi();
    later(32 * 24 * 60);
    await cron();
    expect(asked).toEqual([]);
  });

  it("is asked about in its turn, however many wait that Razorpay cannot say of", async () => {
    for (let nth = 0; nth < 3; nth += 1)
      await another({ razorpay_link_id: `plink_lost_${String(nth)}`, paid_at: NOW.toISOString() });
    const link = heldAt(OURS);
    await ourLink({ razorpay_link_id: link.id });
    await byUpi();
    await cron();
    later(5);
    await cron();
    expect(link.status).toBe("cancelled");
  });

  it("keeps no other client waiting for a link, where its own was never made", async () => {
    for (let nth = 0; nth < 5; nth += 1) await another({ razorpay_link_id: null, paid_at: NOW.toISOString() });
    await ourLink(neverMade);
    await cron();
    expect(links.map(({ reference_id }) => reference_id)).toEqual([OURS]);
  });

  it.each([
    ["is paid", () => byUpi()],
    [
      "is closed with its visit",
      () =>
        env.DB.prepare("UPDATE payment_links SET cancelled_at = '2026-09-22' WHERE appointment_id = ?1")
          .bind(visit)
          .run(),
    ],
  ])("has no link made where it %s as Razorpay makes another client's", async (_, ends) => {
    await another({ razorpay_link_id: null });
    await ourLink(neverMade);
    await cron(justAfter("create", ends));
    expect(asked.filter((each) => each === "create")).toHaveLength(1);
  });

  it("keeps an alert from a try still under way open no longer than that try", async () => {
    await ourLink(neverMade);
    await byUpi();
    await cron();
    expect(await settledAt()).toBeNull();
    await askedForOne();
    later(5);
    await cron();
    expect([await settledAt(), await openAlerts()]).toEqual([clock.toISOString(), []]);
  });

  it("has a link closed that lands just as its row is settled", async () => {
    await ourLink(neverMade);
    await byUpi();
    later(5);
    const landing = justAfter("list", () =>
      env.DB.prepare("UPDATE payment_links SET razorpay_link_id = ?2 WHERE appointment_id = ?1")
        .bind(visit, heldAt(OURS).id)
        .run(),
    );
    await cron(landing);
    expect(await settledAt()).toBeNull();
    later(5);
    await cron();
    expect(links.map(({ status }) => status)).toEqual(["cancelled"]);
  });

  it("is told of to nobody where it was settled as Razorpay could not say", async () => {
    await ourLink({ razorpay_link_id: heldAt(OURS).id });
    await byUpi();
    falls = () => "unmade";
    await cron(justAfter("read", settleNow));
    expect(told).toEqual([]);
  });

  it("leaves ops asked for its link where the payment was not written", async () => {
    await ourLink(neverMade);
    await askedForOne();
    // The same reference, recorded by hand for an order after this one looked for it.
    const beside = interruptedDb(async (nth) => {
      if (nth === 3) await aPayment({ razorpay_payment_id: `${MANUAL_MARK}412345678911`, appointment_id: null });
      return "answered" as const;
    });
    expect(await byUpi(beside)).toEqual({ kind: "reference_used" });
    expect(await openAlerts()).toEqual([`payment_link:${visit}`]);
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

  it.each([
    ["it is recorded", () => byUpi()],
    ["its row is settled", () => byUpi().then(settleNow)],
  ])("has a link that lands as %s closed by the cron, where the first cancel is lost", async (_, recorded) => {
    await ourLink(neverMade);
    falls = (call) => (call === "cancel" || call === "read" ? "unmade" : "answered");
    // The payment is recorded while Razorpay makes the link: the row is paid as the link is kept.
    await cron(justAfter("create", recorded));
    expect(links.map(({ status }) => status)).toEqual(["created"]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM pay_links").first("n")).toBe(0);
    falls = () => "answered";
    later(5);
    await cron();
    expect([links.map(({ status }) => status), await openAlerts()]).toEqual([["cancelled"], []]);
  });

  it("has one made by hand closed though no alert asked for it, its own having run out", async () => {
    await ourLink({ razorpay_link_id: heldAt(OURS, { status: "expired" }).id });
    const byHand = heldAt(visit);
    await byUpi();
    await cron();
    expect([byHand.status, await openAlerts()]).toEqual(["cancelled", []]);
  });

  describe("with a link made by hand that was paid in part", () => {
    let link: Held;

    beforeEach(async () => {
      await ourLink({ razorpay_link_id: heldAt(OURS).id });
      link = heldAt(visit);
    });

    it("is told of once, and again once the rest is paid", async () => {
      payPart(link);
      await byUpi();
      await cron();
      later(5);
      await cron();
      expect([await openAlerts(), told.length]).toEqual([[inPart(link)], 1]);
      await pay(link, AMOUNT - 10_000)();
      expect([await openAlerts(), told.length]).toEqual([[twice(link), inPart(link)], 2]);
    });

    it("is not told of a part that has gone back, and is once the rest is paid", async () => {
      payPart(link);
      await byUpi();
      const part = { razorpay_order_id: link.order_id, appointment_id: visit, amount: 10_000 };
      const { id = "" } = await aPayment({ ...part, status: "refunded", refunded_amount: 10_000 });
      await aRefund({ payment_id: id, amount: 10_000, status: "processed" });
      await aPayment({ ...part, status: "failed" });
      await cron();
      expect(told).toEqual([]);
      await pay(link, AMOUNT - 10_000)();
      expect(await openAlerts()).toEqual([twice(link)]);
    });

    it.each(["expired", "cancelled"])("is told of where the link is %s since", async (status) => {
      payPart(link);
      link.status = status;
      await byUpi();
      await cron();
      expect(await openAlerts()).toEqual([inPart(link)]);
    });

    it("is told of where the part is paid just before the link would be cancelled", async () => {
      falls = (call) => {
        if (call === "cancel" && links[0]?.status === "cancelled") payPart(link);
        return "answered";
      };
      await byUpi();
      await cron();
      expect([link.status, await openAlerts()]).toEqual(["partially_paid", [inPart(link)]]);
    });

    it("is told of by the next run, where the first was cut off before it told", async () => {
      payPart(link);
      await byUpi();
      await cron(justAfter("cancel", () => Promise.reject(new Error("D1_ERROR: network connection lost"))));
      expect([await settledAt(), told]).toEqual([null, []]);
      later(5);
      await cron();
      expect(await openAlerts()).toEqual([inPart(link)]);
    });
  });

  it("is told of nothing where an add-on's link made by hand is paid off in parts", async () => {
    await ourLink({ razorpay_link_id: heldAt(OURS).id });
    await addOnLink(ADD_ON);
    const link = heldAt(visit, { amount: ADD_ON });
    await byUpi();
    await cron();
    await pay(link, ADD_ON - 10_000)();
    expect(told).toEqual([]);
  });

  it("is left as it is where no payment is taken online", async () => {
    await ourLink({ razorpay_link_id: heldAt(OURS).id });
    await byUpi();
    const payments = createPaymentsProvider("none", null, { fetch, log: createLogger() });
    const deps = { ...dependencies(), payments, log: createLogger() };
    expect(await settlePaidAnotherWay(env.DB, deps, clock, createCallBudget(40))).toBe(0);
    expect([await settledAt(), told]).toEqual([null, []]);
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
        if (chance(0.5)) await askedForOne();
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
          if (open?.reference_id === visit && chance(0.5)) payPart(open);
          else if (open !== undefined && isRecorded) words.push(pay(open));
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
      const parts = links.filter((each) => each.status === "partially_paid").map(inPart);
      expect(await openAlerts(), where).toEqual([...paid, ...parts].sort());
    },
  );
});
