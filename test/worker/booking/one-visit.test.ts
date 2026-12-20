// A consultation and fit in one visit, at the visit (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md):
// the technician's card offers the products by name, their piece step records the one the client chose or that they
// decided against it, and closing the visit as done sends the client a Razorpay payment link, which Razorpay's
// webhook then says is paid. NOW is Monday 21 September 2026, 12 noon in India; the visit is today at 13:00. Every
// name, number and price is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { createLogger } from "../../../src/log.ts";
import { closedIfSentBy } from "../../../src/policy/one-visit.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { createPaymentsProvider, type PaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import type { Settings } from "../../../src/config/settings.ts";
import { A_REFERENCE, captureLogs, LOCAL_CONFIG, LOCAL_SETTINGS, markDatabase, NOW } from "../helpers.ts";
import { clientSignsOff, IMRAN, JOB, PERSON, working, type Working } from "../job-fixtures.ts";
import {
  NATURAL,
  TWO_WEEKS_ON,
  END_OF_DAY,
  path,
  A_PIECE,
  oneVisit,
  toThePiece,
  closeAsDone,
  linkRow,
} from "./one-visit-fixtures.ts";
import { aHold } from "../fixtures/index.ts";

/** Staging's messaging, texting only the handsets named. */
const allowing = (...handsets: string[]): Partial<Settings> => ({
  messaging: { ...LOCAL_SETTINGS.messaging, allowlist: handsets },
});

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

/** The cron's job that asks again for a link a close could not have made, on its own. */
const linksJob = (job: Working) =>
  runCronJobs(
    CRON_JOBS.filter((cronJob) => cronJob.name === "payment_links"),
    { env, deps: job.deps, config: LOCAL_CONFIG, log: createLogger() },
  );

const visitRow = () => env.DB.prepare("SELECT type, tier, one_visit FROM appointments WHERE id = ?1").bind(JOB).first();

describe("the technician's card", () => {
  it("names the products the client may choose, never a price, and runs the first fit's steps and the profile", async () => {
    const job = await oneVisit();
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<Record<string, unknown>>();
    expect(card).toMatchObject({
      type: "first_fit",
      one_visit: true,
      badge: "at_visit",
      // The first fit's, the client's choice first, with their hair profile once the product is fitted (ADR 0106).
      steps: ["before_photos", "piece", "checklist", "consumables", "profile", "after_photos", "sign_off", "outcome"],
      products: [
        { tier: "standard", name: "First fit" },
        { tier: "natural", name: "Mane Man Natural" },
      ],
      payment_link: null,
      client_choice: null,
    });
    // The consultation's checklist, then the fit's: measure and explain, then fit.
    const checklist = (card.checklist as { id: string }[]).map((item) => item.id);
    expect(checklist.slice(0, 3)).toEqual(["scalp_checked", "measurements_taken", "options_shown"]);
    expect(checklist).toContain("piece_set");
    // The consultation's alone, for a client who decides against the fit.
    const ifDeclined = (card.checklist_if_declined as { id: string }[]).map((item) => item.id);
    expect(ifDeclined).toEqual(["scalp_checked", "measurements_taken", "options_shown"]);
    expect(JSON.stringify(card)).not.toContain("4500000");
  });

  it("takes the consultation's items on the checklist step, as well as the fit's", async () => {
    const job = await oneVisit();
    await job.workTo("piece");
    await job.post(path("piece"), { ...A_PIECE, product: NATURAL.tier }, "event-piece-01");
    const answer = await job.post(path("checklist"), { done: ["measurements_taken", "piece_set"] }, "event-cl-01");
    expect(answer.status).toBe(202);
  });

  // The choice comes first, so the checklist after it knows whether anything is fitted.
  it("takes the client's choice before the checklist, and says on the card what they chose", async () => {
    const job = await oneVisit();
    await job.workTo("piece");
    const early = await job.post(path("checklist"), { done: ["scalp_checked"] }, "event-cl-early");
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ error: { code: "out_of_order", fields: ["piece"] } });

    await job.post(path("piece"), { declined: true }, "event-piece-01");
    expect(await (await job.get(`/api/tech/jobs/${JOB}`)).json()).toMatchObject({ client_choice: { declined: true } });
    expect((await job.post(path("checklist"), { done: ["scalp_checked"] }, "event-cl-01")).status).toBe(202);
  });

  it("calls any other first fit by its own steps, with no products and its own badge", async () => {
    const job = await working("first_fit");
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json();
    expect(card).toMatchObject({
      one_visit: false,
      badge: "prepaid",
      products: [],
      payment_link: null,
      client_choice: null,
      checklist_if_declined: [],
    });
  });
});

describe("the piece step of a one visit", () => {
  it("records the product the client chose with the piece fitted", async () => {
    const job = await oneVisit();
    expect((await toThePiece(job, { ...A_PIECE, product: NATURAL.tier })).status).toBe(202);
    const step = await env.DB.prepare("SELECT body FROM job_events WHERE kind = 'piece'").first<{ body: string }>();
    expect(JSON.parse(step?.body ?? "{}")).toMatchObject({ piece_code: A_PIECE.piece_code, product: NATURAL.tier });
  });

  // The visit is booked as the standard first fit; the piece is worn as long as the product the client chose lasts.
  it("records the piece due by the life of the product the client chose, not the one the visit was booked under", async () => {
    const job = await oneVisit();
    await env.DB.prepare("UPDATE packages SET replace_after_months = 4 WHERE code = ?1").bind(NATURAL.tier).run();
    expect((await toThePiece(job, { ...A_PIECE, product: NATURAL.tier })).status).toBe(202);
    const piece = await env.DB.prepare("SELECT fitted_at, replacement_due_at FROM pieces WHERE piece_code = ?1")
      .bind(A_PIECE.piece_code)
      .first();
    expect(piece).toEqual({ fitted_at: "2026-09-21", replacement_due_at: "2027-01-21" });
  });

  it("refuses a product not offered on the visit's day, and a piece with none", async () => {
    const job = await oneVisit();
    await job.workTo("piece");
    for (const [body, field] of [
      [{ ...A_PIECE, product: "platinum" }, "product"],
      [A_PIECE, "product"],
      [{ ...A_PIECE, product: NATURAL.tier, failure_reason: "Torn" }, "failure_reason"],
    ] as const) {
      const answer = await job.post(path("piece"), body, `event-piece-${field}`);
      expect(answer.status).toBe(400);
      expect((await answer.json<{ error: { fields: string[] } }>()).error.fields).toContain(field);
    }
  });

  it("refuses a product, or a decision against the fit, on any other visit", async () => {
    const job = await working("first_fit");
    await job.workTo("consumables");
    await job.post(path("consumables"), { items: [], short_reason: "other" }, "event-consumables-01");
    for (const body of [{ declined: true }, { ...A_PIECE, product: "standard" }]) {
      const answer = await job.post(path("piece"), body, `event-piece-${String(Object.keys(body).length)}`);
      expect(answer.status).toBe(400);
    }
  });
});

describe("closing a one visit the client was fitted at", () => {
  it("makes it the product's visit and texts the client its payment link, once however often it lands", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });

    expect((await closeAsDone(job)).status).toBe(202);
    expect(await closeAsDone(job).then((answer) => answer.json())).toMatchObject({ replayed: true });

    expect(await visitRow()).toEqual({ type: "first_fit", tier: NATURAL.tier, one_visit: "fitted" });
    // The product as a hair system, and a reference a person can read, not the visit's ID.
    expect(payments.made.links).toEqual([
      {
        amount: NATURAL.amount,
        reference: A_REFERENCE,
        description: "Mane Man · visit of Mon 21 Sep",
        customer: { name: "Rohit Malhotra", contact: "+919810000001" },
        notes: { appointment_id: JOB, person_id: PERSON },
        closesAt: END_OF_DAY,
        notify: true,
      },
    ]);
    expect(await linkRow()).toMatchObject({ tier: NATURAL.tier, amount: NATURAL.amount, made: 1, paid_at: null });
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json();
    const url = expect.stringMatching(/^https:\/\/rzp\.io\//) as string;
    expect(card).toMatchObject({ payment_link: { url, paid: false, closed: false } });
    // Past its close, the card says so, as the Tasks board does; paid, it is never closed.
    await env.DB.prepare("UPDATE payment_links SET closes_at = ?1").bind(NOW.toISOString()).run();
    const past = await (await job.get(`/api/tech/jobs/${JOB}`)).json();
    expect(past).toMatchObject({ payment_link: { paid: false, closed: true } });
    // One from before links kept a close has closed the committed days after it was sent.
    const sentAt = (at: string) =>
      env.DB.prepare("UPDATE payment_links SET closes_at = NULL, sent_at = ?1").bind(at).run();
    await sentAt(closedIfSentBy(NOW).toISOString());
    expect(await (await job.get(`/api/tech/jobs/${JOB}`)).json()).toMatchObject({ payment_link: { closed: true } });
    await sentAt(NOW.toISOString());
    expect(await (await job.get(`/api/tech/jobs/${JOB}`)).json()).toMatchObject({ payment_link: { closed: false } });
    await env.DB.prepare("UPDATE payment_links SET paid_at = ?1").bind(NOW.toISOString()).run();
    const paid = await (await job.get(`/api/tech/jobs/${JOB}`)).json();
    expect(paid).toMatchObject({ payment_link: { paid: true, closed: false } });
  });

  // At launch with no online payment: the hair system is paid by UPI at the visit, and ops record it (ADR 0209).
  it("owes the product's price by UPI at the visit, with no link, while online payment is off", async () => {
    const payments = createPaymentsProvider("none", null, { fetch, log: createLogger() });
    const job = await oneVisit({ payments });
    await aHold({
      id: "hold-1",
      person_id: PERSON,
      technician_id: IMRAN,
      type: "first_fit",
      date: "2026-09-21",
      state: "booked",
      appointment_id: JOB,
      one_visit: 1,
    });
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });

    expect((await closeAsDone(job)).status).toBe(202);
    expect(await linkRow()).toBeNull();
    const hold = await env.DB.prepare("SELECT pay_at_visit, amount FROM slot_holds WHERE id = 'hold-1'").first();
    expect(hold).toEqual({ pay_at_visit: 1, amount: NATURAL.amount });
  });

  // A link took payment, and Razorpay kept reminding the client, however long it went unpaid.
  it("closes the payment link at the end of the day it was sent, and the task for the money owed says so", async () => {
    const job = await oneVisit();
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await closeAsDone(job);
    const owed = async (at: Date) =>
      (await outstandingTasks(env.DB, at, TASK_SLA_HOURS)).tasks.find((task) => task.group === "payment_owed")?.detail;

    // The task reads "<state> <paise> <link address> <product>".
    const reads = (state: string) =>
      new RegExp(`^${state} ${String(NATURAL.amount)} https://rzp\\.io/i/\\S+ Mane Man Natural$`);
    expect(await owed(new Date(END_OF_DAY.getTime() - 60_000))).toMatch(reads("sent"));
    expect(await owed(END_OF_DAY)).toMatch(reads("closed"));
  });

  // On staging a test record's made-up number, very likely a stranger's, was texted "pay Rs. 30,000".
  it("makes, but never texts, a payment link to a number off the staging allowlist", async () => {
    const logs = captureLogs();
    const payments = createStubPayments();
    const job = await oneVisit({ payments }, allowing("+919810000777"));
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await closeAsDone(job);

    expect(payments.made.links).toMatchObject([{ customer: { contact: "+919810000001" }, notify: false }]);
    // Made all the same, for ops to send from the client's Payments tab.
    expect(await linkRow()).toMatchObject({ made: 1 });
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ event: "payment_link_not_texted", appointment_id: JOB }),
    );
  });

  it("texts the link on staging to a number on the allowlist", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments }, allowing("+919810000001"));
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await closeAsDone(job);
    expect(payments.made.links).toMatchObject([{ notify: true }]);
  });

  it("is owed on the Tasks board until it is paid", async () => {
    const job = await oneVisit();
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await closeAsDone(job);
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    expect(tasks.filter((task) => task.group === "payment_owed")).toMatchObject([
      {
        person: { id: PERSON, name: "Rohit Malhotra" },
        detail: expect.stringMatching(
          new RegExp(`^sent ${String(NATURAL.amount)} https://rzp\\.io/i/\\S+ Mane Man Natural$`),
        ) as string,
      },
    ]);
  });

  // The phone's outbox is one queue for every job, so a close that did not land would hold the rest of the day.
  it("lands while Razorpay cannot be reached, and the cron sends the link once it can", async () => {
    const stub = createStubPayments();
    let reachable = false;
    const payments: PaymentsProvider = {
      ...stub,
      createPaymentLink: (link) => (reachable ? stub.createPaymentLink(link) : Promise.reject(new Error("timeout"))),
    };
    const job = await oneVisit({ payments });
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });

    expect((await closeAsDone(job)).status).toBe(202);
    expect(await linkRow()).toMatchObject({ made: 0, sent_at: null });
    await linksJob(job);
    expect(await linkRow()).toMatchObject({ made: 0, sent_at: null });

    reachable = true;
    await linksJob(job);
    expect(stub.made.links).toHaveLength(1);
    expect(await linkRow()).toMatchObject({ made: 1 });
    await linksJob(job);
    expect(stub.made.links).toHaveLength(1);
  });

  // Razorpay made and texted the link, and its answer never came: the next ask is refused for the same reference.
  it("keeps the link a try whose answer never came made, rather than calling it refused", async () => {
    const stub = createStubPayments();
    let answerLost = true;
    const payments: PaymentsProvider = {
      ...stub,
      createPaymentLink: async (link) => {
        const made = await stub.createPaymentLink(link);
        if (!answerLost) return made;
        answerLost = false;
        throw new Error("The operation was aborted due to timeout");
      },
    };
    const job = await oneVisit({ payments });
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    expect((await closeAsDone(job)).status).toBe(202);
    expect(await linkRow()).toMatchObject({ made: 0 });

    await linksJob(job);
    expect(stub.made.links).toHaveLength(1);
    expect(await linkRow()).toMatchObject({ made: 1 });
    expect(job.deps.alerts).toEqual([]);
    // The link kept goes on WhatsApp too, as one just made does (docs/decisions/0300-payment-links-on-whatsapp.md).
    const whatsApp = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM pay_links l JOIN outbound_messages m ON m.subject_id = l.id
       WHERE l.subject_kind = 'payment_link' AND m.kind = 'payment_link'`,
    ).first<number>("n");
    expect(whatsApp).toBe(1);
  });

  // A link written before links had a reference may already be at Razorpay under the visit's ID: a new reference
  // would make it a second link, and the client could pay twice.
  it("asks for a link written before links had a reference under the visit's ID", async () => {
    const stub = createStubPayments();
    let reachable = false;
    const payments: PaymentsProvider = {
      ...stub,
      createPaymentLink: (link) => (reachable ? stub.createPaymentLink(link) : Promise.reject(new Error("timeout"))),
    };
    const job = await oneVisit({ payments });
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await closeAsDone(job);
    await env.DB.prepare(
      "UPDATE payment_links SET reference = NULL, reference_year = NULL, reference_number = NULL",
    ).run();

    reachable = true;
    await linksJob(job);
    expect(stub.made.links.map((link) => link.reference)).toEqual([JOB]);
  });

  it("tells ops once when Razorpay refuses the link, with the visit's ID to make one by hand, and asks no more", async () => {
    let asked = 0;
    const refusing: PaymentsProvider = {
      ...createStubPayments(),
      createPaymentLink: () => {
        asked += 1;
        return Promise.reject(new ProviderError(400, "BAD_REQUEST_ERROR", "Payment links are off"));
      },
    };
    const job = await oneVisit({ payments: refusing });
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });

    expect((await closeAsDone(job)).status).toBe(202);
    await linksJob(job);
    expect(asked).toBe(1);
    expect(job.deps.alerts).toHaveLength(1);
    expect(job.deps.alerts[0]).toContain(`Use the visit's reference, ${JOB}.`);
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    expect(tasks.find((task) => task.group === "payment_owed")?.detail).toBe(
      `refused ${String(NATURAL.amount)} - Mane Man Natural`,
    );
  });

  it("names the hair system, not its code, when the book has no price for it that day", async () => {
    const job = await oneVisit();
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await env.DB.prepare(
      "DELETE FROM price_book WHERE item = 'hair_system' AND tier IN (SELECT code FROM hair_systems WHERE product = ?1)",
    )
      .bind(NATURAL.tier)
      .run();

    expect((await closeAsDone(job)).status).toBe(202);
    expect(job.deps.alerts).toHaveLength(1);
    expect(job.deps.alerts[0]).toContain("Price Mane Man Natural in the price book");
  });

  it("sends nothing for a close under the ID of a step that landed before, the visit still open", async () => {
    const job = await oneVisit();
    await job.workTo("piece");
    await job.post(path("piece"), { ...A_PIECE, product: NATURAL.tier }, "event-piece-01");
    await clientSignsOff(JOB);
    expect((await closeAsDone(job, "event-piece-01")).status).toBe(202);
    expect(await linkRow()).toBeNull();
    const visit = env.DB.prepare("SELECT one_visit FROM appointments WHERE id = ?1").bind(JOB);
    expect(await visit.first("one_visit")).toBe("booked");
  });

  it("sends nothing for a visit closed partly done, which stays to be decided", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    await toThePiece(job, { ...A_PIECE, product: NATURAL.tier });
    await job.post(path("outcome"), { outcome: "partial", reason: "client_stopped_it" }, "event-outcome-01");
    expect(payments.made.links).toEqual([]);
    expect(await visitRow()).toMatchObject({ one_visit: "booked" });
  });
});

describe("closing a one visit the client decided against", () => {
  it("makes it a consultation, with nothing charged or sent", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    expect((await toThePiece(job, { declined: true })).status).toBe(202);
    expect((await closeAsDone(job)).status).toBe(202);

    expect(await visitRow()).toEqual({ type: "consultation", tier: "standard", one_visit: "declined" });
    expect(payments.made.links).toEqual([]);
    expect(await linkRow()).toBeNull();
  });

  it("closes with no after photographs, since nothing was fitted", async () => {
    const job = await oneVisit({ payments: createStubPayments() });
    await job.workTo("piece");
    await job.post(path("piece"), { declined: true }, "event-piece-01");
    await job.post(path("checklist"), { done: [] }, "event-checklist-01");
    await job.post(path("consumables"), { items: [], short_reason: "other" }, "event-consumables-01");
    expect((await closeAsDone(job)).status).toBe(202);
    expect(await visitRow()).toMatchObject({ one_visit: "declined" });
  });
});

// The client chose the product and books the fit for another day (docs/decisions/0247-the-steps-left.md).
describe("a one visit whose fit the client books for another day", () => {
  const later = async (job: Working) => {
    await job.workTo("piece");
    const answer = await job.post(path("piece"), { product: NATURAL.tier, fit_later: true }, "event-piece-01");
    await job.post(path("checklist"), { done: [] }, "event-checklist-01");
    // Nothing fitted, so nothing used asks no reason.
    expect((await job.post(path("consumables"), { items: [] }, "event-consumables-01")).status).toBe(202);
    return answer;
  };

  it("closes as a consultation going ahead, with nothing charged or sent, and ops see the pick", async () => {
    const payments = createStubPayments();
    const job = await oneVisit({ payments });
    expect((await later(job)).status).toBe(202);
    expect(await (await job.get(`/api/tech/jobs/${JOB}`)).json()).toMatchObject({
      client_choice: { product: NATURAL.tier, fit_later: true },
    });
    // Nothing fitted, so nothing photographed after: the close follows the consumables.
    const close = { outcome: "done", going_ahead: true };
    expect((await job.post(path("outcome"), close, "event-outcome-01")).status).toBe(202);

    expect(await visitRow()).toEqual({ type: "consultation", tier: "standard", one_visit: "declined" });
    expect(payments.made.links).toEqual([]);
    expect(await linkRow()).toBeNull();
    const kept = await env.DB.prepare("SELECT picked_tier FROM visit_outcomes WHERE appointment_id = ?1")
      .bind(JOB)
      .first();
    expect(kept).toEqual({ picked_tier: NATURAL.tier });

    const { tasks } = await outstandingTasks(env.DB, TWO_WEEKS_ON, TASK_SLA_HOURS);
    const task = tasks.find((one) => one.group === "first_fit_to_book");
    expect(task?.facts).toMatchObject({ group: "first_fit_to_book", picked: NATURAL.name });
  });

  it("is refused a product not on offer that day, and a close that contradicts it", async () => {
    const job = await oneVisit({ payments: createStubPayments() });
    await job.workTo("piece");
    const unknown = { product: "platinum", fit_later: true };
    expect((await job.post(path("piece"), unknown, "event-piece-01")).status).toBe(400);

    await later(job);
    const notGoingAhead = { outcome: "done", going_ahead: false };
    expect((await job.post(path("outcome"), notGoingAhead, "event-outcome-01")).status).toBe(400);
    const another = { outcome: "done", going_ahead: true, product: "standard" };
    expect((await job.post(path("outcome"), another, "event-outcome-02")).status).toBe(400);
    const lost = { outcome: "done", lost_reason: "price" };
    expect((await job.post(path("outcome"), lost, "event-outcome-03")).status).toBe(400);
  });

  // A fit taken back before the close charges nothing at it: ops check the charge and the kit.
  it("tells ops once when it takes back a hair system already recorded as fitted", async () => {
    const job = await oneVisit({ payments: createStubPayments() });
    await job.workTo("piece");
    const fitted = { ...A_PIECE, product: NATURAL.tier };
    expect((await job.post(path("piece"), fitted, "event-piece-01")).status).toBe(202);
    expect(job.deps.alerts).toEqual([]);

    const later = { product: NATURAL.tier, fit_later: true };
    expect((await job.post(path("piece"), later, "event-piece-02")).status).toBe(202);
    expect(job.deps.alerts).toHaveLength(1);
    expect(job.deps.alerts[0]).toContain(`nothing will be charged. Visit ${JOB}.`);
  });

  it("is refused on a visit that is no one visit", async () => {
    const job = await working("first_fit");
    await job.workTo("piece");
    const body = { product: NATURAL.tier, fit_later: true };
    expect((await job.post(path("piece"), body, "event-piece-01")).status).toBe(400);
  });
});
