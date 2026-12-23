// Clients moved as things change about them (src/domain/flows/moving.ts), by a real change of their record: within the
// minute, once whatever is told twice or late, and never by a pass that read them before it. A change nobody told of is
// found by the day's look. NOW is Monday 21 September 2026, 6 pm in India; the demo was on Saturday. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AFTER_DEMO, FIT_NUDGES } from "../../../src/domain/flows/after-visit.ts";
import { moveAll, moveTold } from "../../../src/domain/flows/moving.ts";
import { serveTimed } from "../../../src/domain/flows/timed.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { cancelCustomOrder } from "../../../src/domain/purchasing/custom-orders.ts";
import { meterDatabase } from "../../../src/lib/d1-meter.ts";
import { createLogger } from "../../../src/log.ts";
import { markDatabase } from "../basics.ts";
import {
  aConsent,
  aCreditSpent,
  aCustomOrder,
  aHairProfile,
  aHold,
  aPerson,
  aTechnician,
  aVisit,
} from "../fixtures/index.ts";
import { merge } from "../merging/merged.ts";
import { FIGURES, minute, passOf } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const DEMO = "2026-09-19T04:30:00.000Z";
const NOW = new Date("2026-09-21T12:30:00.000Z");
const later = (seconds: number, from = NOW) => new Date(from.getTime() + seconds * 1000);
const DAY = 86_400;

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const demoOf = async (person: string): Promise<string> => {
  const visit = {
    person_id: person,
    technician_id: "t1",
    type: "consultation",
    status: "completed",
    window_start: DEMO,
  };
  return (await aVisit(visit)).id ?? "";
};
const FIT = { person_id: PERSON, technician_id: "t1", type: "first_fit", window_start: "2026-10-05T04:30:00.000Z" };
const outcome = (visit: string, lost: string | null = null) =>
  run(
    `INSERT INTO visit_outcomes (id, appointment_id, outcome, lost_reason, updated_at) VALUES ('o', ?1, 'done', ?2, ?3)`,
    visit,
    lost,
    NOW.toISOString(),
  );
const agrees = (person = PERSON) =>
  aConsent(person, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1", granted: 1 });

const standsAt = (person = PERSON) =>
  env.DB.prepare("SELECT step FROM flow_runs WHERE person_id = ?1 AND flow_id = 'after'").bind(person).first("step");
const count = (table: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first("n");
const kinds = async () =>
  (await env.DB.prepare("SELECT kind FROM outbound_messages ORDER BY created_at").all<{ kind: string }>()).results.map(
    ({ kind }) => kind,
  );

const nudges = (now = NOW) => passOf([AFTER_DEMO, FIT_NUDGES], now);
const day = (now: Date) => moveAll({ db: env.DB, now, log: createLogger() }, FIGURES);

/** A database that lets something happen between a pass's reads and what it writes. */
const changedDuring = (between: () => Promise<unknown>): D1Database =>
  new Proxy(env.DB, {
    get: (db, name) => {
      if (name === "batch")
        return async (statements: D1PreparedStatement[]) => {
          await between();
          return db.batch(statements);
        };
      const value: unknown = Reflect.get(db, name);
      return typeof value === "function" ? (value.bind(db) as unknown) : value;
    },
  });
const nudgesWith = (between: () => Promise<unknown>) =>
  serveTimed({ db: changedDuring(between), now: NOW, log: createLogger(), hours: 18, figures: FIGURES }, [FIT_NUDGES]);

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON });
  await aConsent(PERSON);
});

describe("someone in a flow", () => {
  it("moves within the minute of each change, there and back, and is sent nothing by it", async () => {
    await demoOf(PERSON);
    await nudges();
    expect(await standsAt()).toBe("week_none");
    const { id = "" } = await aVisit(FIT);
    await agrees();
    expect(await minute(later(60))).toBe(1);
    expect(await standsAt()).toBe("week_booked");
    await run("UPDATE appointments SET status = 'cancelled' WHERE id = ?1", id);
    await minute(later(120));
    // Asked again at the check above: they agree now, so the nudge is next, and goes from its own job.
    expect(await standsAt()).toBe("nudge");
    expect(await kinds()).toEqual([]);
    await nudges(later(180));
    expect(await kinds()).toEqual(["fit_nudge"]);
  });

  it("goes back to where they were once a demo marked lost is put right", async () => {
    await agrees();
    const demo = await demoOf(PERSON);
    await nudges();
    await outcome(demo, "price");
    await minute(later(60));
    expect(await standsAt()).toBe("lost_wait");
    await run("UPDATE visit_outcomes SET lost_reason = NULL WHERE appointment_id = ?1", demo);
    await minute(later(120));
    expect(await standsAt()).toBe("week");
    expect(await kinds()).toEqual(["fit_nudge"]);
  });

  it("is moved once by a change told twice, late, or looked at by two passes at once", async () => {
    await agrees();
    await demoOf(PERSON);
    await nudges();
    await aVisit(FIT);
    await run("INSERT INTO flow_events (id, person_id, event, at) VALUES ('twice', ?1, 'visit', ?2)", PERSON, DEMO);
    await Promise.all([minute(later(60)), minute(later(60))]);
    expect(await standsAt()).toBe("week_booked");
    const { step_since: since } = (await env.DB.prepare("SELECT step_since FROM flow_runs").first()) ?? {};
    await run("INSERT INTO flow_events (id, person_id, event, at) VALUES ('late', ?1, 'visit', ?2)", PERSON, DEMO);
    await minute(later(600));
    expect(await env.DB.prepare("SELECT step, step_since FROM flow_runs").first()).toEqual({
      step: "week_booked",
      step_since: since,
    });
  });

  it("is found by the day's look where nobody told of the change", async () => {
    await agrees();
    await demoOf(PERSON);
    await nudges();
    await aVisit(FIT);
    await run("DELETE FROM flow_events");
    expect(await minute(later(60))).toBe(0);
    expect(await standsAt()).toBe("week");
    await day(later(120));
    expect(await standsAt()).toBe("week_booked");
    expect(await kinds()).toEqual(["fit_nudge"]);
  });

  it("is left as it is on a version walked from its start", async () => {
    await run("DELETE FROM flow_versions WHERE flow_id = 'after' AND version = 2");
    await demoOf(PERSON);
    await nudges();
    const before = await env.DB.prepare("SELECT * FROM flow_runs").first();
    await aVisit(FIT);
    await minute(later(60));
    await day(later(120));
    expect(await env.DB.prepare("SELECT * FROM flow_runs").first()).toEqual(before);
  });
});

describe("a change between a message being chosen and being written", () => {
  beforeEach(async () => {
    await agrees();
    await demoOf(PERSON);
  });

  it("keeps it from being sent, and they move at the next minute", async () => {
    await nudges(new Date("2026-09-20T12:30:00.000Z"));
    expect(await kinds()).toEqual(["consultation_follow_up"]);
    const book = vi.fn(async () => {
      if (book.mock.calls.length === 1) await aVisit(FIT);
    });
    expect((await nudgesWith(book)).messages).toEqual([]);
    await minute(later(60));
    expect(await standsAt()).toBe("week_booked");
    expect(await nudges(later(120))).toEqual([]);
  });

  it("keeps it from one merged meanwhile into a record with a fit booked", async () => {
    await nudges(new Date("2026-09-20T12:30:00.000Z"));
    const { id: kept = "" } = await aPerson({ mobile_e164: "+919876544444" });
    await aVisit({ ...FIT, person_id: kept });
    const join = vi.fn(async () => {
      if (join.mock.calls.length === 1) expect(await merge(kept, PERSON, NOW)).toBe("merged");
    });
    expect((await nudgesWith(join)).messages).toEqual([]);
    await minute(later(60));
    expect(await standsAt(kept)).toBe("week_booked");
    expect(await nudges(later(120))).toEqual([]);
  });

  it("holds it back though the change was looked at already, and it goes at the next pass", async () => {
    await nudges(new Date("2026-09-20T12:30:00.000Z"));
    const told = vi.fn(async () => {
      if (told.mock.calls.length > 1) return;
      await run(
        "INSERT INTO flow_events (id, person_id, event, at, looked_at) VALUES ('e', ?1, 'visit', ?2, ?2)",
        PERSON,
        NOW.toISOString(),
      );
    });
    expect((await nudgesWith(told)).messages).toEqual([]);
    expect(await nudges(later(60))).toHaveLength(1);
  });

  it("is not written over where another pass moved them meanwhile, though nothing new was told", async () => {
    await nudges(new Date("2026-09-20T12:30:00.000Z"));
    const moved = vi.fn(async () => {
      if (moved.mock.calls.length === 1) await run("UPDATE flow_runs SET step = 'week_booked'");
    });
    expect((await nudgesWith(moved)).messages).toEqual([]);
    expect(await standsAt()).toBe("week_booked");
  });

  it("is kept a minute once looked at, for a pass that read them before it", async () => {
    await nudges(new Date("2026-09-20T12:30:00.000Z"));
    await run("INSERT INTO flow_events (id, person_id, event, at) VALUES ('e', ?1, 'visit', ?2)", PERSON, DEMO);
    await minute(NOW);
    expect(await count("flow_events")).toBe(1);
    await minute(later(59));
    expect(await count("flow_events")).toBe(1);
    await minute(later(60));
    expect(await count("flow_events")).toBe(0);
  });
});

describe("the minute", () => {
  it("reads next to nothing with nothing told, however many are in a flow", async () => {
    const costOf = async () => {
      const meter = meterDatabase(env.DB);
      const figures = vi.fn(() => Promise.resolve(FIGURES));
      await moveTold({ db: meter.db, now: NOW, log: createLogger() }, figures);
      expect(figures).not.toHaveBeenCalled();
      return meter.usage();
    };
    const empty = await costOf();
    for (let n = 0; n < 40; n += 1) {
      const person = `22222222-2222-4222-8222-2222222222${String(n).padStart(2, "0")}`;
      await aPerson({ id: person, mobile_e164: `+9198100001${String(n).padStart(2, "0")}` });
      await demoOf(person);
    }
    await nudges();
    expect(await count("flow_runs")).toBe(40);
    expect(await costOf()).toEqual(empty);
    expect(empty).toMatchObject({ rowsWritten: 0, queries: 2 });
    expect(empty.rowsRead).toBeLessThanOrEqual(2);
  });

  it("looks at 200 changes, the first told first, and leaves the rest to the next", async () => {
    await agrees();
    await demoOf(PERSON);
    await nudges();
    await run("DELETE FROM flow_events");
    const { id: other = "" } = await aPerson({ mobile_e164: "+919810000301" });
    await run(
      `WITH RECURSIVE n (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM n WHERE n < 200)
       INSERT INTO flow_events (id, person_id, event, at) SELECT 'e' || n, ?1, 'visit', ?2 FROM n`,
      other,
      DEMO,
    );
    await aVisit(FIT);
    expect(await count("flow_events")).toBe(201);
    await minute(later(60));
    expect(await standsAt()).toBe("week");
    await minute(later(120));
    expect(await standsAt()).toBe("week_booked");
  });

  it("keeps what was told where its look fails, for the next", async () => {
    await agrees();
    await demoOf(PERSON);
    await nudges();
    await aVisit(FIT);
    const refused = () => Promise.reject(new Error("the settings cannot be read"));
    await expect(moveTold({ db: env.DB, now: later(60), log: createLogger() }, refused)).rejects.toThrow();
    await minute(later(120));
    expect(await standsAt()).toBe("week_booked");
  });
});

describe("the day's look", () => {
  it("closes what nothing could go from, in a flow switched off too", async () => {
    await demoOf(PERSON);
    await nudges();
    await run("UPDATE flows SET is_on = 0");
    await day(later(5 * DAY));
    expect(await count("flow_runs WHERE ended_at IS NOT NULL")).toBe(0);
    await day(later(7 * DAY));
    expect(await count("flow_runs WHERE ended_at IS NOT NULL")).toBe(1);
  });
});

describe("the flows are told", () => {
  const at = NOW.toISOString();
  const patch = () =>
    run("INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES ('p', ?1, 'mono', ?2)", PERSON, at);
  const attributed = () => run("INSERT INTO person_attribution (person_id, updated_at) VALUES (?1, ?2)", PERSON, at);

  it.each([
    ["a visit booked", "visit", () => aVisit(FIT)],
    ["a visit called off", "visit", () => run("UPDATE appointments SET status = 'cancelled'")],
    ["a paid booking", "paid_booking", () => aHold({ person_id: PERSON, technician_id: "t1" })],
    ["a consent", "consent", () => agrees()],
    ["an outcome", "visit_outcome", () => run("UPDATE visit_outcomes SET lost_reason = 'price'")],
    ["a person marked lost", "person_lost", () => run("UPDATE person_attribution SET lost_reason = 'price'")],
    ["a patch of their own", "own_patch", patch],
    ["the hair questions", "hair_questions", () => aHairProfile(PERSON)],
    ["an order", "patch_ordered", () => aCustomOrder({ person_id: PERSON })],
  ])("of %s", async (_, event, change) => {
    const demo = await demoOf(PERSON);
    await outcome(demo);
    await attributed();
    await nudges();
    await run("DELETE FROM flow_events");
    await change();
    const { results } = await env.DB.prepare("SELECT DISTINCT person_id, event FROM flow_events").all();
    expect(results).toContainEqual({ person_id: PERSON, event });
  });

  it("of an order called off, and its write still knows it was", async () => {
    await agrees();
    await demoOf(PERSON);
    await nudges();
    await aCustomOrder({ id: "k1", person_id: PERSON, state: "awaiting_payment" });
    await minute(later(60));
    expect(await standsAt()).toBe("week_booked");
    const actor = { kind: "staff", id: "ops@localhost" } as const;
    const written = { actor, requestId: "test", now: later(90) };
    expect(await cancelCustomOrder(env.DB, "k1", "care", written)).toBe(true);
    await minute(later(120));
    expect(await standsAt()).toBe("week");
  });

  it("nothing of an order that could not be called off, nor of one of someone in no flow", async () => {
    const written = { actor: { kind: "staff", id: "ops@localhost" }, requestId: "test", now: later(90) } as const;
    await aCustomOrder({ id: "k1", person_id: PERSON, state: "awaiting_payment" });
    expect(await cancelCustomOrder(env.DB, "k1", "care", written)).toBe(true);
    expect(await count("flow_events")).toBe(0);
    await demoOf(PERSON);
    await nudges();
    await run("DELETE FROM flow_events");
    expect(await cancelCustomOrder(env.DB, "k1", "care", { ...written, now: later(120) })).toBe(false);
    expect(await count("flow_events")).toBe(0);
  });

  it("of a free visit used", async () => {
    const demo = await demoOf(PERSON);
    await nudges();
    const given = { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: NOW } as const;
    await grantCredits(env.DB, { ...given, expiresAt: later(90 * DAY) }).run();
    expect(await count("flow_events")).toBe(0);
    await aCreditSpent(PERSON, demo);
    expect(await count("flow_events WHERE event = 'free_visit'")).toBe(1);
  });

  it("nothing of someone in no flow", async () => {
    await aVisit(FIT);
    await agrees();
    expect(await count("flow_events")).toBe(0);
  });
});
