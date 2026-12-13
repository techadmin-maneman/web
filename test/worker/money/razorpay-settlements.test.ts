// Razorpay's settlements to the bank (src/domain/money/razorpay-settlements.ts): each processed one kept once, from its
// webhook or from the hourly catch-up's read of the last week, and its fee read from Razorpay's report of the payments
// in it. NOW is Monday 21 September 2026, 12 noon in India, 06:30 UTC. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { applyRazorpayEvent, RazorpayEventSchema } from "../../../src/domain/money/razorpay-events.ts";
import { keepSettlement, readSettlementFees } from "../../../src/domain/money/razorpay-settlements.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { RazorpaySettlement, SettledLine } from "../../../src/providers/payments/razorpay.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import { captureLogs, fakeDependencies, fakeQueue, LOCAL_CONFIG, markDatabase, NOW } from "../helpers.ts";

const MINUTE_MS = 60 * 1000;
const DAY_S = 24 * 60 * 60;
const nowS = Math.floor(NOW.getTime() / 1000);

/** A settlement Razorpay made `daysAgo` before NOW: ₹19,000 to the bank. */
const settlement = (id: string, daysAgo: number, status = "processed"): RazorpaySettlement => ({
  id,
  amount: 1_900_000,
  utr: `UTR${id.slice(5)}`,
  status,
  created_at: nowS - daysAgo * DAY_S,
});

/** A line of Razorpay's report: a payment in the payout, what it added once its fee was taken, and the fee. */
const line = (settlementId: string, credit: number, fee: number, tax: number): SettledLine => ({
  settlement_id: settlementId,
  credit,
  debit: 0,
  fee,
  tax,
});

const kept = () =>
  env.DB.prepare(
    "SELECT id, amount, fees, tax, utr, settled_at, received_at FROM razorpay_settlements ORDER BY id",
  ).all();

let payments: StubPayments;

beforeEach(async () => {
  await markDatabase();
  payments = createStubPayments();
});

describe("a settlement's webhook", () => {
  const basis = {
    db: env.DB,
    payments: createStubPayments(),
    alertOnce: () => Promise.resolve(),
    log: createLogger(),
    now: NOW,
    hashSalt: "salt",
    requestId: "req-1",
    notify: () => Promise.resolve(),
  };
  /** The webhook's body, read as the queue reads it. */
  const delivered = (entity: RazorpaySettlement) =>
    RazorpayEventSchema.parse({ event: "settlement.processed", payload: { settlement: { entity } } });

  it("keeps a processed settlement once, however often it comes", async () => {
    const event = delivered(settlement("setl_A1", 1));
    expect(await applyRazorpayEvent(basis, event)).toBe("applied");
    expect(await applyRazorpayEvent(basis, event)).toBe("applied");
    expect((await kept()).results).toEqual([
      {
        id: "setl_A1",
        amount: 1_900_000,
        fees: 0,
        tax: 0,
        utr: "UTRA1",
        settled_at: new Date((nowS - DAY_S) * 1000).toISOString(),
        received_at: NOW.toISOString(),
      },
    ]);
  });

  it("leaves one not yet processed, which is not money in the bank", async () => {
    await applyRazorpayEvent(basis, delivered(settlement("setl_A2", 1, "created")));
    expect((await kept()).results).toEqual([]);
  });
});

describe("the hourly catch-up", () => {
  /** Each read of Razorpay's settlements, its window in Unix seconds. */
  let reads: { from: number; to: number }[];
  /** What the runs told ops. */
  let told: string[];
  const job = CRON_JOBS.filter((each) => each.name === "razorpay_catch_up");

  /** One run of the job, `minutes` after NOW. */
  function runAt(minutes: number, read: StubPayments["settlements"] = (from, to) => payments.settlements(from, to)) {
    const deps = fakeDependencies({
      now: () => new Date(NOW.getTime() + minutes * MINUTE_MS),
      alert: (message) => {
        told.push(message);
        return Promise.resolve();
      },
      payments: {
        ...payments,
        settlements: (from, to) => {
          reads.push({ from, to });
          return read(from, to);
        },
      },
    });
    const bindings = { ...env, MESSAGE_QUEUE: fakeQueue() };
    return runCronJobs(job, { env: bindings, deps, config: LOCAL_CONFIG, log: createLogger() });
  }

  beforeEach(() => {
    reads = [];
    told = [];
  });

  it("keeps the last week's the webhook missed, in the hour's first run alone", async () => {
    payments.settled.push(settlement("setl_B1", 2), settlement("setl_B2", 8), settlement("setl_B3", 3, "created"));

    // 07:03 UTC, the hour's first quarter, then 07:18.
    await runAt(33);
    await runAt(48);
    expect(reads).toHaveLength(1);
    expect(reads[0]?.to).toBe(nowS + 33 * 60);
    expect(reads[0]?.from).toBe(nowS + 33 * 60 - 7 * DAY_S);
    expect((await kept()).results).toEqual([expect.objectContaining({ id: "setl_B1" })]);
  });

  it("logs a read that failed, and carries on with the run", async () => {
    const logs = captureLogs();
    const outcomes = await runAt(33, () => Promise.reject(new Error("Razorpay is down")));
    expect(outcomes).toEqual([{ job: "razorpay_catch_up", ok: true }]);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "razorpay_settlements_unread" }));
  });

  /** The fee each payout is kept with, and whether it has been read. */
  const fees = async () =>
    (
      await env.DB.prepare(
        "SELECT id, fees, tax, fee_read_at IS NOT NULL AS read FROM razorpay_settlements ORDER BY id",
      ).all()
    ).results;

  it("reads each payout's fee from the payments in it, less what was refunded, and leaves another payout's", async () => {
    payments.settled.push(settlement("setl_C1", 2));
    payments.settledOn.set("2026-09-19", [
      line("setl_C1", 1_000_000, 24_000, 3_660),
      line("setl_C1", 950_000, 23_200, 3_540),
      { settlement_id: "setl_C1", credit: 0, debit: 50_000, fee: 0, tax: 0 },
      line("setl_other", 500_000, 12_000, 1_830),
    ]);
    await runAt(33);
    expect(await fees()).toEqual([{ id: "setl_C1", fees: 47_200, tax: 7_200, read: 1 }]);
  });

  it("reads the fee of a payout kept before fees were read, however old", async () => {
    await env.DB.prepare(
      `INSERT INTO razorpay_settlements (id, amount, fees, tax, utr, settled_at, received_at, books_transfer_id)
       VALUES ('setl_D1', 25566, 0, 0, 'UTRD1', '2026-08-10T20:00:00.000Z', '2026-08-10T21:00:00.000Z', 'bt-1')`,
    ).run();
    // 8 pm UTC on 10 August is the 11th in India, the day Razorpay's report lists it under.
    payments.settledOn.set("2026-08-11", [line("setl_D1", 25_566, 634, 96)]);
    await runAt(33);
    expect(await fees()).toEqual([{ id: "setl_D1", fees: 634, tax: 96, read: 1 }]);
  });

  it("keeps a payout that bore no fee as read, and asks for it no more", async () => {
    payments.settled.push(settlement("setl_F1", 2));
    payments.settledOn.set("2026-09-19", [line("setl_F1", 1_900_000, 0, 0)]);
    await runAt(33);
    expect(await fees()).toEqual([{ id: "setl_F1", fees: 0, tax: 0, read: 1 }]);

    payments.settledOn.set("2026-09-19", [line("setl_F1", 1_900_000, 24_000, 3_660)]);
    await runAt(93);
    expect(await fees()).toEqual([{ id: "setl_F1", fees: 0, tax: 0, read: 1 }]);
  });

  it("reads five payouts' fees a run, the newest first, and the rest the next hour", async () => {
    const ids = [1, 2, 3, 4, 5, 6].map((daysAgo) => `setl_G${String(daysAgo)}`);
    ids.forEach((id, index) => {
      const daysAgo = index + 1;
      // The oldest is kept first, so only the query's order can put the newest before it.
      payments.settled.unshift(settlement(id, daysAgo));
      payments.settledOn.set(`2026-09-${String(21 - daysAgo)}`, [line(id, 1_900_000, 24_000, 3_660)]);
    });
    const read = async () => (await fees()).filter((each) => each.read === 1).map((each) => each.id);
    await runAt(33);
    expect(await read()).toEqual(ids.slice(0, 5));
    await runAt(93);
    expect(await read()).toEqual(ids);
  });

  /** How many times each payout's fee has been asked for in vain. */
  const tries = async () =>
    (await env.DB.prepare("SELECT id, fee_tries FROM razorpay_settlements ORDER BY id").all()).results.map((row) => [
      row.id,
      row.fee_tries,
    ]);

  it("keeps no fee while the report is empty, refused or short, and keeps it the hour it adds up", async () => {
    payments.settled.push(settlement("setl_E1", 2));
    await runAt(33);
    expect(await fees()).toEqual([{ id: "setl_E1", fees: 0, tax: 0, read: 0 }]);

    const report = payments.settledLines.bind(payments);
    payments.settledLines = () => Promise.reject(new Error("razorpay answered 401"));
    await runAt(93);
    payments.settledLines = report;
    payments.settledOn.set("2026-09-19", [line("setl_E1", 1_000_000, 24_000, 3_660)]);
    await runAt(153);
    expect(await fees()).toEqual([{ id: "setl_E1", fees: 0, tax: 0, read: 0 }]);
    expect(await tries()).toEqual([["setl_E1", 3]]);

    payments.settledOn.get("2026-09-19")?.push(line("setl_E1", 900_000, 22_000, 3_360));
    await runAt(213);
    expect(await fees()).toEqual([{ id: "setl_E1", fees: 46_000, tax: 7_020, read: 1 }]);
    expect(told).toEqual([]);
  });

  it("leaves a fee the report has not given in two days to Finance, told once and why, and asks for it no more", async () => {
    payments.settled.push(settlement("setl_H1", 2));
    await runAt(33);
    await env.DB.prepare("UPDATE razorpay_settlements SET fee_tries = 46").run();
    await runAt(93);
    expect(told).toEqual([]);
    await runAt(153);
    await runAt(213);
    expect(told).toEqual([
      "Record Razorpay's fee on its payout of Rs. 19,000 in Books by hand: its report of the payments in it has not " +
        "given the fee in two days. Payout setl_H1 (its 0 line(s) come to 0 of 1900000). It is asked for no more.",
    ]);
    expect(await tries()).toEqual([["setl_H1", 48]]);
  });

  it("asks for a fee not yet asked for before those the report has not given", async () => {
    const old = [2, 3, 4, 5, 6].map((daysAgo) => settlement(`setl_J${String(daysAgo)}`, daysAgo));
    payments.settled.push(...old);
    await runAt(33);
    await keepSettlement(env.DB, settlement("setl_K1", 7), NOW);
    payments.settledOn.set("2026-09-14", [line("setl_K1", 1_900_000, 24_000, 3_660)]);
    await runAt(93);
    expect(await fees()).toContainEqual({ id: "setl_K1", fees: 24_000, tax: 3_660, read: 1 });
  });

  it("asks for no more fees than the run has calls left for, and counts none of the rest as tried", async () => {
    for (const daysAgo of [1, 2, 3]) {
      await keepSettlement(env.DB, settlement(`setl_L${String(daysAgo)}`, daysAgo), NOW);
    }
    const deps = { payments, alertOnce: () => Promise.resolve(), log: createLogger() };
    expect(await readSettlementFees(env.DB, deps, createCallBudget(2), NOW)).toBe(0);
    expect(await tries()).toEqual([
      ["setl_L1", 1],
      ["setl_L2", 1],
      ["setl_L3", 0],
    ]);
  });
});
