// What somebody said yes to and was told WhatsApp will confirm (src/domain/calls/late-yeses.ts), kept whatever fails after it, and
// told to Care where it cannot be. NOW is Monday 5 October 2026. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { letGoOfCalls } from "../../../src/domain/calls/calls-heard.ts";
import { callNotKept, keepLateYes, tellOfNobodys, type KnownOfIt } from "../../../src/domain/calls/late-yeses.ts";
import { createAlertOnce } from "../../../src/domain/platform/alerts.ts";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { ANSWERED_WITHIN_MS } from "../../../src/http/calling-provider.ts";
import { createLogger } from "../../../src/log.ts";
import { fakeDependencies, fakeQueue } from "../basics.ts";
import { visit, IMRAN } from "../booking/client-booking-fixtures.ts";
import { savedAddress } from "../helpers.ts";
import { asksWith, FRIDAY, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { approve } from "./made-up-agents.ts";
import { heldAt, heldFor } from "./slow-database.ts";
import { aCallTo, MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";

const [FRIDAY_AT, SATURDAY_AT] = ["2026-10-09T06:00:00.000Z", "2026-10-10T06:00:00.000Z"];
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const rows = async () =>
  (await env.DB.prepare("SELECT what, starts_at, asked_at, why, visit_id, was_start FROM late_yeses").all()).results;

beforeEach(async () => {
  await setUp();
});
afterEach(() => vi.useRealTimers());

/** A request whose work is held until after its answer, and what the call keeps once it is let go. */
async function late(what: "demo" | "move", reference: string, asked: object, seconds = 0) {
  const slow = heldAt("FROM serviceable_pincodes p");
  const body = JSON.stringify({ reference, day: FRIDAY, time: "11:30", pincode: SERVED, ...asked });
  const answered = () => asksWith(what, body, { db: slow.db, now: at(seconds) });
  expect((await heldFor(slow, answered)).body.answer).toBe("not_yet");
}

describe("a yes answered too late to know", () => {
  it("is kept with why, once the time turns out not to be free", async () => {
    await late("demo", await rings(), { time: "11:07" });
    const kept = { what: "demo", asked_at: NOW.toISOString(), why: "taken", visit_id: null, was_start: null };
    await expect.poll(rows).toEqual([{ ...kept, starts_at: "2026-10-09T05:37:00.000Z" }]);
  });

  it("is kept with the visit it was to move", async () => {
    await approve("calls_to_us", { books: "move" });
    await run("UPDATE call_agents SET kind_version = kind_version + 1");
    await savedAddress(PERSON, SERVED);
    const id = await visit(PERSON, "service", "scheduled", SATURDAY_AT, IMRAN);
    await late("move", await rings(), {});
    await expect
      .poll(rows)
      .toMatchObject([{ what: "move", starts_at: FRIDAY_AT, visit_id: id, was_start: SATURDAY_AT }]);
  });

  it("is taken out where the same time is asked again and answered in time, and stands for another time", async () => {
    const reference = await rings();
    await late("demo", reference, { time: "11:07" });
    const again = (time: string) =>
      asksWith("demo", JSON.stringify({ reference, day: FRIDAY, time, pincode: SERVED }), { now: at(5) });
    await again("11:08");
    expect(await rows()).toHaveLength(1);
    await again("11:07");
    expect(await rows()).toEqual([]);
  });

  it("is no yes at all where they were answered in time, once the time to answer has run out", async () => {
    const body = JSON.stringify({ reference: await rings(), day: FRIDAY, time: "11:07", pincode: SERVED });
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    expect((await asksWith("demo", body)).body.answer).toBe("not_free");
    await vi.advanceTimersByTimeAsync(ANSWERED_WITHIN_MS.tool + 1);
    expect(await rows()).toEqual([]);
  });

  it("is kept though they hang up, and the request ends, before it is answered", async () => {
    const [slow, after] = [heldAt("FROM serviceable_pincodes p"), [] as Promise<unknown>[]];
    const body = JSON.stringify({ reference: await rings(), day: FRIDAY, time: "11:07", pincode: SERVED });
    await heldFor(slow, () => asksWith("demo", body, { db: slow.db, after }));
    expect(after).toHaveLength(1);
    await Promise.all(after);
    expect(await rows()).toMatchObject([{ what: "demo", why: "taken" }]);
  });

  it("goes with whoever is erased", async () => {
    await late("demo", await rings(), { time: "11:07" });
    await expect.poll(rows).toHaveLength(1);
    const { payments, alertOnce } = fakeDependencies();
    const audit = {
      ...({ surface: "ops", actor: { kind: "system", id: "test" }, action: "person.erase", requestId: null } as const),
      subject: { kind: "person", id: PERSON } as const,
    };
    const options = { audit, payments, alertOnce, calling: null, requestId: "r", now: at(9), log: createLogger() };
    await eraseAndQueue({ ...env, CRM_QUEUE: fakeQueue() }, PERSON, options);
    expect(await rows()).toEqual([]);
  });
});

describe("keeping it", () => {
  beforeEach(async () => {
    await run(
      "INSERT INTO calls_to_us (id, provider, provider_call_id, heard_at) VALUES ('c', 'bolna', 'theirs', ?1)",
      NOW.toISOString(),
    );
  });

  const YES = { callId: "c", what: "demo", startsAt: FRIDAY_AT, askedAt: at(2).toISOString() } as const;
  /** The database, whose first writes of a yes refuse, or never answer though they land. */
  const failing = (times: number, how: "refuses" | "hangs") => {
    let left = times;
    const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(statement, {
        get: (own, key) => {
          if (key === "bind") return (...values: unknown[]) => wrap(own.bind(...values));
          if (key !== "run" || (left -= 1) < 0) return (Reflect.get(own, key) as () => unknown).bind(own);
          return how === "refuses"
            ? () => Promise.reject(new Error("lost"))
            : () => own.run().then(() => new Promise(() => undefined));
        },
      });
    return {
      prepare: (sql: string) => (sql.includes("INTO late_yeses") ? wrap(env.DB.prepare(sql)) : env.DB.prepare(sql)),
    } as D1Database;
  };
  const keeps = async (db: D1Database, known: KnownOfIt = {}, worked = Promise.resolve()) => {
    const alerts: string[] = [];
    const alertOnce = ({ key, link }: { key: string; link?: string }) => {
      alerts.push(`${key} ${link ?? ""}`);
      return Promise.resolve();
    };
    await keepLateYes(YES, {
      db,
      alertOnce,
      log: createLogger(),
      known,
      worked,
      tries: { at: [0, 40, 80], eachMs: 30 },
    });
    return alerts;
  };

  it.each(["refuses", "hangs"] as const)(
    "tries again where the database %s, and tells Care after three times",
    async (how) => {
      expect(await keeps(failing(2, how))).toEqual([]);
      expect(await rows()).toHaveLength(1);
      await run("DELETE FROM late_yeses");
      expect(await keeps(failing(3, how), { personId: PERSON })).toEqual([`call_yes_not_kept:c /clients/${PERSON}`]);
    },
  );

  it("is not written over by a try after one that landed unheard, nor by one asked for before it", async () => {
    const known: KnownOfIt = { visit: { id: "v", start: SATURDAY_AT } };
    await keeps(env.DB, known);
    await keeps(env.DB);
    await keepLateYes(
      { ...YES, askedAt: at(1).toISOString(), startsAt: SATURDAY_AT },
      {
        ...{
          db: env.DB,
          alertOnce: () => Promise.resolve(),
          log: createLogger(),
          known: {},
          worked: Promise.resolve(),
        },
      },
    );
    expect(await rows()).toMatchObject([{ starts_at: FRIDAY_AT, visit_id: "v", was_start: SATURDAY_AT }]);
  });

  it("keeps none of a call that is not ours, or was erased as it was said", async () => {
    await run("DELETE FROM calls_to_us");
    expect(await keeps(env.DB)).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("keeps one said on a call we placed ourselves", async () => {
    await run("DELETE FROM calls_to_us");
    await aCallTo(PERSON, { state: "placed" }, NOW);
    await run("UPDATE calls SET id = 'c'");
    expect(await keeps(env.DB)).toEqual([]);
    expect(await rows()).toHaveLength(1);
  });

  it("brings back none taken out while the work went on", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const known: KnownOfIt = {};
    const kept = keeps(env.DB, known, promise);
    await expect.poll(rows).toHaveLength(1);
    await run("DELETE FROM late_yeses");
    known.isTaken = true;
    resolve(undefined);
    await kept;
    expect(await rows()).toEqual([]);
  });
});

it("is let go of once its call is settled on nobody and Care were told, and not before", async () => {
  const told = NOW.toISOString();
  await run(
    `INSERT INTO calls_to_us (id, provider, provider_call_id, heard_at, settled_at) VALUES ('open', 'bolna', 'a', ?1, NULL),
       ('untold', 'bolna', 'b', ?1, ?1), ('told', 'bolna', 'c', ?1, ?1)`,
    told,
  );
  await run(
    `INSERT INTO late_yeses (call_id, what, starts_at, asked_at) SELECT id, 'demo', ?1, ?2 FROM calls_to_us`,
    ...[FRIDAY_AT, told],
  );
  for (const [id, at] of [
    ["open", told],
    ["untold", null],
    ["told", told],
  ] as const) {
    await run(
      `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at, told_at) VALUES (?1, ?2, 'Call them.', 1, ?3, ?3, ?4)`,
      ...[id, callNotKept(id), told, at],
    );
  }
  await letGoOfCalls(env.DB, at(60));
  const { results } = await env.DB.prepare("SELECT call_id AS id FROM late_yeses ORDER BY call_id").all<{
    id: string;
  }>();
  expect(results.map(({ id }) => id)).toEqual(["open", "untold"]);
});

it("is told of once where nobody's record has its call: settled on nobody, or not settled an hour on", async () => {
  await run(
    `INSERT INTO calls_to_us (id, provider, provider_call_id, heard_at, settled_at, mobile_e164) VALUES
       ('nobodys', 'bolna', 'a', ?1, ?1, NULL), ('unsettled', 'bolna', 'b', ?1, NULL, '+919000000417'),
       ('theirs', 'bolna', 'c', ?1, NULL, ?2)`,
    ...[NOW.toISOString(), MOBILE],
  );
  await run(
    `INSERT INTO late_yeses (call_id, what, starts_at, asked_at) SELECT id, 'demo', ?1, ?2 FROM calls_to_us`,
    ...[FRIDAY_AT, NOW.toISOString()],
  );
  const told: string[] = [];
  const tellAt = async (seconds: number) => {
    told.length = 0;
    const alert = (text: string) => Promise.resolve(told.push(text) > 0);
    const deps = { db: env.DB, alert, now: () => at(seconds), environment: "local", log: createLogger() } as const;
    await tellOfNobodys(env.DB, createAlertOnce(deps), at(seconds));
    const { results } = await env.DB.prepare("SELECT key FROM alerts ORDER BY key").all<{ key: string }>();
    return [told.length, results.map(({ key }) => key)];
  };
  expect(await tellAt(60)).toEqual([1, [callNotKept("nobodys")]]);
  await run("UPDATE alerts SET resolved_at = ?1", at(90).toISOString());
  expect(await tellAt(3599)).toEqual([0, [callNotKept("nobodys")]]);
  expect(await tellAt(3600)).toEqual([1, [callNotKept("nobodys"), callNotKept("unsettled")]]);
  expect(await tellAt(3660)).toEqual([0, [callNotKept("nobodys"), callNotKept("unsettled")]]);
});
