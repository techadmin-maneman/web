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
import { interruptedDb, seeded, type CallEnds } from "../interrupted-db.ts";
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

  describe("approved, or drafted again, while something else happens", () => {
    const by = (id: string, now = NOW) => ({ actor: { kind: "staff", id }, requestId: `request-${id}`, now }) as const;
    const losing = (lost: number, ends: CallEnds) => interruptedDb((nth) => (nth === lost ? ends : "answered"));
    const open = async () => (await plan()).lines.filter((line) => line.state === "proposed");
    const firstOf = async (kind: string) => {
      const line = (await open()).find((each) => each.kind === kind);
      if (line === undefined) throw new Error(`the plan proposes no ${kind}`);
      return line;
    };
    /** Each line approved, by whom and at how much; and each transfer or order made, the same way. */
    const approved = async () =>
      (
        await env.DB.prepare(
          "SELECT kind, decided_by AS by, quantity FROM plan_lines WHERE state = 'approved' ORDER BY 1, 2, 3",
        ).all()
      ).results;
    const made = async () =>
      (
        await env.DB.prepare(
          `SELECT 'transfer' AS kind, sent_by AS by, quantity FROM stock_transfers
           UNION ALL SELECT 'order', o.drafted_by, l.quantity * l.sku_size FROM purchase_orders o
             JOIN po_lines l ON l.po_id = o.id
           ORDER BY 1, 2, 3`,
        ).all()
      ).results;
    const recorded = async () =>
      (
        await env.DB.prepare(
          `SELECT json_extract(detail, '$.kind') AS kind, actor AS by, json_extract(detail, '$.quantity') AS quantity
           FROM audit_log WHERE action = 'plan_line.approve' ORDER BY 1, 2, 3`,
        ).all()
      ).results;
    const unitsOf = (lines: readonly { proposed: number }[]) => lines.reduce((sum, line) => sum + line.proposed, 0);
    /** What is sent between the stockrooms, and what is still proposed to be. */
    const wanted = async () => {
      const sent = await env.DB.prepare("SELECT COALESCE(SUM(quantity), 0) AS sent FROM stock_transfers").first<number>(
        "sent",
      );
      return (sent ?? 0) + unitsOf((await open()).filter((line) => line.kind === "transfer"));
    };

    it.each(
      ["transfer", "order"].flatMap((kind) => (["unmade", "unanswered"] as const).map((ends) => ({ kind, ends }))),
    )("says a $kind is approved only where it is made, and makes it once, whichever call is $ends", async (lost) => {
      const { kind, ends } = lost;
      let isReached = true;
      for (let nth = 1; isReached; nth += 1) {
        isReached = false;
        await env.DB.prepare("DELETE FROM plan_lines WHERE state = 'proposed'").run();
        await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "delhi-room", counted: 8 });
        await env.DB.prepare("UPDATE stock_transfers SET to_place = 'central' WHERE state = 'in_transit'").run();
        await draftPlan(env.DB, "run-1", NOW, 7);
        const line = await firstOf(kind);
        const before = (await made()).length;
        const db = interruptedDb((call) => {
          isReached ||= call === nth;
          return call === nth ? ends : "answered";
        });
        await Promise.allSettled([approvePlanLine(db, line.id, line.proposed, by("asha"))]);
        expect(await approved(), `call ${String(nth)}`).toEqual(await made());
        await approvePlanLine(env.DB, line.id, line.proposed, by("asha"));
        expect((await made()).length, `call ${String(nth)}`).toBe(before + 1);
        expect(await approved(), `call ${String(nth)}`).toEqual(await made());
        expect(await recorded(), `call ${String(nth)}`).toHaveLength(before + 1);
      }
    });

    it.each(["transfer", "order"])("makes one %s of two approvals at once, and names who made it", async (kind) => {
      await draftPlan(env.DB, "run-1", NOW, 7);
      const line = await firstOf(kind);
      const asked = [
        { who: "asha", skus: line.proposed },
        { who: "bela", skus: kind === "order" ? line.proposed + 12 : 2 },
      ];
      const answers = await Promise.all(asked.map(({ who, skus }) => approvePlanLine(env.DB, line.id, skus, by(who))));
      const won = asked.filter((_, nth) => answers[nth]?.ok);
      expect(won).toHaveLength(1);
      expect(answers).toContainEqual(expect.objectContaining({ ok: false, code: "order_state" }));
      const theirs = won.map(({ who, skus }) => ({ kind, by: who, quantity: skus }));
      expect([await approved(), await made(), await recorded()]).toEqual([theirs, theirs, theirs]);
    });

    it("writes one of an approval and a rejection at once, and one record", async () => {
      await draftPlan(env.DB, "run-1", NOW, 7);
      const line = await firstOf("transfer");
      const answers = await Promise.all([
        approvePlanLine(env.DB, line.id, line.proposed, by("asha")),
        rejectPlanLine(env.DB, line.id, "Not now.", by("bela")),
      ]);
      expect(answers.filter((each) => each.ok)).toHaveLength(1);
      expect(await approved()).toEqual(await made());
      const records = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'plan_line.%'").first(
        "n",
      );
      expect(records).toBe(1);
    });

    it("keeps no rejection without its record", async () => {
      await draftPlan(env.DB, "run-1", NOW, 7);
      const line = await firstOf("transfer");
      for (const nth of [1, 2]) {
        await Promise.allSettled([rejectPlanLine(losing(nth, "unanswered"), line.id, "Not now.", by("asha"))]);
      }
      const counts = await env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM plan_lines WHERE state = 'rejected') AS rejected,
           (SELECT COUNT(*) FROM audit_log WHERE action = 'plan_line.reject') AS recorded`,
      ).first();
      expect(counts).toEqual({ rejected: 1, recorded: 1 });
    });

    it("proposes what is left where a line is approved between a draft's reading and its writing", async () => {
      await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "delhi-room", counted: 90 });
      await draftPlan(env.DB, "run-1", NOW, 7);
      const needed = await wanted();
      const line = await firstOf("transfer");
      let isApproved = false;
      const db = interruptedDb(async (nth) => {
        if (nth === 3 && !isApproved) {
          isApproved = true;
          expect(await approvePlanLine(env.DB, line.id, 4, by("asha"))).toEqual({ ok: true });
        }
        return "answered" as const;
      });
      await draftPlan(db, "run-1", NOW, 7);
      expect(isApproved).toBe(true);
      expect(await wanted()).toBe(needed);
    });

    it("leaves the plan as it was where stock never stands still", async () => {
      await draftPlan(env.DB, "run-1", NOW, 7);
      const before = await open();
      let counted = 20;
      const db = interruptedDb(async () => {
        counted += 1;
        await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "delhi-room", counted });
        return "answered" as const;
      });
      await expect(draftPlan(db, "run-1", NOW, 7)).rejects.toThrow("stock kept moving");
      expect((await open()).map(({ id }) => id)).toEqual(before.map(({ id }) => id));
    });

    it.each(Array.from({ length: 30 }, (_, nth) => nth + 1))(
      "sends no need twice, and says what was sent and by whom, whatever is approved, lost, rejected or drafted, seed %i",
      async (seed) => {
        const next = seeded(seed);
        const upTo = (most: number) => 1 + Math.floor(next() * most);
        // Every other time Delhi has more than Gurgaon is short of, so that only the plan keeps it from being sent twice.
        if (seed % 2 === 0)
          await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: "delhi-room", counted: 90 });
        await draftPlan(env.DB, "run-1", NOW, 7);
        const needed = await wanted();
        expect(needed).toBeGreaterThan(0);
        const steps: string[] = [];
        const approve = async (who: string) => {
          const { lines } = await plan();
          const line = lines[Math.floor(next() * lines.length)];
          if (line === undefined) return;
          const skus = line.kind === "order" ? line.proposed : upTo(line.proposed);
          const [lost, ends] = [upTo(20), next() < 0.5 ? "unmade" : "unanswered"] as const;
          steps.push(`${who} approves ${line.id.slice(0, 4)} at ${String(skus)}, call ${String(lost)} ${ends}`);
          await Promise.allSettled([approvePlanLine(losing(lost, ends), line.id, skus, by(who))]);
        };
        for (let step = 0; step < 10; step += 1) {
          const roll = next();
          if (roll < 0.15) {
            const line = (await plan()).lines[0];
            steps.push("reject");
            if (line !== undefined) await rejectPlanLine(env.DB, line.id, "Not now.", by("carol"));
          } else if (roll < 0.55) {
            // A draft, with an approval made whole before one of its calls, and perhaps a call lost.
            const [beside, lost] = [upTo(4), upTo(8)];
            steps.push(`draft, an approval before call ${String(beside)}, call ${String(lost)} lost`);
            const db = interruptedDb(async (nth) => {
              if (nth === beside) await approve("asha");
              return nth === lost ? "unanswered" : "answered";
            });
            await Promise.allSettled([draftPlan(db, "run-1", NOW, 7)]);
          } else if (roll < 0.75) {
            await Promise.all([approve("asha"), approve("bela")]);
          } else if (roll < 0.85) {
            await Promise.allSettled([approve("asha"), draftPlan(env.DB, "run-1", NOW, 7)]);
          } else await approve("bela");
          const where = `seed ${String(seed)}: ${steps.join("; ")}`;
          expect(await approved(), where).toEqual(await made());
          expect(await wanted(), where).toBeLessThanOrEqual(needed);
        }
      },
    );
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
