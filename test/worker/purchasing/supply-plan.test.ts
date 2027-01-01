// The supply plan (src/domain/purchasing/supply-plan.ts, supply-plan-lines.ts, src/routes/ops/supply-plan.ts;
// docs/decisions/0180-supply-plan.md). NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: a city short of an item borrows first from a city with spare, then from the warehouse, and what is
// still short is ordered from the supplier in whole packs and at least its minimum; an approval at a quantity sends the
// transfer or drafts the order, once; a rejection keeps why; and a new draft replaces only the proposals.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { approvePlanLine, rejectPlanLine } from "../../../src/domain/purchasing/supply-plan-lines.ts";
import { draftPlan } from "../../../src/domain/purchasing/supply-plan.ts";
import { A_NUMBER, NOW, markDatabase, request } from "../helpers.ts";
import { working, type Working } from "../job-fixtures.ts";

interface Plan {
  lines: {
    id: string;
    kind: string;
    from: string | null;
    to: string | null;
    to_kit: boolean;
    supplier: string | null;
    unit_price: number | null;
    currency: string | null;
    proposed: number;
    quantity: number | null;
    state: string;
    po_number: number | null;
  }[];
}

let job: Working;

const plan = async () => (await request(job.ops, "/api/supply-plan")).json<Plan>();

beforeEach(async () => {
  await markDatabase();
  job = await working();
  const at = NOW.toISOString();
  await env.DB.prepare(
    `INSERT INTO stock_places (id, kind, name, parent_id, zone, city, created_by, created_at) VALUES
       ('delhi-room', 'stockroom', 'Delhi stockroom', 'central', NULL, 'Delhi', 'test', ?1),
       ('gurgaon-room', 'stockroom', 'Gurgaon stockroom', 'central', NULL, 'Gurgaon', 'test', ?1)`,
  )
    .bind(at)
    .run();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  const added = await job.opsPost("/api/suppliers", {
    name: "Kesh Supplies",
    gstin: null,
    country: "IN",
    currency: "INR",
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 30,
    warranty_days: 90,
  });
  const supplier = (await added.json<{ suppliers: { id: string }[] }>()).suppliers[0]?.id ?? "";
  await job.opsPost(`/api/suppliers/${supplier}/items`, {
    consumable_code: "solvent",
    their_code: null,
    unit_price: 4500,
    pack_size: 12,
    minimum_order: 24,
    lead_time_days: 0,
  });
  await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "delhi-room", counted: 8 });
  await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "central", counted: 5 });
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO forecast_runs (id, run_on, period_days, horizon_periods, due_rate, fit_rate, ran_at)
       VALUES ('run-1', '2026-09-21', 7, 12, 0.8, 0.5, ?1)`,
    ).bind(at),
    env.DB.prepare(
      `INSERT INTO forecast_lines (run_id, consumable_code, city, period, booked, due, pipeline, baseline, expected, high)
       VALUES ('run-1', 'solvent', 'Gurgaon', 0, 10, 0, 0, 0, 10, 15),
              ('run-1', 'solvent', 'Delhi', 0, 2, 0, 0, 0, 2, 3)`,
    ),
  ]);
});

describe("the supply plan", () => {
  it("lends from a city with spare, then sends from the warehouse, then orders the rest in whole packs", async () => {
    expect(await draftPlan(env.DB, "run-1", NOW, 7)).toBe(3);
    expect((await plan()).lines).toEqual([
      expect.objectContaining({ kind: "transfer", from: "Delhi stockroom", to: "Gurgaon stockroom", proposed: 5 }),
      expect.objectContaining({ kind: "transfer", from: "National warehouse", to: "Gurgaon stockroom", proposed: 5 }),
      expect.objectContaining({ kind: "order", supplier: "Kesh Supplies", proposed: 24 }),
    ]);
  });

  it("gives an order's price as its supplier lists it, in their currency, and a transfer none", async () => {
    await draftPlan(env.DB, "run-1", NOW, 7);
    const prices = async () => (await plan()).lines.map((line) => [line.kind, line.unit_price, line.currency]);
    expect(await prices()).toEqual([
      ["transfer", null, null],
      ["transfer", null, null],
      ["order", 4500, "INR"],
    ]);
    await env.DB.prepare("UPDATE suppliers SET currency = 'USD'").run();
    expect((await prices())[2]).toEqual(["order", 4500, "USD"]);
    // One whose price was taken off since is drawn with none, not at nought.
    await env.DB.prepare("UPDATE supplier_items SET unit_price = NULL").run();
    expect((await prices())[2]).toEqual(["order", null, "USD"]);
  });

  it("says a transfer to a technician's kit is one, and one to a stockroom is not", async () => {
    await draftPlan(env.DB, "run-1", NOW, 7);
    expect((await plan()).lines.map((line) => line.to_kit)).toEqual([false, false, false]);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO stock_places (id, kind, name, parent_id, zone, city, technician_id, created_by, created_at)
         SELECT 'plan-kit', 'kit', NULL, 'gurgaon-room', NULL, NULL, id, 'test', ?1 FROM technicians
         WHERE NOT EXISTS (SELECT 1 FROM stock_places WHERE kind = 'kit') LIMIT 1`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `UPDATE plan_lines SET to_place = (SELECT id FROM stock_places WHERE kind = 'kit' LIMIT 1)
         WHERE from_place = 'delhi-room'`,
      ),
    ]);
    const [loan] = (await plan()).lines;
    expect(loan).toMatchObject({ from: "Delhi stockroom", to_kit: true });
    expect(loan?.to).toBeTruthy();
  });

  it("orders nothing from a supplier whose item has no price or no lead time yet", async () => {
    for (const blank of ["unit_price", "lead_time_days"]) {
      await env.DB.prepare(`UPDATE supplier_items SET ${blank} = NULL`).run();
      expect(await draftPlan(env.DB, "run-1", NOW, 7), blank).toBe(2);
      const ordered = (await plan()).lines.filter((line) => line.supplier === "Kesh Supplies");
      expect(ordered, blank).toEqual([]);
      await env.DB.prepare("UPDATE supplier_items SET unit_price = 4500, lead_time_days = 0").run();
    }
  });

  it("lends, sends and orders in whole SKUs, counting those on order, and approves in them", async () => {
    await env.DB.prepare("UPDATE consumables SET sku = 'bottle', sku_size = 4 WHERE code = 'solvent'").run();
    // Gurgaon is 15 ml short, 4 bottles: Delhi spares 5 ml, 1 bottle; the warehouse's 5 ml, 1 more; 2 are ordered.
    await draftPlan(env.DB, "run-1", NOW, 7);
    const [loan, send, order] = (await plan()).lines;
    expect(loan).toMatchObject({ kind: "transfer", from: "Delhi stockroom", proposed: 1, sku: "bottle", sku_size: 4 });
    expect(send).toMatchObject({ kind: "transfer", from: "National warehouse", proposed: 1, need: 10, safety: 5 });
    expect(order).toMatchObject({ kind: "order", proposed: 24, usable: 1 });

    await job.opsPost(`/api/supply-plan/lines/${loan?.id ?? ""}/approve`, { quantity: 1 });
    expect(await env.DB.prepare("SELECT quantity FROM stock_transfers").first<number>("quantity")).toBe(4);
    const ordered = await job.opsPost(`/api/supply-plan/lines/${order?.id ?? ""}/approve`, { quantity: 24 });
    expect((await ordered.json<Plan>()).lines.find((line) => line.id === order?.id)).toMatchObject({ quantity: 24 });
    const line = env.DB.prepare("SELECT quantity, sku_size FROM po_lines");
    expect(await line.first()).toEqual({ quantity: 24, sku_size: 4 });

    // Once approved, the 96 ml on order cover what is still short.
    await env.DB.prepare("UPDATE purchase_orders SET state = 'approved'").run();
    await draftPlan(env.DB, "run-1", NOW, 7);
    expect((await plan()).lines.filter((each) => each.kind === "order" && each.state === "proposed")).toEqual([]);
  });

  it("sends an approved loan and drafts an approved order, once each, and keeps why a line was rejected", async () => {
    await draftPlan(env.DB, "run-1", NOW, 7);
    const [loan, send, order] = (await plan()).lines;
    const approved = await job.opsPost(`/api/supply-plan/lines/${loan?.id ?? ""}/approve`, { quantity: 4 });
    expect(approved.status).toBe(200);
    const moving = await env.DB.prepare("SELECT from_place, quantity, state FROM stock_transfers").all();
    expect(moving.results).toEqual([{ from_place: "delhi-room", quantity: 4, state: "in_transit" }]);
    expect((await job.opsPost(`/api/supply-plan/lines/${loan?.id ?? ""}/approve`, { quantity: 4 })).status).toBe(409);

    const ordered = await (
      await job.opsPost(`/api/supply-plan/lines/${order?.id ?? ""}/approve`, { quantity: 24 })
    ).json<Plan>();
    expect(ordered.lines.find((line) => line.id === order?.id)).toMatchObject({
      state: "approved",
      po_number: A_NUMBER,
    });
    await job.opsPost(`/api/supply-plan/lines/${send?.id ?? ""}/reject`, {
      reason: "The warehouse keeps it for Noida.",
    });

    await draftPlan(env.DB, "run-1", NOW, 7);
    const states = (await plan()).lines.map((line) => line.state).sort();
    expect(states.filter((state) => state !== "proposed")).toEqual(["approved", "approved", "rejected"]);
  });

  it("gives an approval back where its move is refused, as an order whose supplier was retired since", async () => {
    await draftPlan(env.DB, "run-1", NOW, 7);
    const order = (await plan()).lines.find((line) => line.kind === "order");
    await env.DB.prepare("UPDATE suppliers SET retired_at = ?1").bind(NOW.toISOString()).run();
    const refused = await job.opsPost(`/api/supply-plan/lines/${order?.id ?? ""}/approve`, { quantity: 24 });
    expect(refused.status).toBe(400);
    expect((await plan()).lines.find((line) => line.id === order?.id)?.state).toBe("proposed");
  });

  describe("where making its move fails", () => {
    const BY = { actor: { kind: "staff", id: "ops@example.com" }, requestId: "request-1", now: NOW } as const;
    /** The database, whose first batch of writes is made, or not, and then has no answer. */
    const failing = (isMade: boolean) => {
      let isFailed = false;
      return new Proxy(env.DB, {
        get(db, name) {
          const held: unknown = Reflect.get(db, name);
          if (name !== "batch" || isFailed) return typeof held === "function" ? (held as () => unknown).bind(db) : held;
          return async (writes: D1PreparedStatement[]) => {
            isFailed = true;
            if (isMade) await db.batch(writes);
            throw new Error("D1_ERROR: network connection lost");
          };
        },
      });
    };
    const moves = async () =>
      env.DB.prepare(
        "SELECT (SELECT COUNT(*) FROM stock_transfers) AS transfers, (SELECT COUNT(*) FROM purchase_orders) AS orders",
      ).first();

    it.each([
      { kind: "transfer", skus: 4, moved: { transfers: 1, orders: 0 } },
      { kind: "order", skus: 24, moved: { transfers: 0, orders: 1 } },
    ])("keeps a $kind that landed approved, and gives back one that did not", async ({ kind, skus, moved }) => {
      await draftPlan(env.DB, "run-1", NOW, 7);
      const id = (await plan()).lines.find((line) => line.kind === kind)?.id ?? "";
      const lineNow = async () => (await plan()).lines.find((line) => line.id === id);

      await expect(approvePlanLine(failing(false), id, skus, BY)).rejects.toThrow("network connection lost");
      expect(await lineNow()).toMatchObject({ state: "proposed", quantity: null });
      expect(await moves()).toEqual({ transfers: 0, orders: 0 });

      expect(await approvePlanLine(failing(true), id, skus, BY)).toEqual({ ok: true });
      expect(await lineNow()).toMatchObject({
        ...{ state: "approved", quantity: skus },
        po_number: kind === "order" ? A_NUMBER : null,
      });
      expect(await approvePlanLine(env.DB, id, skus, BY)).toMatchObject({ ok: false });
      expect(await moves()).toEqual(moved);
    });

    /** The database, whose call of this number is made, or not, and has no answer; and whether it came to that call. */
    const losing = (nth: number, isMade: boolean) => {
      let calls = 0;
      const real = new WeakMap<object, D1PreparedStatement>();
      const answered = async <Answer>(call: () => Promise<Answer>) => {
        calls += 1;
        if (calls !== nth) return call();
        if (isMade) await call();
        throw new Error("D1_ERROR: network connection lost");
      };
      const lossy = (statement: D1PreparedStatement): D1PreparedStatement => {
        const made = {
          bind: (...values: unknown[]) => lossy(statement.bind(...values)),
          first: (...column: [string]) => answered(() => statement.first(...column)),
          run: () => answered(() => statement.run()),
          all: () => answered(() => statement.all()),
        } as unknown as D1PreparedStatement;
        real.set(made, statement);
        return made;
      };
      const db = {
        prepare: (sql: string) => lossy(env.DB.prepare(sql)),
        batch: (writes: D1PreparedStatement[]) =>
          answered(() => env.DB.batch(writes.map((write) => real.get(write) ?? write))),
      } as unknown as D1Database;
      return { db, isLost: () => calls >= nth };
    };
    /** Proposals like the plan's first of this kind, each its own line, with stock enough for them all. */
    const proposals = async (kind: string) => {
      await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "delhi-room", counted: 90 });
      await draftPlan(env.DB, "run-1", NOW, 7);
      // An order's own lines are drafted for what the stock counted above would have covered.
      const template = {
        transfer: "'transfer', 'Gurgaon', 'delhi-room', 'gurgaon-room', NULL",
        order: "'order', NULL, NULL, NULL, (SELECT id FROM suppliers LIMIT 1)",
      }[kind];
      return async (id: string) => {
        await env.DB.prepare(
          `INSERT INTO plan_lines (id, run_id, consumable_code, kind, city, from_place, to_place, supplier_id, proposed,
             usable, need, safety, state, drafted_at)
           SELECT ?1, 'run-1', 'solvent', ${template ?? ""}, 24, 0, 10, 5, 'proposed', ?2`,
        )
          .bind(id, NOW.toISOString())
          .run();
        return id;
      };
    };
    const made = async (id: string) =>
      env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM stock_transfers WHERE id = ?1) + (SELECT COUNT(*) FROM purchase_orders WHERE id = ?1)`,
      )
        .bind(id)
        .raw<[number]>()
        .then(([row]) => row?.[0]);
    const stateOf = async (id: string) => (await plan()).lines.find((line) => line.id === id)?.state;

    it.each([
      { kind: "transfer", skus: 1, isMade: true },
      { kind: "transfer", skus: 1, isMade: false },
      { kind: "order", skus: 24, isMade: true },
      { kind: "order", skus: 24, isMade: false },
    ])(
      "says a $kind is sent only where it is, and sends it once, whichever call is lost (made: $isMade)",
      async ({ kind, skus, isMade }) => {
        const proposal = await proposals(kind);
        let nth = 0;
        for (let isLost = true; isLost;) {
          nth += 1;
          const id = await proposal(`lost-${String(nth)}`);
          const lossy = losing(nth, isMade);
          await Promise.allSettled([approvePlanLine(lossy.db, id, skus, BY)]);
          isLost = lossy.isLost();
          const where = `call ${String(nth)}`;
          expect(await stateOf(id), where).toBe((await made(id)) === 1 ? "approved" : "proposed");
          await approvePlanLine(env.DB, id, skus, BY);
          expect([await stateOf(id), await made(id)], where).toEqual(["approved", 1]);
          expect(await approvePlanLine(env.DB, id, skus, BY), where).toMatchObject({ ok: false, code: "order_state" });
        }
        expect(nth).toBeGreaterThan(4);
      },
    );

    it.each([
      { kind: "transfer", skus: 1 },
      { kind: "order", skus: 24 },
    ])("makes one $kind of two approvals at once", async ({ kind, skus }) => {
      const id = await (await proposals(kind))("twice");
      const before = await moves();
      await Promise.all([approvePlanLine(env.DB, id, skus, BY), approvePlanLine(env.DB, id, skus, BY)]);
      expect([await stateOf(id), await made(id)]).toEqual(["approved", 1]);
      expect(before).toEqual({ transfers: 0, orders: 0 });
      expect(await moves()).toEqual({ transfers: kind === "transfer" ? 1 : 0, orders: kind === "order" ? 1 : 0 });
    });

    it("refuses the one of two approvals at once whose quantity was not sent, and keeps one record of it", async () => {
      const id = await (await proposals("transfer"))("twice");
      const quantities = [2, 5];
      const answers = await Promise.all(quantities.map((skus) => approvePlanLine(env.DB, id, skus, BY)));
      const line = (await plan()).lines.find((each) => each.id === id);
      expect(quantities.filter((_, nth) => answers[nth]?.ok)).toEqual([line?.quantity]);
      expect(answers).toContainEqual(expect.objectContaining({ ok: false, code: "order_state" }));
      const records = env.DB.prepare(
        "SELECT json_extract(detail, '$.quantity') AS quantity FROM audit_log WHERE action = 'plan_line.approve'",
      );
      expect((await records.all()).results).toEqual([{ quantity: line?.quantity }]);
    });

    it("drafts no second line for an item being approved, so its need is sent once, and drafts it a minute on", async () => {
      const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
      const open = async () => (await plan()).lines.filter((line) => line.state === "proposed");
      await draftPlan(env.DB, "run-1", NOW, 7);
      const drafted = await open();
      const [first] = drafted;
      if (first === undefined) throw new Error("the plan proposes nothing");
      // Held, its answer lost.
      await Promise.allSettled([approvePlanLine(losing(1, true).db, first.id, first.proposed, BY)]);
      await draftPlan(env.DB, "run-1", at(20), 7);
      // The lines drafted with it stand as they were: what each proposes goes with what the others do.
      expect(await open()).toEqual(drafted);
      await draftPlan(env.DB, "run-1", at(61), 7);
      const again = await open();
      expect(again.map(({ id: _id, ...line }) => line)).toEqual(drafted.map(({ id: _id, ...line }) => line));
      expect(again.map(({ id }) => id)).not.toContain(first.id);
    });

    it("neither rejects nor replaces a line sent, or being approved, and does both a minute on", async () => {
      const proposal = await proposals("transfer");
      const [sent, held] = [await proposal("sent"), await proposal("held")];
      // Sent, and held by an approval, neither of which was answered to the end.
      await env.DB.prepare(
        `INSERT INTO stock_transfers (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at)
         VALUES ('sent', 'solvent', 1, 'delhi-room', 'gurgaon-room', 'in_transit', 'test', ?1)`,
      )
        .bind(NOW.toISOString())
        .run();
      await env.DB.prepare("UPDATE plan_lines SET decided_at = ?1 WHERE id IN ('sent', 'held')")
        .bind(NOW.toISOString())
        .run();
      const at = (seconds: number) => ({ ...BY, now: new Date(NOW.getTime() + seconds * 1000) });
      for (const id of [sent, held]) {
        expect(await rejectPlanLine(env.DB, id, "Not now.", at(10)), id).toMatchObject({ code: "order_state" });
      }
      await draftPlan(env.DB, "run-1", at(10).now, 7);
      expect([await stateOf(sent), await stateOf(held)]).toEqual(["approved", "proposed"]);
      expect(await rejectPlanLine(env.DB, sent, "Not now.", at(90))).toMatchObject({ code: "order_state" });
      await draftPlan(env.DB, "run-1", at(90).now, 7);
      expect(await stateOf(held)).toBeUndefined();
    });

    /** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
    const numbers = (seed: number) => {
      let state = seed;
      return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
      };
    };

    it.each(Array.from({ length: 30 }, (_, nth) => nth + 1))(
      "sends no need twice, and says what was sent, whatever is approved, lost, rejected or drafted again, seed %i",
      async (seed) => {
        const next = numbers(seed);
        const pick = <Of>(from: readonly Of[]) => from[Math.floor(next() * from.length)];
        // Every other time Delhi has more than Gurgaon is short of, so that only the plan keeps it from being sent twice.
        if (seed % 2 === 0)
          await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "delhi-room", counted: 90 });
        const sent = async () =>
          (await env.DB.prepare("SELECT id, quantity FROM stock_transfers").all<{ id: string; quantity: number }>())
            .results;
        const total = (amounts: readonly number[]) => amounts.reduce((sum, each) => sum + each, 0);
        const open = async () => (await plan()).lines.filter((line) => line.state === "proposed");
        await draftPlan(env.DB, "run-1", NOW, 7);
        const loans = (lines: Plan["lines"]) => lines.filter((line) => line.kind === "transfer");
        const needed = total(loans(await open()).map((line) => line.proposed));
        expect(needed).toBeGreaterThan(0);
        const steps: string[] = [];
        let now = NOW;

        for (let step = 0; step < 12; step += 1) {
          now = new Date(now.getTime() + Math.floor(next() * 35) * 1000);
          const by = { ...BY, now };
          const line = pick((await plan()).lines);
          const roll = next();
          if (line === undefined || roll < 0.35) {
            await draftPlan(env.DB, "run-1", now, 7);
            steps.push("draft");
          } else if (roll < 0.45) {
            await rejectPlanLine(env.DB, line.id, "Not now.", by);
            steps.push(`reject ${line.id.slice(0, 4)}`);
          } else {
            const asked = Array.from({ length: next() < 0.3 ? 2 : 1 }, () => ({
              skus: line.kind === "order" ? line.proposed : 1 + Math.floor(next() * line.proposed),
              // The first call, which holds the line, is lost as often as all the rest.
              lost: next() < 0.7 ? (next() < 0.5 ? 1 : 2 + Math.floor(next() * 5)) : 99,
              isMade: next() < 0.5,
            }));
            steps.push(`approve ${line.id.slice(0, 4)} ${JSON.stringify(asked)}`);
            const answers = await Promise.allSettled(
              asked.map(({ skus, lost, isMade }) => approvePlanLine(losing(lost, isMade).db, line.id, skus, by)),
            );
            const moved = (await sent()).find((each) => each.id === line.id)?.quantity;
            for (const [nth, answer] of answers.entries()) {
              if (answer.status !== "fulfilled" || !answer.value.ok || line.kind === "order") continue;
              expect(moved, steps.join("; ")).toBe(asked[nth]?.skus);
            }
          }
          const where = `seed ${String(seed)}: ${steps.join("; ")}`;
          const transfers = await sent();
          const { lines } = await plan();
          for (const each of lines) {
            expect(each.state === "approved", where).toBe((await made(each.id)) === 1);
            const moved = transfers.find(({ id }) => id === each.id);
            if (moved !== undefined) expect(each.quantity, where).toBe(moved.quantity);
          }
          const proposed = loans(lines).filter(({ state }) => state === "proposed");
          const wanted = total([...transfers.map((each) => each.quantity), ...proposed.map((each) => each.proposed)]);
          expect(wanted, where).toBeLessThanOrEqual(needed);
        }
      },
    );

    it("leaves a line approved before its transfer had its ID as it is", async () => {
      const id = await (await proposals("transfer"))("older");
      await env.DB.prepare("UPDATE plan_lines SET state = 'approved', quantity = 1, decided_at = ?1 WHERE id = ?2")
        .bind(NOW.toISOString(), id)
        .run();
      expect(await approvePlanLine(env.DB, id, 1, BY)).toMatchObject({ code: "order_state" });
      expect([await stateOf(id), await made(id)]).toEqual(["approved", 0]);
    });
  });

  it("is drafted again on request from the latest forecast, and refused before any forecast has run", async () => {
    const drafted = await job.opsPost("/api/supply-plan/draft");
    expect((await drafted.json<Plan>()).lines).toHaveLength(3);
    const forecast = await (
      await request(job.ops, "/api/stock/forecast")
    ).json<{
      run: { run_on: string } | null;
      lines: { city: string; unit: string }[];
    }>();
    expect(forecast.run?.run_on).toBe("2026-09-21");
    expect(forecast.lines.map((line) => line.unit)).toEqual(["ml", "ml"]);
    expect(forecast.lines.map((line) => line.city).sort()).toEqual(["Delhi", "Gurgaon"]);

    await env.DB.batch([env.DB.prepare("DELETE FROM forecast_lines"), env.DB.prepare("DELETE FROM forecast_runs")]);
    expect((await job.opsPost("/api/supply-plan/draft")).status).toBe(409);
    const none = await (
      await request(job.ops, "/api/stock/forecast?city=Gurgaon")
    ).json<{ run: unknown; lines: unknown[] }>();
    expect(none).toEqual({ run: null, lines: [] });
  });
});
