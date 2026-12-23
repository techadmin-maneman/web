// Tasks' "Needs a hand" (src/routes/ops/alerts.ts): the alerts ops were told of, each until it is put right, marked
// done, or its work sent again. NOW is Monday 21 September 2026, 12 noon in India. Nothing here is a real person.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { refundLeftToOps } from "../../../src/domain/money/refunds.ts";
import type { AlertOnce } from "../../../src/domain/platform/alerts.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import { MAX_SEND_ATTEMPTS } from "../../../src/config/pipeline.ts";
import { syncLead } from "../../../src/queues/crm-sync.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import {
  appFor,
  captureLogs,
  fakeDependencies,
  fakeQueue,
  LOCAL_CONFIG,
  markDatabase,
  NOW,
  phaseOneLead,
  request,
  stubCrmThatFails,
} from "../helpers.ts";
import { enforce, listStaff, opsAs, person as staffPerson } from "./staff-fixtures.ts";
import { servedPincode } from "../app/client-profile-fixtures.ts";
import { insertJob, insertPerson } from "../tryon-fixtures.ts";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import { anAddress, aPayment, aPerson, aRefund, aTechnician, aVisit } from "../fixtures/index.ts";
import { MAX_SYNC_ATTEMPTS } from "../../../src/config/pipeline.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const MESSAGE = "22222222-2222-4222-8222-222222222221";
const VISIT = "22222222-2222-4222-8222-222222222222";

interface Listed {
  count: number;
  alerts: { id: string; kind: string; message: string; link: string | null; count: number; send_again: boolean }[];
}

let ops: App;
let alertOnce: AlertOnce;

const list = async (app: App = ops): Promise<Listed> => (await request(app, "/api/alerts")).json<Listed>();
const post = (path: string, bindings: Partial<Env> = {}, app: App = ops) =>
  request(app, path, { method: "POST", headers: { Origin: "https://maneman.test" } }, bindings);
const idOf = async (kind: string) => (await list()).alerts.find((alert) => alert.kind === kind)?.id ?? "";

/** A try-on's result that failed for good on its way to the client, as the messaging consumer leaves one. */
async function failedMessage(): Promise<void> {
  await insertPerson(PERSON, "+919810000001", "Rohit Malhotra");
  await insertJob({ id: "job", state: "ready", result_key: "results/job.png" });
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at, attempts, last_error)
     VALUES (?1, ?2, ?3, 'tryon_result', 'job', 'failed', ?2, ?4, 'HTTP 503')`,
  )
    .bind(MESSAGE, NOW.toISOString(), PERSON, MAX_SEND_ATTEMPTS)
    .run();
  await alertOnce({
    key: `message_failed:${MESSAGE}`,
    message: `Message ${MESSAGE} (tryon_result) failed after 4 attempts: HTTP 503`,
    link: `/clients/${PERSON}`,
  });
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  const deps = fakeDependencies();
  alertOnce = deps.alertOnce;
  ops = appFor("local", deps, {}, "ops");
});

describe("the open alerts on Tasks", () => {
  it("lists those ops were told of, the longest open first, and says which can be sent again", async () => {
    await failedMessage();
    await alertOnce({ key: `invoice_refused:${VISIT}`, message: "Books refused the invoice.", link: "/tasks" });

    const listed = await list();

    expect(listed.count).toBe(2);
    expect(listed.alerts).toMatchObject([
      { kind: "message_failed", link: `/clients/${PERSON}`, count: 1, send_again: true },
      { kind: "invoice_refused", message: "Books refused the invoice.", send_again: false },
    ]);
  });

  // "Visit has no price to invoice" fired for weeks without saying whose visit; a kit read "technician's kit".
  it("says whose visit an alert is about and on what day, and names a kit by its technician", async () => {
    const { id: visit } = await aVisit({ window_start: "2026-10-20T04:30:00.000Z" });
    const { id: imran } = await aTechnician();
    await alertOnce({ key: `invoice_unpriced:${visit}`, message: `Raise visit ${visit}'s invoice in Books by hand.` });
    await alertOnce({ key: `kit_short:${imran}`, message: `technician ${imran}'s kit is short for tomorrow.` });

    const { alerts } = await list();
    expect(alerts).toMatchObject([
      { kind: "invoice_unpriced", about: "Rohit Malhotra's visit on 20 Oct 2026" },
      { kind: "kit_short", message: "Imran Qureshi's kit is short for tomorrow.", about: null },
    ]);
  });

  it("leaves out one not yet told, waiting for its third sighting, and one already put right", async () => {
    await alertOnce({ key: "books_payment_failed:pay-1", message: "Books failed.", after: 3 });
    await alertOnce({ key: "whatsapp_bridge", message: "The bridge is closed." });
    await fakeDependencies().resolveAlert("whatsapp_bridge");

    expect(await list()).toEqual({ count: 0, alerts: [] });
  });

  it("shows each department its own kinds once the Staff list is enforced", async () => {
    await failedMessage();
    await alertOnce({ key: `invoice_refused:${VISIT}`, message: "Books refused the invoice." });
    await listStaff("asha@maneman.in", ["finance:act:national"]);
    await enforce();

    const asFinance = await list(opsAs(staffPerson("asha@maneman.in")));

    expect(asFinance.alerts.map((alert) => alert.kind)).toEqual(["invoice_refused"]);
  });

  it("names and links a custom order's client on every alert about it only for who may see them there", async () => {
    await servedPincode("122018", "Gurgaon");
    const { id: client = "" } = await aPerson();
    await anAddress(client);
    const { id: visit = "" } = await aVisit({ person_id: client, window_start: "2026-10-20T04:30:00.000Z" });
    const order = "CU-0042";
    const paid = { payment: "pay-1", amount: 4_500_000 };
    const held = { invoice: "INV-7 (inv-7)", visit, held: "price_differs", total: 100, soldFor: 200 } as const;
    // Every alert raised about a custom order: those of its own kinds, then those of kinds other work shares.
    const told = {
      "custom_order_link:o": ALERT_WORDS.custom_order_link({ order, reason: "HTTP 503" }),
      "custom_order_payment_stranded:p": ALERT_WORDS.custom_order_payment_stranded({ ...paid, order }),
      "custom_order_po_not_drafted:o": ALERT_WORDS.custom_order_po_not_drafted({ order }),
      "custom_order_link_not_cancelled:o": ALERT_WORDS.custom_order_link_not_cancelled({ order, link: "plink-1" }),
      "custom_order_refund:o": refundLeftToOps("refused", `custom order ${order}`, paid.payment, paid.amount).message,
      "books_unapplied:p": ALERT_WORDS.books_order_left_off({ ...paid, order, invoice: "inv-1", books: "bp-1" }),
      "razorpay_payment_unheard:p": ALERT_WORDS.razorpay_payment_unheard({
        ...paid,
        paidFor: `custom order ${VISIT}`,
        next: "Its order follows.",
      }),
      "invoice_draft:one": ALERT_WORDS.invoice_draft({ ...held, orders: [order] }),
      "invoice_draft:two": ALERT_WORDS.invoice_draft({ ...held, orders: [order, "CU-0043"] }),
    };
    const link = `/clients/${client}/payments`;
    for (const [key, message] of Object.entries(told)) await alertOnce({ key, message, link });
    await alertOnce({ key: "storage_nearly_full", message: "Storage is nearly full.", link: "/settings/storage" });
    const readers = {
      "system@maneman.test": [],
      "elsewhere@maneman.test": ["clients_care:view:city:Mumbai"],
      "both@maneman.test": ["clients_care:view:city:Gurgaon"],
    } as const;
    for (const [email, clients] of Object.entries(readers)) {
      await listStaff(email, ["settings_system:view:national", "money:view:national", ...clients]);
    }
    await enforce();
    const readBy = (email: keyof typeof readers) => list(opsAs(staffPerson(email)));

    for (const email of ["system@maneman.test", "elsewhere@maneman.test"] as const) {
      const listed = await readBy(email);
      expect(listed.count).toBe(Object.keys(told).length + 1);
      expect(listed.alerts.flatMap((alert) => alert.link ?? [])).toEqual(["/settings/storage"]);
      for (const theirs of [client, "Rohit Malhotra"]) expect(JSON.stringify(listed)).not.toContain(theirs);
    }
    const { alerts } = await readBy("both@maneman.test");
    expect(alerts.filter((alert) => alert.link === link)).toHaveLength(Object.keys(told).length);
    expect(alerts.filter((alert) => alert.kind === "invoice_draft")).toMatchObject(
      Array(2).fill({ about: "Rohit Malhotra's visit on 20 Oct 2026" }),
    );
  });
});

describe("marking an alert done", () => {
  it("closes it under whoever did, and it leaves the list", async () => {
    await failedMessage();
    const id = await idOf("message_failed");

    expect((await post(`/api/alerts/${id}/resolve`)).status).toBe(204);

    expect((await list()).alerts).toEqual([]);
    expect(
      await env.DB.prepare(
        "SELECT action, actor, subject_kind, subject_id FROM audit_log WHERE action = 'alert.resolve'",
      )
        .all()
        .then((answer) => answer.results),
    ).toEqual([{ action: "alert.resolve", actor: "ops@localhost", subject_kind: "alert", subject_id: id }]);
    expect((await post(`/api/alerts/${id}/resolve`)).status).toBe(404);
  });

  it("records an erasure the CRM gave up on as done there, since ops blanked the record by hand", async () => {
    await env.DB.prepare(
      `INSERT INTO people (id, created_at, mobile_e164, name, erased_at, crm_erasure_attempts)
       VALUES (?1, ?2, '', '', ?2, ?3)`,
    )
      .bind(PERSON, NOW.toISOString(), MAX_SYNC_ATTEMPTS)
      .run();
    await alertOnce({ key: `crm_erasure:${PERSON}`, message: "Erasing failed." });

    expect((await post(`/api/alerts/${await idOf("crm_erasure")}/resolve`)).status).toBe(204);

    expect(
      await env.DB.prepare("SELECT crm_erased_at FROM people WHERE id = ?1").bind(PERSON).first("crm_erased_at"),
    ).toBe(NOW.toISOString());
  });

  it("stops quoting Books' refusal once ops mark it done, as a refused apply is never asked again", async () => {
    await aPerson({ id: PERSON, name: "Kabir Sethi" });
    const payment = await aPayment({ person_id: PERSON, books_refused: "Amount exceeds balance." });
    const other = await aPayment({ person_id: PERSON, books_refused: "Invoice is void." });
    await alertOnce({ key: `books_apply_refused:${payment.id ?? ""}`, message: "Books refused it." });

    expect((await post(`/api/alerts/${await idOf("books_apply_refused")}/resolve`)).status).toBe(204);

    const refused = (id: string | undefined) =>
      env.DB.prepare("SELECT books_refused FROM payments WHERE id = ?1").bind(id).first("books_refused");
    expect(await refused(payment.id)).toBeNull();
    expect(await refused(other.id)).toBe("Invoice is void.");
  });

  it("stops quoting Books' refusal of a refund once ops mark it done", async () => {
    await aPerson({ id: PERSON, name: "Kabir Sethi" });
    const payment = await aPayment({ person_id: PERSON });
    const refund = await aRefund({ payment_id: payment.id ?? "", books_refused: "Account is inactive." });
    await alertOnce({ key: `books_refund_refused:${refund.id ?? ""}`, message: "Books refused it." });

    expect((await post(`/api/alerts/${await idOf("books_refund_refused")}/resolve`)).status).toBe(204);
    expect(await env.DB.prepare("SELECT books_refused FROM refunds").first("books_refused")).toBeNull();
  });

  it("marks a payment settled in Books by hand once ops mark its task done, and one set against nothing not", async () => {
    await aPerson({ id: PERSON, name: "Kabir Sethi" });
    const inPart = { amount: 200_000, refunded_amount: 50_000, status: "partially_refunded" };
    const part = await aPayment({ person_id: PERSON, books_payment_id: "bp-71", ...inPart });
    const nothing = await aPayment({ person_id: PERSON, books_payment_id: "bp-72" });
    const nobody = await aPayment({ person_id: null });
    const recorded = await aPayment({ person_id: PERSON, books_payment_id: "bp-73" });
    const settledOnce = async (key: string, id: string | undefined) => {
      await alertOnce({ key: `${key}:${id ?? ""}`, message: "Settle it." });
      const open = await env.DB.prepare("SELECT id FROM alerts WHERE key = ?1 AND resolved_at IS NULL")
        .bind(`${key}:${id ?? ""}`)
        .first<string>("id");
      expect((await post(`/api/alerts/${open ?? ""}/resolve`)).status).toBe(204);
      return env.DB.prepare("SELECT books_settled_at FROM payments WHERE id = ?1").bind(id).first("books_settled_at");
    };
    expect(await settledOnce("books_unapplied", part.id)).toBe(NOW.toISOString());
    expect(await settledOnce("books_unapplied", nothing.id)).toBeNull();
    expect(await settledOnce("books_no_client", nobody.id)).toBe(NOW.toISOString());
    expect(await settledOnce("books_no_client", recorded.id)).toBeNull();
  });

  it("marks a refund recorded in Books by hand once ops mark its task done", async () => {
    const payment = await aPayment({ person_id: null, books_settled_at: NOW.toISOString() });
    const refund = await aRefund({ payment_id: payment.id ?? "" });
    const other = await aRefund({ payment_id: payment.id ?? "" });
    await alertOnce({ key: `books_refund_no_client:${refund.id ?? ""}`, message: "Record it." });

    expect((await post(`/api/alerts/${await idOf("books_refund_no_client")}/resolve`)).status).toBe(204);
    const settled = (id: string | undefined) =>
      env.DB.prepare("SELECT books_settled_at FROM refunds WHERE id = ?1").bind(id).first("books_settled_at");
    expect([await settled(refund.id), await settled(other.id)]).toEqual([NOW.toISOString(), null]);
  });

  it("asks Manage to record an erasure as done in the CRM, as any erasure does", async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, erased_at) VALUES (?1, ?2, '', '', ?2)",
    )
      .bind(PERSON, NOW.toISOString())
      .run();
    await alertOnce({ key: `crm_erasure:${PERSON}`, message: "Erasing failed." });
    const id = await idOf("crm_erasure");
    await listStaff("asha@maneman.in", ["customer_care:act:national"]);
    await listStaff("ravi@maneman.in", ["customer_care:manage:national"]);
    await enforce();

    expect((await post(`/api/alerts/${id}/resolve`, {}, opsAs(staffPerson("asha@maneman.in")))).status).toBe(403);
    expect(await env.DB.prepare("SELECT crm_erased_at FROM people").first("crm_erased_at")).toBeNull();
    expect((await post(`/api/alerts/${id}/resolve`, {}, opsAs(staffPerson("ravi@maneman.in")))).status).toBe(204);
  });

  it("is refused to someone outside the alert's department", async () => {
    await failedMessage();
    const id = await idOf("message_failed");
    await listStaff("asha@maneman.in", ["finance:act:national"]);
    await enforce();

    expect((await post(`/api/alerts/${id}/resolve`, {}, opsAs(staffPerson("asha@maneman.in")))).status).toBe(403);
  });
});

describe("sending again what an alert gave up on", () => {
  it("puts a failed message back on the queue and closes the alert; failing again, it is back on Tasks", async () => {
    await failedMessage();
    const queue = fakeQueue();

    expect(
      (await post(`/api/alerts/${await idOf("message_failed")}/send-again`, { MESSAGE_QUEUE: queue })).status,
    ).toBe(204);

    expect(queue.sent).toMatchObject([{ message_id: MESSAGE }]);
    expect(
      await env.DB.prepare("SELECT state, attempts, queued_at FROM outbound_messages WHERE id = ?1")
        .bind(MESSAGE)
        .first(),
    ).toEqual({ state: "queued", attempts: 0, queued_at: NOW.toISOString() });
    expect((await list()).alerts).toEqual([]);

    const failing = fakeDependencies({
      messaging: {
        send: () => Promise.resolve({ ok: false, transient: false, detail: "HTTP 400" }),
        connection: () => Promise.resolve({ open: true }),
      },
    });
    await sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps: failing, log: createLogger(), messageId: MESSAGE });

    expect(failing.alerts).toEqual([expect.stringContaining(`Send message ${MESSAGE}`) as string]);
    expect((await list()).alerts).toMatchObject([{ kind: "message_failed", count: 1 }]);
  });

  it("sends a lead the CRM gave up on again, and a later sync that reaches the CRM leaves nothing open", async () => {
    const leadId = await phaseOneLead();
    await env.DB.prepare("UPDATE leads SET sync_attempts = ?2 WHERE id = ?1")
      .bind(leadId, MAX_SYNC_ATTEMPTS - 1)
      .run();
    await syncLead(env.DB, fakeDependencies({ crm: stubCrmThatFails("Zoho 503") }), createLogger(), leadId);
    const queue = fakeQueue();

    expect((await post(`/api/alerts/${await idOf("crm_lead")}/send-again`, { CRM_QUEUE: queue })).status).toBe(204);

    expect(queue.sent).toMatchObject([{ lead_id: leadId }]);
    expect(
      await env.DB.prepare("SELECT sync_attempts FROM leads WHERE id = ?1").bind(leadId).first("sync_attempts"),
    ).toBe(0);
    await syncLead(env.DB, fakeDependencies(), createLogger(), leadId);
    expect((await list()).alerts).toEqual([]);
  });

  it("refuses an alert with nothing to send again", async () => {
    await alertOnce({ key: `invoice_refused:${VISIT}`, message: "Books refused the invoice." });

    expect((await post(`/api/alerts/${await idOf("invoice_refused")}/send-again`)).status).toBe(400);
    expect((await list()).count).toBe(1);
  });
});
