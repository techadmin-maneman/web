// What a failed refund still has to send, closed by Finance for less (docs/decisions/0434-task-exits.md): only once part
// of it was sent, for the sum the closer saw, and never over a failure heard of since. NOW is noon in India on
// 21 September 2026. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import type { TaskFacts } from "../../../src/domain/ops/task-facts.ts";
import { recordRefund } from "../../../src/domain/money/payments.ts";
import { refundReceipt } from "../../../src/domain/money/refunds.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person as staffPerson } from "./staff-fixtures.ts";
import { aHold, aPayment, aPerson, aRefund, aTechnician } from "../fixtures/index.ts";

const PAYER = "11111111-1111-4111-8111-1111111111a1";
const PAID = "33333333-3333-4333-8333-3333333333a1";
const FAILED_AT = "2026-09-20T05:00:00.000Z";
const SENT_AT = "2026-09-20T06:00:00.000Z";
const WHY = "Agreed Rs. 3,000 on the call";
const TASK = `/api/tasks/payment_to_refund/${PAID}/close`;

let ops: App;

interface Listed {
  readonly id: string;
  readonly since: string;
  readonly facts: Extract<TaskFacts, { group: "payment_to_refund" }>;
}

const toRefund = async () => {
  const board = await (await request(ops, "/api/tasks")).json<{ groups: { group: string; tasks: Listed[] }[] }>();
  return board.groups.find((each) => each.group === "payment_to_refund")?.tasks ?? [];
};

const post = (path: string, body: unknown, bindings: object = {}) =>
  request(
    ops,
    path,
    {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    bindings,
  );
const close = (left: number, bindings: object = {}) => post(TASK, { reason: WHY, left }, bindings);

const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const closures = () => rows("SELECT task_group, subject_id, reason, closed_by, closed_at FROM task_closures");
const audited = () => rows("SELECT actor, subject_id, detail FROM audit_log WHERE action = 'task.close'");
const exits = () => rows("SELECT subject_id, how, reason, closed_by FROM task_exits");

const failed = (amount: number, at = FAILED_AT) =>
  aRefund({ payment_id: PAID, amount, status: "failed", created_at: at, updated_at: at });
const sent = (amount: number, at = SENT_AT) =>
  aRefund({ payment_id: PAID, amount, status: "processed", created_at: at, updated_at: at });
type RefundOf = Parameters<typeof refundReceipt>[0];
/** Razorpay's word of a refund asked for under its own receipt, made and settled at `at`. */
const heard = (of: RefundOf, amount: number, status: "processed" | "failed", at: string) => {
  const receipt = refundReceipt(of);
  const seconds = Date.parse(at) / 1000;
  const refund = { id: `rfnd_${receipt}`, payment_id: "pay_left", amount, status, created_at: seconds, receipt };
  return recordRefund(env.DB, refund, new Date(at), seconds);
};
const nowFails = (id: string | undefined, at: string) =>
  env.DB.prepare("UPDATE refunds SET status = 'failed', updated_at = ?2 WHERE id = ?1").bind(id, at).run();

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await aPerson({ id: PAYER, name: "Rohit Malhotra", mobile_e164: "+919810000001" });
  await aPayment({
    id: PAID,
    person_id: PAYER,
    razorpay_payment_id: "pay_left",
    created_at: "2026-09-10T05:00:00.000Z",
  });
});

describe("what a failed refund still has to send, on the board", () => {
  it("says what failed and what was sent since, and when, only once some was", async () => {
    await failed(500_000);
    const facts = { why: "refund_failed", payment: "pay_left", failed: { amount: 500_000, at: FAILED_AT } };
    expect(await toRefund()).toMatchObject([
      { id: PAID, since: FAILED_AT, facts: { ...facts, amount: 500_000, sent: null } },
    ]);

    await sent(300_000);
    expect(await toRefund()).toMatchObject([
      { id: PAID, since: FAILED_AT, facts: { ...facts, amount: 200_000, sent: { amount: 300_000, at: SENT_AT } } },
    ]);

    await sent(200_000, "2026-09-20T07:00:00.000Z");
    expect(await toRefund()).toEqual([]);
  });

  it("asks for all of a later refund that fails, though more was sent than failed before it", async () => {
    await failed(500_000);
    await sent(800_000);
    expect(await toRefund()).toEqual([]);

    const later = "2026-09-20T07:00:00.000Z";
    await failed(200_000, later);
    expect(await toRefund()).toMatchObject([{ id: PAID, since: later, facts: { amount: 200_000, sent: null } }]);
  });

  // Two refunds of one payment, each owed for its own reason: the second is never the first one sent again.
  const VISIT = "44444444-4444-4444-8444-4444444444a1";
  const noShow = (why: "charged" | "refunded on dispute") => ({ kind: "no_show", why, appointmentId: VISIT }) as const;
  const DEBTS: { what: string; first: [RefundOf, number]; second: [RefundOf, number] }[] = [
    {
      what: "two add-ons taken off one visit",
      first: [{ kind: "add_on", key: "dye" }, 80_000],
      second: [{ kind: "add_on", key: "scalp" }, 50_000],
    },
    {
      what: "a charged no-show, then what it kept given back on a dispute",
      first: [noShow("charged"), 400_000],
      second: [noShow("refunded on dispute"), 100_000],
    },
  ];

  it.each(DEBTS)("still owes all of one that failed once another debt is sent: $what", async ({ first, second }) => {
    await heard(...first, "failed", FAILED_AT);
    await heard(...second, "processed", SENT_AT);
    const facts = { amount: first[1], failed: { amount: first[1], at: FAILED_AT }, sent: null };
    expect(await toRefund()).toMatchObject([{ id: PAID, since: FAILED_AT, facts }]);
    expect((await close(first[1])).status).toBe(409);
  });

  it.each(DEBTS)("owes both where both failed, until all of it is sent again: $what", async ({ first, second }) => {
    await heard(...first, "failed", FAILED_AT);
    await heard(...second, "failed", SENT_AT);
    const owed = first[1] + second[1];
    expect(await toRefund()).toMatchObject([{ id: PAID, facts: { amount: owed, sent: null } }]);

    await heard({ kind: "payment_part", key: "drawer" }, owed, "processed", "2026-09-20T07:00:00.000Z");
    expect(await toRefund()).toEqual([]);
  });

  it("lists a payment once whose hold was let go and whose refund failed, for all of it", async () => {
    await aTechnician({ id: "t-left" });
    await env.DB.prepare("UPDATE payments SET razorpay_order_id = 'order_left' WHERE id = ?1").bind(PAID).run();
    await aHold({ person_id: PAYER, technician_id: "t-left", razorpay_order_id: "order_left", state: "released" });
    await failed(3_000_000);
    expect(await toRefund()).toMatchObject([{ id: PAID, facts: { why: "let_go", amount: 3_000_000 } }]);
  });
});

describe("POST /api/tasks/payment_to_refund/{id}/close", () => {
  it("closes it for less, with why, by who closed it, audited and kept on Done", async () => {
    await failed(500_000);
    await sent(300_000);

    expect((await close(200_000)).status).toBe(204);

    expect(await toRefund()).toEqual([]);
    expect(await closures()).toEqual([
      {
        ...{ task_group: "payment_to_refund", subject_id: PAID, reason: WHY },
        ...{ closed_by: "ops@localhost", closed_at: NOW.toISOString() },
      },
    ]);
    expect(await audited()).toEqual([
      {
        actor: "ops@localhost",
        subject_id: PAID,
        detail: JSON.stringify({ group: "payment_to_refund", left: 200_000 }),
      },
    ]);
    expect(await exits()).toEqual([{ subject_id: PAID, how: "closed", reason: WHY, closed_by: "ops@localhost" }]);
  });

  it("closes nothing while none was sent since it failed, or for another sum than is left", async () => {
    await failed(500_000);
    const refusedFor = async (left: number) => {
      const answer = await close(left);
      expect(answer.status).toBe(409);
      expect(await answer.json()).toMatchObject({ error: { code: "terms_changed" } });
    };
    await refusedFor(500_000);
    await sent(300_000);
    await refusedFor(500_000);

    expect(await toRefund()).toMatchObject([{ facts: { amount: 200_000 } }]);
    expect([await closures(), await audited(), await exits()]).toEqual([[], [], []]);
    expect(await rows("SELECT id FROM refunds WHERE left_closed IS NOT NULL")).toEqual([]);
  });

  it.each<{ who: string; grants: `${string}:${string}:${string}`[]; status: number }>([
    { who: "Money View", grants: ["finance:view:national"], status: 403 },
    { who: "Money Act, who may not send a refund either", grants: ["finance:act:national"], status: 403 },
    {
      who: "Money Manage in a city the payment is not in",
      grants: ["finance:act:national", "finance:manage:city:Delhi"],
      status: 403,
    },
    { who: "another department's Manage", grants: ["customer_care:manage:national"], status: 404 },
    { who: "Money Manage", grants: ["finance:manage:national"], status: 204 },
  ])("answers $status to $who, once the Staff list is enforced", async ({ grants, status }) => {
    await failed(500_000);
    await sent(300_000);
    await enforce();
    await listStaff("money@maneman.in", grants);
    ops = opsAs(staffPerson("money@maneman.in"));

    const answer = await close(200_000);
    expect(answer.status).toBe(status);
    if (status === 403) expect(await answer.json()).toMatchObject({ error: { code: "not_permitted" } });
    const written = status === 204 ? 1 : 0;
    expect([await closures(), await audited(), await exits()].map((each) => each.length)).toEqual([
      written,
      written,
      written,
    ]);
  });

  it("asks for what the closer saw left, and of no other task", async () => {
    await failed(500_000);
    await sent(300_000);
    for (const [path, body] of [
      [TASK, { reason: WHY }],
      [`/api/tasks/city_matter/${PAID}/close`, { reason: WHY, left: 200_000 }],
    ] as const) {
      const answer = await post(path, body);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["left"] } });
    }
    expect(await closures()).toEqual([]);
  });

  it("is closed once, a second close finding it gone", async () => {
    await failed(500_000);
    await sent(300_000);
    expect((await close(200_000)).status).toBe(204);
    expect((await close(200_000)).status).toBe(404);
    expect([await closures(), await audited(), await exits()].map((each) => each.length)).toEqual([1, 1, 1]);
  });

  /** The console's database, with something done after the board is read and before the closing is written. */
  const meanwhile = (act: () => Promise<unknown>) => {
    let closing = false;
    return {
      DB: {
        prepare: (sql: string) => {
          closing ||= sql.includes("INSERT INTO task_closures");
          return env.DB.prepare(sql);
        },
        batch: async (statements: D1PreparedStatement[]) => {
          if (closing) await act();
          return env.DB.batch(statements);
        },
      } as D1Database,
    };
  };

  it("writes nothing where another closed it, or more failed, a moment before", async () => {
    await failed(500_000);
    await sent(300_000);
    const other = await sent(100_000, "2026-09-20T04:00:00.000Z");
    const failsToo = () => nowFails(other.id, "2026-09-20T08:00:00.000Z");
    expect((await close(200_000, meanwhile(failsToo))).status).toBe(409);
    expect(await closures()).toEqual([]);
    expect(await toRefund()).toMatchObject([{ facts: { amount: 300_000 } }]);

    const closedFirst = meanwhile(async () => {
      expect((await close(300_000)).status).toBe(204);
    });
    expect((await close(300_000, closedFirst)).status).toBe(409);
    expect([await closures(), await audited(), await exits()].map((each) => each.length)).toEqual([1, 1, 1]);
  });

  it("opens again, as a task of its own, for what was sent and fails after it, and may be closed again", async () => {
    await failed(500_000);
    const part = await sent(300_000);
    await close(200_000);

    const later = "2026-09-22T05:00:00.000Z";
    await nowFails(part.id, later);
    expect(await toRefund()).toMatchObject([{ since: later, facts: { amount: 300_000, sent: null } }]);

    await sent(100_000, "2026-09-22T06:00:00.000Z");
    expect((await close(200_000)).status).toBe(204);
    expect(await toRefund()).toEqual([]);
    expect(await closures()).toHaveLength(1);
    expect(await exits()).toHaveLength(2);
  });

  it("still asks for a refund that failed before the closing and is heard of after it", async () => {
    await failed(500_000);
    await sent(300_000);
    await close(200_000);
    await failed(100_000, "2026-09-20T05:30:00.000Z");
    expect(await toRefund()).toMatchObject([{ facts: { amount: 100_000 } }]);
  });

  it("keeps no reason about a client erased before it", async () => {
    await failed(500_000);
    await sent(300_000);
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(PAYER, SENT_AT).run();
    expect((await close(200_000)).status).toBe(204);
    expect(await closures()).toMatchObject([{ subject_id: PAID, reason: null }]);
    expect(await exits()).toMatchObject([{ subject_id: PAID, reason: null }]);
  });

  it("loses its reason when the client is erased after it", async () => {
    await failed(500_000);
    await sent(300_000);
    await close(200_000);
    expect(await erasePerson({ env, personId: PAYER, now: NOW, log: createLogger() })).not.toBeNull();
    expect(await closures()).toMatchObject([{ subject_id: PAID, reason: null }]);
    expect(await exits()).toMatchObject([{ subject_id: PAID, reason: null }]);
  });
});
