// Add-ons the technician adds at a visit under way (src/domain/booking/add-ons-on-the-day.ts,
// docs/decisions/0431-add-ons.md): what is offered and at what price to the client, the add-on added once with the
// visit's end grown by its minutes, and the visits where none may be added. Run with two add-ons, dye and Scalp care.
// NOW is Monday 21 September 2026, 12 noon in India. Every name, number and price here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addOnTheDay } from "../../../src/domain/booking/add-ons-on-the-day.ts";
import { createPaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createLogger } from "../../../src/log.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { discounted } from "../../../src/policy/discount-codes.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { aHold, aPerson, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { captureLogs, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, JOB, PERSON, SAMEER, working, type Working } from "../job-fixtures.ts";
import { addOnsSet, DYE, SCALP } from "./add-on-fixtures.ts";

const path = `/api/tech/jobs/${JOB}/add-ons`;
let job: Working;

interface Listed {
  offered: { code: string; price: number; in_kit: number | null; late: boolean; next_at: string | null }[];
  added: { code: string; price: number; from: string; agreed: boolean; link: unknown }[];
}
const listed = async () => (await job.get(path)).json<Listed>();
const add = (code: string, event = "event-add-01") => job.post(path, { code }, event);
const visitEnd = () =>
  env.DB.prepare("SELECT window_end FROM appointments WHERE id = ?1").bind(JOB).first<string>("window_end");

/** Imran's service visit under way, the two add-ons on sale. */
async function theVisit(type = "service", payments?: ReturnType<typeof createPaymentsProvider>) {
  job = await working(type, payments === undefined ? {} : { payments });
  await env.DB.prepare("UPDATE appointments SET tier = 'standard' WHERE id = ?1").bind(JOB).run();
  await addOnsSet(NOW);
  await job.workTo("checklist");
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

describe("what is offered", () => {
  it("is each add-on at its price, in the order ops added them, at a service visit under way", async () => {
    await theVisit();
    expect(await listed()).toEqual({
      offered: [
        {
          code: DYE.code,
          name: DYE.name,
          minutes: 30,
          price: DYE.price.amount,
          in_kit: null,
          late: false,
          next_at: null,
        },
        {
          ...{ code: SCALP.code, name: SCALP.name, minutes: 20, price: SCALP.price.amount },
          ...{ in_kit: null, late: false, next_at: null },
        },
      ],
      added: [],
    });
  });

  it("is at a first fit and a replacement too", async () => {
    await theVisit("replacement");
    expect((await listed()).offered.map((each) => each.code)).toEqual([DYE.code, SCALP.code]);
  });

  it("says how many are in the kit of the consumable an add-on uses", async () => {
    await theVisit();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO consumables (code, name, unit, unit_cost, reorder_kit, created_at, updated_at)
         VALUES ('hair_dye', 'Hair dye', 'tube', 9000, 1, ?1, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare("UPDATE add_ons SET consumable = 'hair_dye' WHERE code = 'dye'"),
      env.DB.prepare(
        `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, actor_kind,
           actor, created_at)
         VALUES ('m1', 'hair_dye', 'kit', ?1, 3, 'counted', 'staff', 'ops@example.test', ?2),
                ('m2', 'hair_dye', 'kit', ?1, -1, 'written_off', 'staff', 'ops@example.test', ?2)`,
      ).bind(IMRAN, NOW.toISOString()),
    ]);
    expect((await listed()).offered.map((each) => each.in_kit)).toEqual([2, null]);
  });

  it("says one would run into the next visit, which does not stop it, and none while the next is far off", async () => {
    await theVisit();
    const next = (start: string, end: string) =>
      env.DB.prepare("UPDATE appointments SET window_start = ?2, window_end = ?3 WHERE id = ?1")
        .bind("visit-next", start, end)
        .run();
    await aVisit({
      ...{ id: "visit-next", person_id: PERSON, type: "service", status: "scheduled", technician_id: IMRAN },
      ...{ window_start: "2026-09-21T09:40:00.000Z", window_end: "2026-09-21T10:40:00.000Z" },
    });
    expect((await listed()).offered.map((each) => each.late)).toEqual([true, true]);
    // Each names when the next visit starts, for the technician to see.
    const nextAt = "2026-09-21T09:40:00.000Z";
    expect((await listed()).offered.map((each) => each.next_at)).toEqual([nextAt, nextAt]);
    await next("2026-09-21T11:30:00.000Z", "2026-09-21T12:30:00.000Z");
    expect((await listed()).offered.map((each) => each.late)).toEqual([false, false]);
    expect((await listed()).offered.map((each) => each.next_at)).toEqual([null, null]);
    await next("2026-09-21T09:40:00.000Z", "2026-09-21T10:40:00.000Z");
    expect((await add(DYE.code)).status).toBe(201);
  });

  it("tells ops of one added late on Tasks, by the next visit, until it is taken off", async () => {
    await theVisit();
    const lateTasks = async () => {
      const board = await (
        await request(job.ops, "/api/tasks")
      ).json<{
        groups: { group: string; tasks: { id: string; person: { id: string }; facts: unknown }[] }[];
      }>();
      return board.groups.find((each) => each.group === "late_for_next_visit")?.tasks ?? [];
    };
    await aVisit({
      ...{ id: "visit-far", person_id: PERSON, type: "service", status: "scheduled", technician_id: IMRAN },
      ...{ window_start: "2026-09-21T12:30:00.000Z", window_end: "2026-09-21T13:30:00.000Z" },
    });
    expect((await add(SCALP.code)).status).toBe(201);
    expect(await lateTasks()).toEqual([]);

    const end = await visitEnd();
    if (end === null) throw new Error("the visit under way has no end");
    await aVisit({
      ...{ id: "visit-next", person_id: PERSON, type: "service", status: "scheduled", technician_id: IMRAN },
      ...{ window_start: end, window_end: "2026-09-21T11:40:00.000Z" },
    });
    expect((await add(DYE.code, "event-add-02")).status).toBe(201);
    expect(await lateTasks()).toMatchObject([
      {
        id: "visit-next",
        person: { id: PERSON },
        facts: { kind: "service", starts_at: end, technician: "Imran Qureshi", minutes: DYE.minutes },
      },
    ]);

    expect((await job.remove(`${path}/${DYE.code}`)).status).toBe(204);
    expect(await lateTasks()).toEqual([]);
  });

  it("is free where a credit pays for the visit", async () => {
    await theVisit();
    await aHold({ person_id: PERSON, technician_id: IMRAN, state: "booked", appointment_id: JOB, use_credit: 1 });
    expect((await listed()).offered.map((each) => each.price)).toEqual([0, 0]);
  });

  it("takes off the share a code took off the visit, and nothing more for a fixed one", async () => {
    await theVisit();
    const code = (id: string, kind: string, value: number) =>
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES (?1, ?1, ?2, ?3, 1, 1, 1, 0, 'ops@example.test', ?4)`,
      ).bind(id, kind, value, NOW.toISOString());
    const use = (id: string, codeId: string, removed: string | null) =>
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at,
           removed_at)
         VALUES (?1, ?2, ?3, ?4, 'technician', ?5, ?6, ?7)`,
      ).bind(id, codeId, PERSON, JOB, IMRAN, NOW.toISOString(), removed);
    await env.DB.batch([code("TENOFF", "percent", 10), use("u1", "TENOFF", null)]);
    // 10% off Rs. 761.90 before GST is Rs. 76; Rs. 685.90 with 5% GST comes to Rs. 720.
    expect((await listed()).offered.map((each) => each.price)).toEqual([72_000, 45_000]);
    await env.DB.batch([
      env.DB.prepare("UPDATE discount_code_uses SET removed_at = ?1").bind(NOW.toISOString()),
      code("FLAT200", "amount", 20_000),
      use("u2", "FLAT200", null),
    ]);
    expect((await listed()).offered.map((each) => each.price)).toEqual([DYE.price.amount, SCALP.price.amount]);
  });

  describe("under a code of 10%, at most Rs. 250", () => {
    /** The code on the visit, having taken `off` from its price in paise before GST; null where that is not fixed yet. */
    const capped = (off: number | null) =>
      env.DB.batch([
        env.DB.prepare(
          `INSERT INTO discount_codes (id, code, kind, value, cap, covers_first_fit, covers_service, covers_replacement,
             once_per_client, created_by, created_at)
           VALUES ('CAPPED', 'CAPPED', 'percent', 10, 25000, 1, 1, 1, 0, 'ops@example.test', ?1)`,
        ).bind(NOW.toISOString()),
        env.DB.prepare(
          `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, amount_off, given_by, given_by_id,
             created_at)
           VALUES ('u1', 'CAPPED', ?1, ?2, ?3, 'technician', ?4, ?5)`,
        ).bind(PERSON, JOB, off, IMRAN, NOW.toISOString()),
      ]);
    const less = (addOn: typeof DYE, off: number) => discounted(addOn.price, off).amount;
    const prices = async () => (await listed()).offered.map((each) => each.price);

    it("takes only what the visit left of the limit, and nothing once an add-on took that", async () => {
      await theVisit();
      await capped(20_000);
      // Rs. 50 is left: less than Dye's Rs. 76.19, more than Scalp care's Rs. 47.62.
      expect(await prices()).toEqual([less(DYE, 5_000), less(SCALP, 4_762)]);
      expect((await add(DYE.code)).status).toBe(201);
      expect(await prices()).toEqual([SCALP.price.amount]);
      expect((await job.remove(`${path}/${DYE.code}`)).status).toBe(204);
      expect((await prices()).at(-1)).toBe(less(SCALP, 4_762));
    });

    it("reads what the visit takes from its price where the code has not fixed it yet", async () => {
      await theVisit();
      await capped(null);
      // Ten per cent of the service's own price is over this limit, so none is left.
      await env.DB.prepare("UPDATE discount_codes SET cap = 15000").run();
      expect(await prices()).toEqual([DYE.price.amount, SCALP.price.amount]);
    });

    it("reads that from the price a demo was changed at, where the visit is one changed into the service", async () => {
      await theVisit();
      await capped(null);
      await env.DB.prepare("UPDATE discount_codes SET cap = 15000").run();
      const price = { amount: 105_000, amount_ex_gst: 100_000, gst_percent: 5 };
      const changed = { appointment_id: JOB, changed_at: NOW.toISOString(), minutes: 60, agreed_at: null };
      await writeRow("changed_demos", { ...changed, ...price }, {});
      // Rs. 100 of the Rs. 150 is off the visit's Rs. 1,000, so Rs. 50 is left.
      expect(await prices()).toEqual([less(DYE, 5_000), less(SCALP, 4_762)]);
    });

    it("is not written at a price whose share another add-on took since it was read", async () => {
      await theVisit();
      await capped(20_000);
      const asked = { technicianId: IMRAN, jobId: JOB, now: NOW };
      let raced = false;
      const dyeBetween = new Proxy(env.DB, {
        get(db, key) {
          if (key !== "batch") return Reflect.get(db, key, db) as unknown;
          return async (statements: D1PreparedStatement[]) => {
            if (!raced) {
              raced = true;
              await addOnTheDay(env.DB, { ...asked, code: DYE.code });
            }
            return db.batch(statements);
          };
        },
      });
      expect(await addOnTheDay(dyeBetween, { ...asked, code: SCALP.code })).toEqual({
        ok: false,
        refusal: "not_offered",
      });
      expect(await addOnTheDay(env.DB, { ...asked, code: SCALP.code })).toMatchObject({
        ok: true,
        added: { price: SCALP.price.amount },
      });
    });
  });
});

// The task is the next visit's client's, so the action that clears it writes its exit from their board.
describe("the next visit's task, as the action that clears it takes it off the board", () => {
  const NEXT = "44444444-4444-4444-8444-444444444441";
  const steps = async () => {
    for (const [step, body] of [
      ["checklist", { done: [] }],
      ["consumables", { items: [], short_reason: "other" }],
      ["photos", { phase: "after" }],
    ] as const)
      await job.post(`/api/tech/jobs/${JOB}/${step}`, body, `event-${step}-02`);
  };

  it.each([
    ["the add-on taken off", "other", `technician:${IMRAN}`, () => job.remove(`${path}/${DYE.code}`)],
    [
      "the visit closed",
      "visit_done",
      `technician:${IMRAN}`,
      async () => {
        await steps();
        return job.post(`/api/tech/jobs/${JOB}/outcome`, { outcome: "done" }, "event-outcome-01");
      },
    ],
    [
      "the visit closed for the technician",
      "visit_done",
      "ops@localhost",
      async () => {
        // Its phone lost after the add-on went, the visit is closed once its window has begun.
        await env.DB.prepare("UPDATE appointments SET window_start = ?2 WHERE id = ?1")
          .bind(JOB, "2026-09-21T05:00:00.000Z")
          .run();
        return job.opsPost(`/api/visits/${JOB}/close`, {
          ...{ outcome: "done", reason: "Phone lost" },
          ...{ started_at: "2026-09-21T05:00:00.000Z", ended_at: "2026-09-21T06:20:00.000Z" },
        });
      },
    ],
  ] as const)("goes with %s, as %s, by whoever did it, and no one else's", async (_action, how, by, act) => {
    await theVisit();
    await aPerson({ id: NEXT, name: "Kabir Sood" });
    await aVisit({
      ...{ id: "visit-next", person_id: NEXT, type: "service", status: "scheduled", technician_id: IMRAN },
      ...{ window_start: "2026-09-21T09:40:00.000Z", window_end: "2026-09-21T10:40:00.000Z" },
    });
    expect((await add(DYE.code)).status).toBe(201);
    const late = async () =>
      (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks.filter(
        (task) => task.group === "late_for_next_visit",
      );
    expect((await late()).map((task) => task.person?.id)).toEqual([NEXT]);

    expect((await act()).status).toBeLessThan(300);

    expect(await late()).toEqual([]);
    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
    ).all();
    expect(exits.results.filter((exit) => exit.task_group === "late_for_next_visit")).toEqual([
      { task_group: "late_for_next_visit", subject_id: "visit-next", person_id: NEXT, how, closed_by: by },
    ]);
    expect(exits.results.filter((exit) => exit.person_id === NEXT)).toHaveLength(1);
  });

  it("goes with the next visit begun, as other, by its technician, and no one else's", async () => {
    const NEXT_VISIT = "22222222-2222-4222-8222-222222222229";
    const TODAY = (time: string) => `2026-09-21T${time}:00.000Z`;
    await theVisit();
    await aPerson({ id: NEXT, name: "Kabir Sood" });
    // At the start of the visit under way, so it takes a check-in now, an hour before.
    await aVisit({ id: NEXT_VISIT, person_id: NEXT, technician_id: IMRAN, window_start: TODAY("07:30") });
    expect((await add(DYE.code)).status).toBe(201);
    // Sameer's visit under way, an add-on added there late, and his next client's visit after it.
    const { id: under = "" } = await aVisit({
      status: "in_progress",
      technician_id: SAMEER,
      window_start: TODAY("06:00"),
    });
    const priced = { minutes: 30, amount: 0, amount_ex_gst: 0, gst_percent: 18, late: 1 };
    const added = { add_on: DYE.code, added_at: NOW.toISOString(), added_from: "visit", ...priced };
    await writeRow("appointment_add_ons", { appointment_id: under, ...added }, {});
    const { id: theirs = "" } = await aVisit({ technician_id: SAMEER, window_start: TODAY("07:30") });
    const late = async () =>
      (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks
        .filter((task) => task.group === "late_for_next_visit")
        .map((task) => task.id)
        .sort();
    expect(await late()).toEqual([NEXT_VISIT, theirs].sort());

    const arrived = await job.post(
      `/api/tech/jobs/${NEXT_VISIT}/checkin`,
      { lat: 28.3988, lng: 77.07 },
      "event-next-01",
    );
    expect(await arrived.json()).toMatchObject({ passed: true });
    // Arrived and not yet begun, it may still be late.
    expect(await late()).toEqual([NEXT_VISIT, theirs].sort());

    expect((await job.post(`/api/tech/jobs/${NEXT_VISIT}/start`, undefined, "event-next-02")).status).toBe(202);

    expect(await late()).toEqual([theirs]);
    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
    ).all();
    // Every other task of Kabir's the start takes off goes with it; none of anyone else's.
    expect(exits.results.filter((exit) => exit.task_group === "late_for_next_visit")).toEqual([
      {
        ...{ task_group: "late_for_next_visit", subject_id: NEXT_VISIT, person_id: NEXT },
        ...{ how: "other", closed_by: `technician:${IMRAN}` },
      },
    ]);
    expect(exits.results.filter((exit) => exit.person_id !== NEXT)).toEqual([]);
  });
});

describe("adding one", () => {
  beforeEach(() => theVisit());

  it("is kept once, waiting for the client, and the visit ends later by its minutes", async () => {
    const before = await visitEnd();
    const first = await add(DYE.code);
    expect(first.status).toBe(201);
    const made = { code: DYE.code, name: DYE.name, minutes: 30, price: DYE.price.amount, from: "visit" };
    expect(await first.json()).toEqual({ ...made, agreed: false, link: null });
    // A second tap after the phone stopped waiting is answered as made, and grows nothing again.
    expect(await (await add(DYE.code, "event-add-02")).json()).toEqual({ ...made, agreed: false, link: null });
    expect(before).toBe("2026-09-21T09:00:00.000Z");
    expect(await visitEnd()).toBe("2026-09-21T09:30:00.000Z");
    expect((await add(SCALP.code, "event-add-03")).status).toBe(201);
    expect(await visitEnd()).toBe("2026-09-21T09:50:00.000Z");
    const now = await listed();
    expect(now.offered).toEqual([]);
    expect(now.added.map((each) => each.code)).toEqual([DYE.code, SCALP.code]);
  });

  it("grows the visit by both where two are added at once, each read before the other is written", async () => {
    let scalpFirst = true;
    const scalpBetween = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          if (scalpFirst) {
            scalpFirst = false;
            await addOnTheDay(env.DB, { technicianId: IMRAN, jobId: JOB, now: NOW, code: SCALP.code });
          }
          return db.batch(statements);
        };
      },
    });

    const asked = { technicianId: IMRAN, jobId: JOB, now: NOW, code: DYE.code };
    expect(await addOnTheDay(scalpBetween, asked)).toMatchObject({ ok: true });
    expect(await visitEnd()).toBe("2026-09-21T09:50:00.000Z");
  });

  it("is written with the code it was priced under, and not at all where a code went on after its price was read", async () => {
    await env.DB.prepare(
      `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
         once_per_client, created_by, created_at)
       VALUES ('TENOFF', 'TENOFF', 'percent', 10, 1, 1, 1, 0, 'ops@example.test', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const use = (id: string) =>
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES (?1, 'TENOFF', ?2, ?3, 'technician', ?4, ?5)`,
      ).bind(id, PERSON, JOB, IMRAN, NOW.toISOString());
    let entered = false;
    const codeBetween = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          if (!entered) await use("u1").run();
          entered = true;
          return db.batch(statements);
        };
      },
    });
    const asked = { technicianId: IMRAN, jobId: JOB, now: NOW, code: DYE.code };
    expect(await addOnTheDay(codeBetween, asked)).toEqual({ ok: false, refusal: "not_offered" });
    expect(await visitEnd()).toBe("2026-09-21T09:00:00.000Z");

    // Asked again, it is priced under the code and kept with it, and its price before the code.
    expect(await addOnTheDay(env.DB, asked)).toMatchObject({ ok: true, added: { price: 72_000 } });
    const row = await env.DB.prepare(
      "SELECT amount, listed_amount, code_use_id FROM appointment_add_ons WHERE appointment_id = ?1",
    )
      .bind(JOB)
      .first();
    expect(row).toEqual({ amount: 72_000, listed_amount: DYE.price.amount, code_use_id: "u1" });
  });

  it("is refused for one not offered, switched off, or unknown", async () => {
    await env.DB.prepare("UPDATE add_ons SET offered = 0 WHERE code = 'scalp_care'").run();
    expect((await add(SCALP.code)).status).toBe(404);
    expect((await add("henna")).status).toBe(404);
    expect((await add("Not a code")).status).toBe(400);
    expect(await visitEnd()).toBe("2026-09-21T09:00:00.000Z");
  });

  it("is refused at a visit not started, closed, another technician's, or a demo", async () => {
    await env.DB.prepare("UPDATE appointments SET status = 'dispatched' WHERE id = ?1").bind(JOB).run();
    expect((await job.get(path)).status).toBe(404);
    expect((await add(DYE.code)).status).toBe(404);
    await env.DB.prepare("UPDATE appointments SET status = 'in_progress', technician_id = ?2 WHERE id = ?1")
      .bind(JOB, SAMEER)
      .run();
    expect((await add(DYE.code)).status).toBe(404);
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2, type = 'consultation' WHERE id = ?1")
      .bind(JOB, IMRAN)
      .run();
    expect((await add(DYE.code)).status).toBe(404);
    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM appointment_add_ons").first<number>("n");
    expect(rows).toBe(0);
  });
});

it("offers none at a demo and fit in one visit, whose add-ons are booked with it, and lists those booked", async () => {
  await theVisit("first_fit");
  await env.DB.batch([
    env.DB.prepare("UPDATE appointments SET one_visit = 'booked' WHERE id = ?1").bind(JOB),
    env.DB.prepare(
      `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
         gst_percent)
       VALUES (?1, ?2, ?3, 'booking', 30, ?4, ?5, ?6)`,
    ).bind(JOB, DYE.code, NOW.toISOString(), DYE.price.amount, DYE.price.amount_ex_gst, DYE.price.gst_percent),
  ]);
  const { offered, added } = await listed();
  expect(offered).toEqual([]);
  expect(added.map((each) => [each.code, each.from])).toEqual([[DYE.code, "booking"]]);
  expect((await add(SCALP.code)).status).toBe(404);
});

it("offers none while no payment is taken online, as each is paid for by a link", async () => {
  await theVisit("service", createPaymentsProvider("none", null, { fetch, log: createLogger() }));
  expect((await listed()).offered).toEqual([]);
  expect((await add(DYE.code)).status).toBe(404);
});
