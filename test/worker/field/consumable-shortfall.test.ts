// A job short of the consumables its service expects says why, and ops are given a task to check it against the kit
// (src/policy/consumable-shortfall.ts, ADR 0222). NOW is Monday 21 September 2026, 12 noon in India. Every name and
// number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, request } from "../helpers.ts";
import { JOB, SAMEER, working, type Working } from "../job-fixtures.ts";

let job: Working;

const step = (body: unknown, event = "event-consumables-01") =>
  job.post(`/api/tech/jobs/${JOB}/consumables`, body, event);

interface Task {
  readonly id: string;
  readonly facts: { reason?: string; technician?: string; short?: unknown[] };
}

const shortTasks = async (): Promise<Task[]> => {
  const board = await (await request(job.ops, "/api/tasks")).json<{ groups: { group: string; tasks: Task[] }[] }>();
  return board.groups.find((each) => each.group === "consumables_short")?.tasks ?? [];
};

beforeEach(async () => {
  await markDatabase();
  job = await working();
  for (const consumable of [
    { name: "Tape strips", unit: "strip", sku_cost: 1200 },
    { name: "Solvent", unit: "ml", sku_cost: 50 },
  ]) {
    expect((await job.opsPost("/api/consumables", consumable)).status).toBe(200);
  }
  await job.opsPost("/api/service-usage", {
    visit_type: "service",
    tier: "standard",
    items: [
      { code: "tape_strips", quantity: 4 },
      { code: "solvent", quantity: 10 },
    ],
  });
  await job.workTo("consumables");
});

describe("an item a visit used", () => {
  it("is not deleted, and says so, though none of it was ever in stock", async () => {
    await step({ items: [{ code: "tape_strips", quantity: 4 }], short_reason: "ran_out" });
    const refused = await job.opsPost("/api/consumables/tape_strips/delete");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "used_on_visit" } });
  });
});

describe("counts naming items ops deleted", () => {
  it("are refused naming each of those beside the field, and never one only retired", async () => {
    for (const [name, end, body] of [
      ["Glue", "retire", { from: "2026-09-21" }],
      ["Dye", "delete", undefined],
      ["Wax", "delete", undefined],
    ] as const) {
      expect((await job.opsPost("/api/consumables", { name, unit: "tube", sku_cost: 100 })).status).toBe(200);
      const ended = await job.opsPost(`/api/consumables/${name.toLowerCase()}/${end}`, body);
      expect(ended.status, `${end} ${name}`).toBeLessThan(300);
    }
    const items = ["dye", "tape_strips", "glue", "wax"].map((code) => ({ code, quantity: 1 }));
    const refused = await step({ items, short_reason: "other" });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "invalid_request", fields: ["items", "items.dye", "items.wax"] },
    });
    const known = items.filter((item) => item.code === "tape_strips" || item.code === "glue");
    expect((await step({ items: known, short_reason: "other" }, "event-consumables-02")).status).toBe(202);
  });
});

describe("a job short of what its service expects", () => {
  it("is refused without a reason, and taken with one, which gives ops a task naming what was short", async () => {
    const short = { items: [{ code: "tape_strips", quantity: 4 }] };
    const refused = await step(short);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["short_reason"] } });
    expect(await shortTasks()).toEqual([]);

    expect((await step({ ...short, short_reason: "ran_out" })).status).toBe(202);
    const [task] = await shortTasks();
    expect(task).toMatchObject({
      id: JOB,
      facts: { reason: "ran_out", short: [{ name: "Solvent", expected: 10, used: 0 }] },
    });
  });

  it("owes a reason for nothing used at all, and none for what was expected", async () => {
    expect((await step({ items: [] })).status).toBe(400);
    const asExpected = {
      items: [
        { code: "tape_strips", quantity: 4 },
        { code: "solvent", quantity: 10 },
      ],
    };
    expect((await step(asExpected)).status).toBe(202);
    expect(await shortTasks()).toEqual([]);
  });

  it("takes the task away when a corrected step is no longer short", async () => {
    await step({ items: [], short_reason: "client_supplies" });
    expect(await shortTasks()).toHaveLength(1);
    const corrected = {
      items: [
        { code: "tape_strips", quantity: 4 },
        { code: "solvent", quantity: 10 },
      ],
    };
    expect((await step(corrected, "event-consumables-02")).status).toBe(202);
    expect(await shortTasks()).toEqual([]);
  });

  it("leaves the board once ops close it, checked against the kit", async () => {
    await step({ items: [], short_reason: "other" });
    const closed = await job.opsPost(`/api/tasks/consumables_short/${JOB}/close`, { reason: "Kit counted, all there" });
    expect(closed.status).toBe(204);
    expect(await shortTasks()).toEqual([]);
    const row = await env.DB.prepare("SELECT settled_at FROM consumable_shortfalls WHERE appointment_id = ?1")
      .bind(JOB)
      .first<{ settled_at: string | null }>();
    expect(row?.settled_at).not.toBeNull();
  });
});

describe("an add-on that uses an item from the kit (docs/decisions/0431-add-ons.md)", () => {
  const ASIS = [
    { code: "tape_strips", quantity: 4 },
    { code: "solvent", quantity: 10 },
  ];

  /** Dye uses the kit's hair dye, and the visit holds it: agreed unless said, and taken off if said. */
  const dyeOnTheVisit = async (row: { agreed?: boolean; removed?: boolean } = {}) => {
    expect((await job.opsPost("/api/consumables", { name: "Hair dye", unit: "tube", sku_cost: 30_000 })).status).toBe(
      200,
    );
    const at = "2026-09-21T06:00:00.000Z";
    await env.DB.batch([
      env.DB.prepare("UPDATE add_ons SET minutes = 30, consumable = 'hair_dye' WHERE code = 'dye'"),
      env.DB.prepare(
        `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
           gst_percent, agreed_at, removed_at)
         VALUES (?1, 'dye', ?2, 'visit', 30, 80000, 76190, 5, ?3, ?4)`,
      ).bind(JOB, at, row.agreed === false ? null : at, row.removed === true ? at : null),
    ]);
  };

  const dyeOffered = async () => {
    const card = await (
      await job.get(`/api/tech/jobs/${JOB}`)
    ).json<{
      consumables: { code: string; expected: number }[];
    }>();
    return card.consumables.find((each) => each.code === "hair_dye")?.expected;
  };

  it("starts the step at one more, takes one from the kit, and is short without it", async () => {
    await dyeOnTheVisit();
    expect(await dyeOffered()).toBe(1);

    expect((await step({ items: ASIS, short_reason: "other" })).status).toBe(202);
    expect((await shortTasks())[0]?.facts.short).toEqual([{ name: "Hair dye", expected: 1, used: 0 }]);

    expect((await step({ items: [...ASIS, { code: "hair_dye", quantity: 1 }] }, "event-consumables-02")).status).toBe(
      202,
    );
    expect(await shortTasks()).toEqual([]);
    const kit = await env.DB.prepare(
      "SELECT SUM(quantity) AS moved FROM stock_movements WHERE consumable_code = 'hair_dye' AND location = 'kit'",
    ).first<{ moved: number }>();
    expect(kit?.moved).toBe(-1);
  });

  it("expects nothing of one taken off, or not yet agreed to", async () => {
    await dyeOnTheVisit({ removed: true });
    expect(await dyeOffered()).toBe(0);
    expect((await step({ items: ASIS })).status).toBe(202);

    await env.DB.prepare("UPDATE appointment_add_ons SET removed_at = NULL, agreed_at = NULL").run();
    expect(await dyeOffered()).toBe(0);
    expect((await step({ items: ASIS }, "event-consumables-02")).status).toBe(202);
    expect(await shortTasks()).toEqual([]);
  });
});

describe("a consultation, which uses nothing from the kit", () => {
  it("answers a step a phone queued before as landed, and records nothing and takes nothing from the kit", async () => {
    await env.DB.prepare("UPDATE appointments SET type = 'consultation' WHERE id = ?1").bind(JOB).run();
    const answer = await step({ items: [{ code: "tape_strips", quantity: 4 }] });

    expect(answer.status).toBe(202);
    expect(await answer.json()).toMatchObject({ event_id: "event-consumables-01", write_state: "written" });
    const recorded = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM job_events WHERE kind = 'consumables') AS events,
         (SELECT COUNT(*) FROM consumables_used) AS used, (SELECT COUNT(*) FROM stock_movements) AS moved`,
    ).first();
    expect(recorded).toEqual({ events: 0, used: 0, moved: 0 });
    expect(await shortTasks()).toEqual([]);
  });

  it("refuses the technician it was taken from, as any step, and tells them nothing more of it", async () => {
    await env.DB.prepare("UPDATE appointments SET type = 'consultation', technician_id = ?2 WHERE id = ?1")
      .bind(JOB, SAMEER)
      .run();
    const answer = await step({ items: [] });

    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "superseded", fields: ["technician"] } });
  });
});
