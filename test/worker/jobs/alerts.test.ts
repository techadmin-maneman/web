// Alerts told once, with the IDs and the console link to act on, and told again while they stay open.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createAlertOnce,
  createResolveAlert,
  retellUndelivered,
  type AlertOnce,
} from "../../../src/domain/platform/alerts.ts";
import { HOUR_MS } from "../../../src/lib/durations.ts";
import { createLogger } from "../../../src/log.ts";
import { captureLogs, NOW } from "../basics.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";

let told: string[];
let alertOnce: AlertOnce;

function alertOnceOn(db: D1Database, now: () => Date = () => NOW): AlertOnce {
  return createAlertOnce({
    db,
    alert: (message) => {
      told.push(message);
      return Promise.resolve();
    },
    now,
    environment: "staging",
    log: createLogger(),
  });
}

const hoursAfter = (instant: Date, hours: number): Date => new Date(instant.getTime() + hours * HOUR_MS);

const resolveAlert = createResolveAlert({ db: env.DB, now: () => NOW });

const stored = () =>
  env.DB.prepare(
    "SELECT key, message, link, count, first_seen_at, last_seen_at, resolved_at FROM alerts ORDER BY rowid",
  )
    .all()
    .then((answer) => answer.results);

async function raiseTimes(times: number, raised: Parameters<AlertOnce>[0]): Promise<void> {
  for (let time = 0; time < times; time += 1) await alertOnce(raised);
}

beforeEach(() => {
  captureLogs();
  told = [];
  alertOnce = alertOnceOn(env.DB);
});

describe("alertOnce", () => {
  it("tells ops the first time, with a link into the console, and keeps the alert", async () => {
    await alertOnce({ key: `refund:${PERSON}`, message: "Refund rfnd_1 failed.", link: `/clients/${PERSON}` });

    expect(told).toEqual([`Refund rfnd_1 failed. https://ops-staging.maneman.in/clients/${PERSON}`]);
    expect(await stored()).toEqual([
      {
        key: `refund:${PERSON}`,
        message: "Refund rfnd_1 failed.",
        link: `/clients/${PERSON}`,
        count: 1,
        first_seen_at: NOW.toISOString(),
        last_seen_at: NOW.toISOString(),
        resolved_at: null,
      },
    ]);
  });

  it("counts it again without telling anyone, until it has happened ten times", async () => {
    await raiseTimes(9, { key: "k", message: "Books refused payment pay-1." });
    expect(told).toEqual(["Books refused payment pay-1."]);
    expect(await stored()).toMatchObject([{ count: 9 }]);

    await raiseTimes(1, { key: "k", message: "Books refused payment pay-1." });
    expect(told).toEqual([
      "Books refused payment pay-1.",
      "Still open since Mon 21 Sep, 12 pm, 10 times: Books refused payment pay-1.",
    ]);

    await raiseTimes(90, { key: "k", message: "Books refused payment pay-1." });
    expect(told).toHaveLength(3);
    expect(told[2]).toBe("Still open since Mon 21 Sep, 12 pm, 100 times: Books refused payment pay-1.");
  });

  it("waits for a failure expected now and then to happen `after` times", async () => {
    await raiseTimes(2, { key: "k", message: "Codes are failing.", after: 3 });
    expect(told).toEqual([]);

    await raiseTimes(1, { key: "k", message: "Codes are failing.", after: 3 });
    expect(told).toEqual(["Codes are failing."]);

    await raiseTimes(27, { key: "k", message: "Codes are failing.", after: 3 });
    expect(told).toEqual(["Codes are failing.", "Still open since Mon 21 Sep, 12 pm, 30 times: Codes are failing."]);
  });

  it("records when ops were told, which is when the alert waits on Tasks: not before its `after`-th sighting", async () => {
    const toldAt = () => env.DB.prepare("SELECT told_at FROM alerts WHERE key = 'k'").first("told_at");
    const later = new Date(NOW.getTime() + 60_000);
    let now = NOW;
    alertOnce = createAlertOnce({
      db: env.DB,
      alert: () => Promise.resolve(),
      now: () => now,
      environment: "staging",
      log: createLogger(),
    });

    await raiseTimes(2, { key: "k", message: "Codes are failing.", after: 3 });
    expect(await toldAt()).toBeNull();

    now = later;
    await raiseTimes(2, { key: "k", message: "Codes are failing.", after: 3 });
    expect(await toldAt()).toBe(later.toISOString());

    await alertOnce({ key: "once", message: "A refund failed." });
    expect(await env.DB.prepare("SELECT told_at FROM alerts WHERE key = 'once'").first("told_at")).toBe(
      later.toISOString(),
    );
  });

  it("tells the chat again at the first sighting a day after it was last told, while it stays open", async () => {
    let now = NOW;
    alertOnce = alertOnceOn(env.DB, () => now);
    const raised = { key: `invoice_draft:${PERSON}`, message: "Invoice inv-1 is a draft." };

    await alertOnce(raised);
    now = hoursAfter(NOW, 23);
    await alertOnce(raised);
    expect(told).toEqual(["Invoice inv-1 is a draft."]);

    now = hoursAfter(NOW, 24);
    await alertOnce(raised);
    expect(told).toEqual([
      "Invoice inv-1 is a draft.",
      "Still open since Mon 21 Sep, 12 pm, 3 times: Invoice inv-1 is a draft.",
    ]);

    now = hoursAfter(NOW, 47);
    await alertOnce(raised);
    expect(told).toHaveLength(2);
    now = hoursAfter(NOW, 48);
    await alertOnce(raised);
    expect(told[2]).toBe("Still open since Mon 21 Sep, 12 pm, 5 times: Invoice inv-1 is a draft.");
  });

  it("tells the chat again every six hours of a closed bridge, from its second reading", async () => {
    let now = NOW;
    alertOnce = alertOnceOn(env.DB, () => now);
    const raised = { key: "whatsapp_bridge", message: "The WhatsApp bridge is not connected.", after: 2 };

    await alertOnce(raised);
    now = hoursAfter(NOW, 1);
    await alertOnce(raised);
    now = hoursAfter(NOW, 6);
    await alertOnce(raised);
    expect(told).toEqual(["The WhatsApp bridge is not connected."]);

    now = hoursAfter(NOW, 7);
    await alertOnce(raised);
    expect(told).toEqual([
      "The WhatsApp bridge is not connected.",
      "Still open since Mon 21 Sep, 12 pm, 4 times: The WhatsApp bridge is not connected.",
    ]);
  });

  it("keeps when ops were first told, and moves when they were last told", async () => {
    let now = NOW;
    alertOnce = alertOnceOn(env.DB, () => now);
    const times = () => env.DB.prepare("SELECT told_at, last_told_at FROM alerts WHERE key = 'k'").first();

    await alertOnce({ key: "k", message: "A refund failed." });
    now = hoursAfter(NOW, 25);
    await alertOnce({ key: "k", message: "A refund failed." });

    expect(await times()).toEqual({ told_at: NOW.toISOString(), last_told_at: now.toISOString() });
  });

  it("tells the chat once when two sightings past the clock come together", async () => {
    let now = NOW;
    alertOnce = alertOnceOn(env.DB, () => now);
    await alertOnce({ key: "k", message: "A refund failed." });

    now = hoursAfter(NOW, 25);
    await Promise.all([
      alertOnce({ key: "k", message: "A refund failed." }),
      alertOnce({ key: "k", message: "A refund failed." }),
    ]);

    expect(told).toHaveLength(2);
    expect(await stored()).toMatchObject([{ count: 3 }]);
  });

  it("records when ops were told, which is when the alert waits on Tasks: not before its `after`-th sighting", async () => {
    const toldAt = () => env.DB.prepare("SELECT told_at FROM alerts WHERE key = 'k'").first("told_at");
    const later = new Date(NOW.getTime() + 60_000);
    let now = NOW;
    alertOnce = createAlertOnce({
      db: env.DB,
      alert: () => Promise.resolve(),
      now: () => now,
      environment: "staging",
      log: createLogger(),
    });

    await raiseTimes(2, { key: "k", message: "Codes are failing.", after: 3 });
    expect(await toldAt()).toBeNull();

    now = later;
    await raiseTimes(2, { key: "k", message: "Codes are failing.", after: 3 });
    expect(await toldAt()).toBe(later.toISOString());

    await alertOnce({ key: "once", message: "A refund failed." });
    expect(await env.DB.prepare("SELECT told_at FROM alerts WHERE key = 'once'").first("told_at")).toBe(
      later.toISOString(),
    );
  });

  it("keeps apart alerts with different keys", async () => {
    await alertOnce({ key: "a", message: "A." });
    await alertOnce({ key: "b", message: "B." });
    expect(told).toEqual(["A.", "B."]);
  });

  it("treats an alert raised after it was resolved as a new one", async () => {
    await raiseTimes(2, { key: "k", message: "The bridge is closed." });
    await resolveAlert("k");
    await alertOnce({ key: "k", message: "The bridge is closed." });

    expect(told).toEqual(["The bridge is closed.", "The bridge is closed."]);
    expect(await stored()).toMatchObject([
      { key: "k", count: 2, resolved_at: NOW.toISOString() },
      { key: "k", count: 1, resolved_at: null },
    ]);
  });

  it("resolving an alert nobody raised does nothing", async () => {
    await resolveAlert("never");
    expect(await stored()).toEqual([]);
  });

  it.each([
    ["it is counted", "INSERT INTO alerts"],
    ["it is marked told", "UPDATE alerts SET"],
  ])("still tells ops where the database never answers as %s", async (what, named) => {
    const never = () => new Promise<never>(() => undefined);
    const hung = { bind: () => ({ first: never, run: never, all: never }) } as unknown as D1PreparedStatement;
    const silent = {
      prepare: (sql: string) => (sql.includes(named) ? hung : env.DB.prepare(sql)),
      batch: never,
    } as unknown as D1Database;
    await alertOnceOn(silent)({ key: `silent ${what}`, message: "Call them." });
    expect(told).toEqual(["Call them."]);
  });

  it.each([
    ["marks it told once a slow sighting lands, and tells it no second time", true, NOW.toISOString(), 1],
    ["leaves a slow sighting untold where the chat did not take it", false, null, 2],
  ])("%s", async (what, isTaken, toldAt, times) => {
    // Kept at once, and answered only after its two seconds are over.
    const answersLate = (statement: D1PreparedStatement) => ({
      first: async () => {
        const row = await statement.first();
        await new Promise((resolve) => setTimeout(resolve, 2300));
        return row;
      },
    });
    const slow = {
      prepare: (sql: string) =>
        sql.includes("INSERT INTO alerts")
          ? { bind: (...values: unknown[]) => answersLate(env.DB.prepare(sql).bind(...values)) }
          : env.DB.prepare(sql),
    } as unknown as D1Database;
    const once = (db: D1Database) =>
      createAlertOnce({
        db,
        alert: (message) => Promise.resolve(told.push(message) > 0 && isTaken),
        now: () => NOW,
        environment: "staging",
        log: createLogger(),
      });
    await once(slow)({ key: what, message: "Call them." });
    expect(await env.DB.prepare("SELECT told_at FROM alerts").first("told_at")).toBe(toldAt);
    await once(env.DB)({ key: what, message: "Call them." });
    expect(told).toHaveLength(times);
  });

  it("still tells ops when the alert cannot be kept", async () => {
    const broken = {
      prepare: () => {
        throw new Error("D1 is down");
      },
    } as unknown as D1Database;
    const logs = captureLogs();

    await alertOnceOn(broken)({ key: "k", message: "Invoice inv-1 is a draft.", link: "/tasks" });

    expect(told).toEqual(["Invoice inv-1 is a draft. https://ops-staging.maneman.in/tasks"]);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "alert_not_stored", key: "k" }));
  });
});

describe("a telling the chat did not take", () => {
  const toldTimes = () => env.DB.prepare("SELECT told_at, last_told_at FROM alerts WHERE key = 'r1'").first();
  const retell = (into: string[], taken = true) =>
    retellUndelivered({
      db: env.DB,
      alert: (message) => {
        into.push(message);
        return Promise.resolve(taken);
      },
      now: () => hoursAfter(NOW, 0.1),
      environment: "staging",
      log: createLogger(),
    });

  // A failed post to the chat was counted as told, so an alert raised once never reached it.
  it("waits on Tasks untold, and the retell pass tells the chat once it takes it", async () => {
    const missed = createAlertOnce({
      db: env.DB,
      alert: () => Promise.resolve(false),
      now: () => NOW,
      environment: "staging",
      log: createLogger(),
    });
    await missed({ key: "r1", message: "Refund rfnd_1 was refused.", link: "/tasks" });
    expect(await toldTimes()).toEqual({ told_at: NOW.toISOString(), last_told_at: null });

    const retold: string[] = [];
    expect(await retell(retold, false)).toBe(0);
    expect(await toldTimes()).toMatchObject({ last_told_at: null });
    expect(await retell(retold)).toBe(1);
    expect(await retell(retold)).toBe(0);
    expect(retold.slice(1)).toEqual(["Refund rfnd_1 was refused. https://ops-staging.maneman.in/tasks"]);
    expect(await toldTimes()).toMatchObject({ last_told_at: hoursAfter(NOW, 0.1).toISOString() });
  });

  // A burst that hit the chat's limit was told back one post at a time, a pass stopping at the first refused
  // (docs/decisions/0277-alerts-that-come-sooner.md).
  it("tells the chat of every first telling it missed in one post", async () => {
    const missed = createAlertOnce({
      db: env.DB,
      alert: () => Promise.resolve(false),
      now: () => NOW,
      environment: "staging",
      log: createLogger(),
    });
    await missed({ key: "r1", message: "Refund rfnd_1 was refused." });
    await missed({ key: "r2", message: "Refund rfnd_2 was refused." });
    const retold: string[] = [];
    expect(await retell(retold)).toBe(2);
    expect(retold).toEqual([
      ["2 alerts the chat missed:", "• Refund rfnd_1 was refused.", "• Refund rfnd_2 was refused."].join("\n"),
    ]);
  });

  it("tells the urgent space what the chat still refuses once it has waited ten minutes", async () => {
    const missed = createAlertOnce({
      db: env.DB,
      alert: () => Promise.resolve(false),
      now: () => NOW,
      environment: "staging",
      log: createLogger(),
    });
    await missed({ key: "r1", message: "Refund rfnd_1 was refused." });
    const urgent: string[] = [];
    const pass = (minutes: number) =>
      retellUndelivered({
        db: env.DB,
        alert: () => Promise.resolve(false),
        urgent: (message) => {
          urgent.push(message);
          return Promise.resolve(true);
        },
        now: () => new Date(NOW.getTime() + minutes * 60_000),
        environment: "staging",
        log: createLogger(),
      });
    expect(await pass(5)).toBe(0);
    expect(urgent).toEqual([]);
    expect(await pass(10)).toBe(1);
    expect(urgent).toEqual(["The alert space is refusing posts. Refund rfnd_1 was refused."]);
    expect(await pass(15)).toBe(0);
    expect(urgent).toHaveLength(1);
  });

  it("keeps what it tells the urgent space within a phone push", async () => {
    const missed = createAlertOnce({
      db: env.DB,
      alert: () => Promise.resolve(false),
      now: () => NOW,
      environment: "staging",
      log: createLogger(),
    });
    for (let each = 0; each < 25; each += 1) {
      await missed({
        key: `long${String(each)}`,
        message: `Refund rfnd_${String(each)} was refused. ${"x".repeat(200)}`,
      });
    }
    const urgent: string[] = [];
    await retellUndelivered({
      db: env.DB,
      alert: () => Promise.resolve(false),
      urgent: (message) => {
        urgent.push(message);
        return Promise.resolve(true);
      },
      now: () => new Date(NOW.getTime() + 11 * 60_000),
      environment: "staging",
      log: createLogger(),
    });
    expect(new TextEncoder().encode(urgent[0] ?? "").length).toBeLessThanOrEqual(3_500);
    expect(urgent[0]).toMatch(/… and \d+ more on Tasks\.$/);
  });

  // A count that cannot be kept cannot reach `after` (docs/decisions/0277-alerts-that-come-sooner.md).
  it("tells nothing of an alert that waits for several sightings while nothing can be kept", async () => {
    const told: string[] = [];
    const broken = {
      prepare: () => {
        throw new Error("D1_ERROR: overloaded");
      },
    } as unknown as D1Database;
    const once = createAlertOnce({
      db: broken,
      alert: (message) => {
        told.push(message);
        return Promise.resolve(true);
      },
      now: () => NOW,
      environment: "staging",
      log: createLogger(),
    });
    await once({ key: "razorpay_event_failing:evt_1", message: "Event evt_1 failed.", after: 2 });
    expect(told).toEqual([]);
  });

  it("tells the chat of a key once in ten minutes while nothing can be kept", async () => {
    const broken = {
      prepare: () => {
        throw new Error("D1 is down");
      },
    } as unknown as D1Database;
    for (const minutes of [0, 1, 9, 11]) {
      await alertOnceOn(broken, () => new Date(NOW.getTime() + minutes * 60_000))({ key: "storm", message: "Down." });
    }
    expect(told).toEqual(["Down.", "Down."]);
  });
});

describe("the urgent space", () => {
  it("is told of money nothing books or gives back, and of nothing else, beside the alert space", async () => {
    const urgent: string[] = [];
    const telling = createAlertOnce({
      db: env.DB,
      alert: (message) => {
        told.push(message);
        return Promise.resolve();
      },
      urgent: (message) => {
        urgent.push(message);
        return Promise.resolve();
      },
      now: () => NOW,
      environment: "staging",
      log: createLogger(),
    });
    told = [];
    await telling({ key: "razorpay_payment_unheard:pay_1", message: "A payment nothing has booked." });
    await telling({ key: `crm_lead:${PERSON}`, message: "A lead the CRM sync gave up on." });
    expect(told).toEqual(["A payment nothing has booked.", "A lead the CRM sync gave up on."]);
    expect(urgent).toEqual(["A payment nothing has booked."]);
  });
});
