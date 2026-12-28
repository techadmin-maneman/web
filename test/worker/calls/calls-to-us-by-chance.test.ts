// Calls made to us by a seeded chance: found once, twice or late, read by two jobs at once, going on, not to be read, a
// write lost half way, and one of the callers erased meanwhile, or their number changed or taken off; what must be true
// after every step, that each has come to one thing in the end, and that what was asked for on it is on the board
// (docs/decisions/0471-what-a-call-to-us-comes-to.md).

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { recordTouch, NOTHING_CARRIED, resolveCodes, NO_CODES } from "../../../src/domain/attribution/touches.ts";
import { CALLS_NOT_KNOWN } from "../../../src/domain/calls/call-tasks.ts";
import { cameToUsSql } from "../../../src/domain/calls/told-of-calls.ts";
import { nameTyped } from "../../../src/domain/clients/people.ts";
import { contactStatements } from "../../../src/domain/leads/lead-contacts.ts";
import { lostStatements } from "../../../src/domain/leads/lead-stages.ts";
import { removeSecondNumber } from "../../../src/domain/merging/second-number.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import type { CallNow } from "../../../src/providers/calling/index.ts";
import { captureLogs, fakeDependencies, fakeQueue, markDatabase } from "../basics.ts";
import { aVisit } from "../fixtures/index.ts";
import { askToChange, confirmChange } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { askedForPerson, lineToUs, named, over, SILENT } from "./line-to-us.ts";
import { after, MOBILE, PERSON, run } from "./someone-to-call.ts";

const SECOND = "+919810000064";
const CHANGED_TO = "+919810000065";
const THEIRS = [MOBILE, SECOND, CHANGED_TO];
const NEW = ["+919810000073", "+919810000074", "+447700900123"];
const [HUNG_UP, STOP] = ["hung_up", "asked_not_to_be_called"] as const;
const DAY = 24 * 60;

/** What was asked for on a call: a call by Care or a time, and whether they told of a problem. */
interface Asked {
  readonly wish: "care" | "a time" | null;
  readonly problem: boolean;
}

interface Rung {
  readonly id: string;
  /** The number it came from, or the one said on it where that was hidden. */
  readonly from: string | null;
  readonly spoke: boolean;
  readonly asked: Asked;
  readonly end: CallNow;
  /** Whether the number was the known caller's as it rang. */
  readonly isTheirs: boolean;
  /** Rung before its caller was erased. */
  isErased: boolean;
}

const all = async <Row>(sql: string) => (await env.DB.prepare(sql).all<Row>()).results;
const callsNow = () =>
  all<{ id: string; person: string; result: string; erased: number; stopped: number }>(
    `SELECT c.provider_call_id AS id, c.person_id AS person, c.result, p.erased_at IS NOT NULL AS erased,
       EXISTS (SELECT 1 FROM call_stops s WHERE s.person_id = p.id AND s.at >= c.ended_at) AS stopped
     FROM calls c JOIN people p ON p.id = c.person_id`,
  );
/** The provider's ID of each call left to Care as one nobody can say whose it was, which their task says nothing else of. */
async function leftToCare(): Promise<string[]> {
  const tasks = await all<{ id: string; person_id: string | null; facts: string }>(
    `SELECT * FROM (${CALLS_NOT_KNOWN}) WHERE person_id IS NULL`,
  );
  expect(tasks.map(({ facts }) => facts).filter((facts) => facts !== '{"to_us":true}')).toEqual([]);
  const rows = await all<{ id: string; theirs: string }>("SELECT id, provider_call_id AS theirs FROM calls_to_us");
  return tasks.map(({ id }) => rows.find((row) => row.id === id)?.theirs ?? id);
}

async function erase(personId: string, at: number): Promise<void> {
  const { payments, alertOnce } = fakeDependencies();
  const audit = {
    surface: "ops",
    actor: { kind: "system", id: "test" },
    action: "person.erase",
    subject: { kind: "person", id: personId },
    requestId: null,
  } as const;
  const options = { audit, payments, alertOnce, calling: null, requestId: "r", now: after(at), log: createLogger() };
  expect(await eraseAndQueue({ ...env, CRM_QUEUE: fakeQueue() }, personId, options)).not.toBeNull();
}

const ASKED = ["asked_for_person", "told_problem", "lead_follow_up"];
/** What each person's calls left to do, as staff see it once the time asked for has come, against what was asked for. */
async function isOnTheBoard(rung: readonly Rung[], follows: (person: string) => boolean): Promise<void> {
  const { tasks } = await outstandingTasks(env.DB, new Date("2026-10-09T12:00:00.000Z"), TASK_SLA_HOURS);
  const found = tasks.flatMap(({ group, person }) => (ASKED.includes(group) ? [`${person?.id ?? ""} ${group}`] : []));
  const expected = (await callsNow()).flatMap(({ id, person, stopped }) => {
    const { wish, problem } = rung.find((call) => call.id === id)?.asked ?? { wish: null, problem: false };
    if (stopped === 1) return [];
    const group = wish === "a time" && follows(person) ? "lead_follow_up" : "asked_for_person";
    return [...(wish === null ? [] : [`${person} ${group}`]), ...(problem ? [`${person} told_problem`] : [])];
  });
  expect(found.sort()).toEqual([...new Set(expected)].sort());
}

/** What holds whatever has happened so far. */
async function holds(what: string): Promise<void> {
  const kept = await callsNow();
  expect(new Set(kept.map(({ id }) => id)).size, `${what}: one call is kept twice`).toBe(kept.length);
  expect(
    kept.filter(({ erased }) => erased === 1),
    `${what}: a call of somebody erased`,
  ).toEqual([]);
  const people = await all("SELECT mobile_e164 FROM people WHERE erased_at IS NULL GROUP BY 1 HAVING COUNT(*) > 1");
  expect(people, `${what}: two people with one number`).toEqual([]);
  const leads = await all("SELECT person_id FROM leads GROUP BY 1 HAVING COUNT(*) > 1");
  expect(leads, `${what}: two leads of one person`).toEqual([]);
  const back = await all(`SELECT l.id FROM leads l JOIN calls c ON c.id = l.id
    WHERE EXISTS (SELECT 1 FROM people gone WHERE gone.erased_at > c.placed_at AND gone.id = l.person_id)`);
  expect(back, `${what}: a lead of somebody erased`).toEqual([]);
  const orphans = await all(`SELECT l.id FROM leads l JOIN people p ON p.id = l.person_id
    WHERE p.erased_at IS NULL AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = l.id)`);
  expect(orphans, `${what}: a lead whose call is not kept`).toEqual([]);
  const numbers = await all("SELECT id FROM calls_to_us WHERE settled_at IS NOT NULL AND mobile_e164 IS NOT NULL");
  expect(numbers, `${what}: a number held after its call is settled`).toEqual([]);
  const stopped = (await all<{ person_id: string }>("SELECT DISTINCT person_id FROM call_stops")).map(
    (stop) => stop.person_id,
  );
  const asked = await all<{ person_id: string }>(`SELECT DISTINCT person_id FROM calls WHERE result = '${STOP}'`);
  expect(stopped.sort(), `${what}: a stop nobody asked for, or one lost`).toEqual(
    asked.map((call) => call.person_id).sort(),
  );
}

it.each(Array.from({ length: 12 }, (_, seed) => seed + 1))(
  "each comes to one thing, once, by chance %i",
  async (seed) => {
    const chance = chanceOf(seed);
    const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
    const logs = captureLogs();
    await markDatabase();
    await insertPerson(PERSON, MOBILE, "Karan Bhatia");
    await run(
      "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, '2026-10-01')",
      ...[SECOND, PERSON],
    );
    await run(
      "INSERT OR IGNORE INTO call_agents (kind_id, provider, agent_id) VALUES ('calls_to_us', 'bolna', 'agent-1')",
    );
    const visit = pick([null, "scheduled", "completed"] as const);
    if (visit !== null)
      await aVisit({
        ...{ person_id: PERSON, status: visit, type: visit === "completed" ? "first_fit" : "consultation" },
        window_start: visit === "completed" ? "2026-09-22T05:00:00.000Z" : "2026-10-22T05:00:00.000Z",
      });
    const line = lineToUs();
    const rung: Rung[] = [];
    /** The numbers that are the known caller's now. */
    const owned = new Set([MOBILE, SECOND]);
    let at = 0;
    /** When somebody was erased, and the call they had just spoken on, if they did, whose number nobody had read. */
    const gone: { at: number | null; unread: string | null; isLetGo: boolean } = {
      at: null,
      unread: null,
      isLetGo: false,
    };

    const toldBy = (from: string | null) => pick([[from], [null], [from, null], []]);
    const saidOn = () => {
      const result = pick(["done", "done", "asked_for_person", "call_later", "call_later", STOP] as const);
      const passed = pick([null, null, "taken", "missed"] as const);
      const problem = chance() < 0.2;
      const told = { problem, ...pick([{}, { day: "2026-10-09", time: "16:30" }]) };
      const isPerson = passed === "missed" || result === "asked_for_person";
      const wish: Asked["wish"] =
        isPerson || (result === "call_later" && !("day" in told)) ? "care" : "day" in told ? "a time" : null;
      if (result === STOP) return { said: { result, passed, told }, asked: { wish: null, problem: false } };
      return { said: { result, passed, told }, asked: { wish: passed === "taken" ? null : wish, problem } };
    };
    const ring = async (from = pick([...THEIRS, ...NEW, ...NEW, null]), told = toldBy(from)) => {
      const number = from === null && chance() < 0.6 ? pick([...THEIRS, ...NEW]) : null;
      const spoke = number !== null || chance() < 0.75;
      const id = `call-${String(rung.length + 1)}`;
      // Its provider always says when one began that we may hear of only once it is over.
      const began = told.length > 0 ? pick([null, after(at)]) : after(at);
      const { said, asked } =
        number === null
          ? saidOn()
          : {
              said: { result: "asked_for_person", told: { number } } as const,
              asked: { wish: "care", problem: false } as const,
            };
      const end = spoke
        ? over({ from, at: began, ...said })
        : over({ from, at: began, transcript: SILENT, seconds: 3, result: "failed" });
      const whose = from ?? number;
      const isTheirs = whose !== null && owned.has(whose);
      rung.push({
        id,
        from: whose,
        spoke,
        asked: spoke ? asked : { wish: null, problem: false },
        end,
        isTheirs,
        isErased: false,
      });
      line.calls.set(id, pick([end, { state: "under_way" } as const, { state: "unread" } as const]));
      line.listed = [...line.listed, { id, mobileE164: from, at: after(at) }];
      // Found with its number or with none, twice at once, or not yet.
      await Promise.all(told.map((number) => line.rings(id, number, at)));
    };
    const lost = async () => {
      await run(
        "CREATE TRIGGER fails BEFORE UPDATE OF settled_at ON calls_to_us BEGIN SELECT RAISE(ABORT, 'lost'); END",
      );
      await line.settles(at);
      await run("DROP TRIGGER fails");
    };
    const steps = {
      ring: () => ring(),
      lost,
      again: async () => {
        const call = rung.length === 0 ? null : pick(rung);
        if (call !== null) await line.rings(call.id, null, at);
      },
      over: () => {
        for (const { id, end } of rung) if (chance() < 0.5) line.calls.set(id, end);
        return Promise.resolve();
      },
      read: () => line.settles(at),
      readTwice: () => Promise.all([line.settles(at), line.settles(at)]),
      list: () => {
        line.isListDown = chance() < 0.3;
        return line.looks(at);
      },
      erase: async () => {
        if (gone.at !== null || at < 20) return;
        gone.at = at;
        await ring(pick([...owned]), pick([[null], []]));
        const last = rung.at(-1);
        if (last?.spoke === true) gone.unread = last.id;
        await erase(PERSON, at);
        for (const call of rung) if (call.isTheirs) call.isErased = true;
        owned.clear();
      },
      takeOff: async () => {
        if (!owned.has(SECOND)) return;
        await ring(SECOND);
        owned.delete(SECOND);
        gone.isLetGo = true;
        const audit = { actor: { kind: "staff", id: "neha@example.com" }, requestId: "r" } as const;
        expect(
          await removeSecondNumber(env.DB, { ...audit, personId: PERSON, mobileE164: SECOND, now: after(at) }),
        ).not.toContain(SECOND);
      },
      change: async () => {
        // Not to a number somebody has rung from as nobody we know.
        if (!owned.has(MOBILE) || rung.some(({ from }) => from === CHANGED_TO)) return;
        await ring(MOBILE);
        gone.isLetGo = true;
        await askToChange("n-1", PERSON, CHANGED_TO, after(at));
        expect(await confirmChange("n-1", after(at))).toMatchObject({ personId: PERSON });
        owned.delete(MOBILE);
        owned.add(CHANGED_TO);
      },
    };
    /** A number given up while the provider is answering of a call from it. */
    const whileRead = async () => {
      const [from, gives] = pick([
        [SECOND, "takeOff"],
        [MOBILE, "change"],
      ] as const);
      await ring(from, [from]);
      const last = rung.at(-1);
      if (last !== undefined) line.calls.set(last.id, last.end);
      line.asRead = async () => {
        line.asRead = () => Promise.resolve();
        await steps[gives]();
      };
      await line.settles(at);
      line.asRead = () => Promise.resolve();
    };
    const order = [
      "whileRead",
      "whileRead",
      "ring",
      "ring",
      "ring",
      "again",
      "over",
      "read",
      "read",
      "readTwice",
      "list",
      "lost",
      "erase",
      "takeOff",
      "change",
    ] as const;
    for (let step = 1; step <= 24; step += 1) {
      at += pick([1, 2, 5, 20]);
      const what = pick(order);
      await (what === "whileRead" ? whileRead() : steps[what]());
      await holds(`step ${String(step)}, ${what}`);
    }

    // In the end the list is read, every call is over, and each is read back.
    line.isListDown = false;
    for (const { id, end } of rung) line.calls.set(id, end);
    await line.looks(at + 16);
    for (let hour = 1; hour <= 6; hour += 1) await line.settles(at + 20 + hour * 61);
    await holds("in the end");
    expect(await all("SELECT id FROM calls_to_us WHERE settled_at IS NULL")).toEqual([]);
    const kept = await callsNow();
    const left = await leftToCare();
    expect(new Set(left).size).toBe(left.length);
    for (const { id, from, spoke, isErased, isTheirs } of rung) {
      const here = kept.filter((call) => call.id === id);
      const isLeft = left.includes(id);
      const name = `${id} from ${String(from)}`;
      if (from === null) expect([here, isLeft], name).toEqual([[], false]);
      // What was said before its caller was erased is on no record, one made since of their number included.
      else if (isErased) expect(here, name).toEqual([]);
      // One nobody had the number of as somebody was erased may have been theirs, and is Care's, or it is kept: never lost.
      else if (spoke) expect(here.length + (isLeft ? 1 : 0), name).toBe(1);
      // One who hung up is kept only where they were known by then.
      else
        expect(
          here.map(({ result }) => result).filter((result) => result !== HUNG_UP),
          name,
        ).toEqual([]);
      // A number they gave up since was theirs as they rang, and one they had given up was somebody else's.
      for (const { person } of here) expect(person === PERSON, name).toBe(isTheirs);
    }
    await isOnTheBoard(rung, (person) => person !== PERSON || visit === null);
    if (gone.at === null && !gone.isLetGo) expect(left).toEqual([]);
    if (gone.unread !== null) expect(left).toContain(gone.unread);
    expect(at).toBeLessThan(DAY);
    expect(JSON.stringify(logs.lines())).not.toMatch(/98100000|7700900/);
  },
);

/** What staff do about a lead they know, and how somebody new comes to be on record by themselves. */
const STAFF = { kind: "staff", id: "neha@example.com" } as const;
const BY_STAFF = {
  followUp: (personId: string, now: Date) =>
    contactStatements(env.DB, {
      ...{ personId, way: "call", outcome: "no_answer", note: null, actor: STAFF, requestId: "r", now },
      followUpAt: new Date(now.getTime() + 5 * DAY * 60_000),
    }),
  spoke: (personId: string, now: Date) =>
    contactStatements(env.DB, {
      ...{ personId, way: "call", outcome: "spoke", note: null, actor: STAFF, requestId: "r", now, followUpAt: null },
    }),
  lost: (personId: string, now: Date) =>
    lostStatements(env.DB, {
      ...{ personId, actor: STAFF, requestId: "r", now },
      lost: { reason: "price", objection: null, tryOn: null, noContact: false },
    }),
};

async function leavesTheirDetails(mobile: string, now: Date): Promise<void> {
  const known = await env.DB.prepare("SELECT id FROM people WHERE mobile_e164 = ?1").bind(mobile).first<string>("id");
  const personId = known ?? crypto.randomUUID();
  if (known === null) {
    await insertPerson(personId, mobile, "Rohit Sethi");
    await run("UPDATE people SET created_at = ?2 WHERE id = ?1", ...[personId, now.toISOString()]);
  }
  // By a form that proves the number, whose name stands over one only heard.
  await nameTyped(env.DB, { mobile, name: "Rohit Sethi", proved: true }).run();
  await run(
    "INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES (?1, ?2, ?3, 'form', 'r')",
    ...[crypto.randomUUID(), personId, now.toISOString()],
  );
  await recordTouch(env.DB, {
    ...{ at: now, via: "site", visitorId: null, personId, mobileE164: null, declared: null, adConsent: null },
    carried: { ...NOTHING_CARRIED, utm_source: "google", utm_medium: "cpc", gclid: "made-up" },
    ...{ resolved: await resolveCodes(env.DB, NO_CODES), userAgent: null, clientIp: null },
  });
}

/** All that stands of whoever has the number now, with no ID in it. */
async function standsOf(mobile: string) {
  const of = async (sql: string) => (await env.DB.prepare(sql).bind(mobile).all()).results;
  const who = "(SELECT id FROM people WHERE mobile_e164 = ?1)";
  const id = await env.DB.prepare(`SELECT ${who} AS id`).bind(mobile).first<string>("id");
  return {
    person: await of("SELECT name, contactable, created_at FROM people WHERE mobile_e164 = ?1"),
    followUp: await of(`SELECT at, set_by, set_at FROM lead_follow_ups WHERE person_id = ${who}`),
    stops: await of(`SELECT at FROM call_stops WHERE person_id = ${who} ORDER BY at`),
    lead: await of(`SELECT source, created_at FROM leads WHERE person_id = ${who} ORDER BY created_at, source`),
    came: await of(`SELECT a.calls_stopped_at, a.lost_reason, a.lost_at, a.attributed_channel, t.at, t.channel
      FROM person_attribution a LEFT JOIN touches t ON t.id = a.first_touch_id WHERE a.person_id = ${who}`),
    calls: await of(`SELECT c.ended_at, c.result, c.call_back_at, ${cameToUsSql("c")} FROM calls c
      WHERE c.person_id = ${who} ORDER BY c.ended_at, c.id`),
    tasks: (await askedForPerson()).flatMap(({ person_id, due_by, since }) =>
      person_id === id ? [{ due_by, since }] : [],
    ),
    consents: await of(`SELECT DISTINCT purpose, (SELECT l.granted FROM consents l WHERE l.person_id = c.person_id
      AND l.purpose = c.purpose ORDER BY l.created_at DESC, l.rowid DESC LIMIT 1) AS granted
      FROM consents c WHERE c.person_id = ${who} ORDER BY purpose`),
  };
}

const TOLD = [{}, {}, { day: "2026-10-09", time: "16:30" }, { day: "2026-10-12" }, { day: "2026-10-01" }];
const NAMES = [null, "Rohit", "Rahul"];

it.each(Array.from({ length: 24 }, (_, seed) => seed + 1))(
  "come to the same read late and in any order as each read at its end, by chance %i",
  async (seed) => {
    const chance = chanceOf(seed + 100);
    const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
    captureLogs();
    await markDatabase();
    const isKnown = seed % 2 === 0;
    const [atOnce, late] = ["+919810000081", "+919810000082"] as const;
    for (const [id, mobile] of [
      ["66666666-6666-4666-8666-6666666666a1", atOnce],
      ["66666666-6666-4666-8666-6666666666a2", late],
    ] as const)
      if (isKnown) await insertPerson(id, mobile, "");
    // Two of them may end together, from two numbers of theirs.
    const rung = pick([
      [0, 10, 20, 30],
      [0, 0, 20, 30],
      [0, 10, 10, 30],
      [0, 10, 20, 20],
    ]).map((at, place) => {
      const name = pick(NAMES);
      const result = pick(["done", "asked_for_person", "call_later", "call_later", STOP] as const);
      const passed = pick([null, null, "taken", "missed"] as const);
      const said = {
        result,
        passed,
        told: pick(TOLD),
        ...(name === null ? {} : { transcript: named(name), saidName: name }),
      };
      return { at, place, said };
    });
    // Between the calls: staff's own word about somebody known, or details somebody new leaves with us.
    const between = [5, 15, 25].map((at) => ({ at, what: pick(["followUp", "spoke", "lost", null, null] as const) }));
    const details = isKnown ? null : pick([5, 15, 25, null]);
    // Whoever is on record by then may be erased, and call again.
    const erasedAt = isKnown ? pick([5, 15, 25, null]) : details === 5 ? pick([15, 25, null]) : null;

    const line = lineToUs();
    const does = async (mobile: string, at: number) => {
      const what = between.find((each) => each.at === at)?.what ?? null;
      const id = await env.DB.prepare("SELECT id FROM people WHERE mobile_e164 = ?1").bind(mobile).first<string>("id");
      // Nobody is there for staff to act on between an erasure and the next call that is read.
      const isThere = isKnown && (erasedAt === null || at <= erasedAt);
      if (isThere && what !== null && id !== null) await env.DB.batch(BY_STAFF[what](id, after(at)));
      if (details === at) await leavesTheirDetails(mobile, after(at));
      if (erasedAt === at && id !== null) await erase(id, at);
    };
    const rings = async (mobile: string, call: (typeof rung)[number]) => {
      const id = `${String(call.place)}-${mobile}`;
      line.calls.set(id, over({ from: mobile, ...call.said }));
      await line.rings(id, pick([mobile, null]), call.at);
      // Calls that end together go by their ID, so both have theirs in the same order.
      await run("UPDATE calls_to_us SET id = provider_call_id WHERE provider_call_id = ?1", id);
    };
    for (const at of [0, 10, 20, 30]) {
      for (const call of rung.filter((each) => each.at === at)) {
        await rings(atOnce, call);
        await line.settles(at + 1);
      }
      await does(atOnce, at + 5);
    }
    for (const { at } of between) await does(late, at);
    const order = rung.map((call) => ({ call, by: chance() })).sort((a, b) => a.by - b.by);
    let now = 40;
    // One a minute, or all in the same one: whichever loses to another is read again.
    const isTogether = chance() < 0.4;
    for (const { call } of order) {
      await rings(late, call);
      if (!isTogether) await line.settles((now += 1));
    }
    for (let again = 1; again <= 6; again += 1) await line.settles((now += 3));
    const what = JSON.stringify({
      rung,
      between: isKnown ? between : details,
      erasedAt,
      order: order.map(({ call }) => call.place),
    });
    const [inTime, afterwards] = [await standsOf(atOnce), await standsOf(late)];
    // A time they asked for, where staff marked them lost or set a follow-up meanwhile, is Care's once it is read late.
    const isSettled = between.some(({ what }) => what === "lost" || what === "followUp");
    const isCares = (place: number) =>
      isKnown &&
      isSettled &&
      inTime.calls[place]?.call_back_at === null &&
      afterwards.calls[place]?.call_back_at !== null;
    const but = {
      calls: inTime.calls.map((call, place) => (isCares(place) ? afterwards.calls[place] : call)),
      ...(inTime.calls.some((_, place) => isCares(place)) ? { tasks: afterwards.tasks } : {}),
    };
    expect(afterwards, what).toEqual({ ...inTime, ...but });
  },
);
