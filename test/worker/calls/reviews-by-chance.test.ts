// A call reviewed over and over by a seeded chance, by two people on what each last read, and what must be true after
// every step; then what becomes of its reviews and its week as its kind, its person or the day changes
// (docs/decisions/0465-calls-reviewed.md). Everyone and everything in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callWeek } from "../../../src/domain/calls/call-weeks.ts";
import { newsOfCall } from "../../../src/domain/calls/calls.ts";
import type { TeamSeen } from "../../../src/domain/calls/calls-counted.ts";
import {
  callsToReview,
  callToReview,
  noteOnCall,
  reviewCall,
  type Verdict,
} from "../../../src/domain/calls/reviewing-calls.ts";
import { mergeStatements } from "../../../src/domain/merging/merge-records.ts";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { changesNothing, Judged, scoreOfJudged } from "../../../src/policy/call-reviews.ts";
import { LINE_ANSWERS } from "../../../src/policy/call-scores.ts";
import type { EndedCall } from "../../../src/providers/calling/index.ts";
import { fakeDependencies, fakeQueue } from "../basics.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { aCallOfAKind, KIND, type Ringing } from "./a-kind-to-call-by.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { after, PERSON, run } from "./someone-to-call.ts";

const CARE: readonly TeamSeen[] = [{ team: "care", cities: null }];
const KEYS = ["facts", "asked", "natural"] as const;
const SHAPE = {
  scorecard: KEYS.map((key) => ({ key, question: `Did it do ${key}?`, yes_when: "It did" })),
  never: ["Said a price", "Claimed a cure"],
  low_below: 70,
};
const SCORED = { lines: { facts: "yes", asked: "partly", natural: "no" }, broken: [] } as const;
const by = (id: string, at: number) => ({
  actor: { kind: "staff", id: `${id}@team.test` } as const,
  requestId: "r",
  now: after(at),
});

let ringing: Ringing;
const ended = async (changes: Partial<EndedCall> = {}): Promise<string> => {
  await ringing.minute(1);
  ringing.ends({ scored: SCORED, costCents: 3, ...changes });
  await ringing.minute(10);
  return (await env.DB.prepare("SELECT id FROM calls").first<string>("id")) ?? "";
};
/** The week of the call, read once it is over. */
const theWeek = async (week = "2026-10-05") =>
  (await callWeek(env.DB, CARE, { week, now: new Date("2026-11-01T06:00:00Z") })).kinds;
const count = (sql: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<number>("n");

beforeEach(async () => {
  ringing = await aCallOfAKind(SHAPE);
});

describe("a call reviewed over and over", () => {
  /** Made up by chance: one that fits its version, or now and then one that does not. */
  function verdictBy(chance: () => number): Verdict {
    const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
    const what = pick(["agreed", "line", "line", "rules"] as const);
    if (what === "agreed") return { what };
    if (what === "rules") return { what, broken: pick([[], [0], [1], [1, 0], [2]]) };
    const said = pick([undefined, "It did, late."]);
    return { what, line: pick([...KEYS, ...KEYS, "gone"]), answer: pick(LINE_ANSWERS), said };
  }

  it.each([1, 2, 3, 4, 5, 6])("keeps its first score and counts each review once, by chance %i", async (seed) => {
    const chance = chanceOf(seed);
    const id = await ended(seed % 3 === 0 ? { scored: { lines: {}, broken: [] } } : {});
    const firstOf = () => env.DB.prepare("SELECT scored, score FROM calls").first();
    const first = await firstOf();
    const read = { neha: 0, arjun: 0 };
    /** Who changed each line last, and why. */
    const reasons = new Map<string, { readonly who: string; readonly said: string | undefined }>();
    let made = 0;
    /** The rules it broke after each review, the first score's first, and which review last changed each line. */
    const ruled: (readonly number[])[] = [[]];
    const lined = new Map<string, number>();
    let stood: Judged = JSON.parse(
      (await env.DB.prepare("SELECT judged FROM calls").first<string>("judged")) ?? '{"lines":{},"broken":[]}',
    ) as Judged;
    for (let step = 1; step <= 14; step += 1) {
      const who = chance() < 0.5 ? "neha" : "arjun";
      // Half the time they act on what they read before, as somebody with the page left open does.
      if (chance() < 0.5) read[who] = made;
      const verdict = verdictBy(chance);
      const isKnown =
        !(verdict.what === "line" && verdict.line === "gone") &&
        !(verdict.what === "rules" && verdict.broken.includes(2));
      const isTwice = chance() < 0.3;
      const send = () => reviewCall(env.DB, CARE, { id, over: read[who], verdict }, by(who, 30 + step));
      const answers = await Promise.all(isTwice ? [send(), send()] : [send()]);
      const last = verdict.what === "line" ? reasons.get(verdict.line) : undefined;
      const isNewReason =
        verdict.what === "line" && verdict.said !== undefined && last?.who === who && last.said !== verdict.said;
      const isAsItWas = isKnown && verdict.what !== "agreed" && changesNothing(stood, verdict) && !isNewReason;
      if (!isKnown || (isAsItWas && read[who] === made)) expect(new Set(answers)).toEqual(new Set(["unknown"]));
      else if (read[who] === made) {
        expect(new Set(answers)).toEqual(new Set(["done"]));
        made += 1;
        ruled.push(verdict.what === "rules" ? verdict.broken : (ruled.at(-1) ?? []));
        if (verdict.what === "line") {
          lined.set(verdict.line, made);
          reasons.set(verdict.line, { who, said: verdict.said });
        }
      }
      if (chance() < 0.2) await noteOnCall(env.DB, CARE, { id, note: `Note ${String(step)}` }, by(who, 30 + step));

      expect(await firstOf()).toEqual(first);
      const row = await env.DB.prepare("SELECT judged, score_now, broken_now, reviews, reviewed_by FROM calls").first<{
        judged: string | null;
        score_now: number | null;
        broken_now: number;
        reviews: number;
        reviewed_by: string | null;
      }>();
      const stands = typeof row?.judged !== "string" ? { lines: {}, broken: [] } : Judged.parse(JSON.parse(row.judged));
      stood = stands;
      const { results } = await env.DB.prepare(
        "SELECT nth, score, by FROM call_reviews WHERE nth IS NOT NULL ORDER BY nth",
      ).all<{ nth: number; score: number | null; by: string }>();
      expect(results.map(({ nth }) => nth)).toEqual(Array.from({ length: made }, (_, at) => at + 1));
      expect(row).toMatchObject({
        reviews: made,
        score_now: scoreOfJudged(SHAPE, stands),
        broken_now: stands.broken.length,
        reviewed_by: results.at(-1)?.by ?? null,
      });
      if (made > 0) expect(results.at(-1)?.score).toBe(row?.score_now);
      const call = await callToReview(env.DB, CARE, id);
      for (const [rule, { change }] of (call?.never ?? []).entries()) {
        const at = ruled.findLastIndex((now, nth) => nth > 0 && now.includes(rule) !== ruled[nth - 1]?.includes(rule));
        expect(change?.nth ?? -1).toBe(at);
        expect(change?.by).toBe(results[at - 1]?.by);
      }
      expect(new Map(call?.lines.flatMap(({ key, change }) => (change === null ? [] : [[key, change.nth]])))).toEqual(
        lined,
      );
      expect((await callsToReview(env.DB, CARE, "waiting")).waiting).toBe(made === 0 ? 1 : 0);
      expect(await theWeek()).toMatchObject([{ placed: 1, answered: 1, score: row?.score_now ?? null }]);
    }
  });
});

describe("a week", () => {
  it.each([
    ["2026-10-11T18:29:59.000Z", "2026-10-05"],
    ["2026-10-11T18:30:00.000Z", "2026-10-12"],
  ])("has a call of %s in that of %s, by India's midnight", async (at, week) => {
    await ended();
    await run("UPDATE calls SET first_placed_at = ?1", at);
    const [one, other] = [await theWeek("2026-10-05"), await theWeek("2026-10-12")];
    expect([one.length, other.length]).toEqual(week === "2026-10-05" ? [1, 0] : [0, 1]);
  });

  it("goes by a kind's name now, and keeps one retired since", async () => {
    const id = await ended();
    await run(
      "UPDATE call_kinds SET name = 'Time for a service', retired_by = 'neha', retired_at = ?1 WHERE id = ?2",
      after(20).toISOString(),
      KIND,
    );
    expect(await theWeek()).toMatchObject([{ id: KIND, name: "Time for a service", placed: 1 }]);
    expect(await callToReview(env.DB, CARE, id)).toMatchObject({ kind: "Time for a service", score: 50 });
  });

  /** Sunday 11 October at 5:30 pm in India, too late for another try that day, and the Monday at 11:30 am. */
  const [SUNDAY, MONDAY] = [(6 * 24 + 6) * 60, 7 * 24 * 60];
  it.each([
    ["placed", false],
    ["whose placing was never answered, found by its news", true],
  ])("counts one %s on a Sunday and again on the Monday in the Sunday's, at what both cost", async (_how, isLost) => {
    if (isLost) ringing.meanwhile = () => Promise.reject(new TypeError("offline"));
    await ringing.minute(SUNDAY);
    ringing.ends({ result: "no_answer", seconds: 0, transcript: [], costCents: 1.5 });
    if (isLost) {
      expect(await count("calls WHERE state = 'placing'")).toBe(1);
      const reference = ringing.asked[0]?.reference ?? "";
      const news = { id: `sparrow/${reference}`, reference };
      expect(await newsOfCall(env.DB, "sparrow", news, after(SUNDAY + 5))).toBe(true);
      ringing.meanwhile = () => Promise.resolve();
    }
    await ringing.minute(SUNDAY + 10);
    expect(await count("calls WHERE state = 'due'")).toBe(1);
    await ringing.minute(MONDAY);
    ringing.ends({ scored: SCORED, costCents: 3 });
    await ringing.minute(MONDAY + 10);
    expect(ringing.asked).toHaveLength(2);
    expect(await theWeek("2026-10-05")).toMatchObject([{ placed: 1, answered: 1, cost_cents: 4.5 }]);
    expect(await theWeek("2026-10-12")).toEqual([]);
  });

  it("counts one its provider refused on a Sunday and rang on the Monday in the Monday's, and one never taken in none", async () => {
    ringing.isRefused = true;
    await ringing.minute(SUNDAY);
    expect(await count("calls WHERE state = 'due' AND result = 'failed'")).toBe(1);
    expect(await theWeek("2026-10-05")).toEqual([]);
    ringing.isRefused = false;
    await ringing.minute(MONDAY);
    ringing.ends({ scored: SCORED, costCents: 3 });
    await ringing.minute(MONDAY + 10);
    expect(ringing.asked).toHaveLength(2);
    expect(await theWeek("2026-10-05")).toEqual([]);
    expect(await theWeek("2026-10-12")).toMatchObject([{ placed: 1, answered: 1, is_first: true }]);
  });

  it("counts none low that waits with no score", async () => {
    await ended({ scored: { lines: {}, broken: [] } });
    expect(await theWeek()).toMatchObject([{ answered: 1, scored: 0, score: null, low_waiting: 0 }]);
  });

  it("counts one placed by a release that did not keep its first try by its last", async () => {
    await ended();
    await run("UPDATE calls SET first_placed_at = NULL");
    expect(await theWeek()).toMatchObject([{ placed: 1 }]);
  });
});

describe("the person of a reviewed call", () => {
  const change = { what: "line", line: "asked", answer: "yes", said: "They said Sunday." } as const;

  it("erased, takes the call and all said of it, and leaves the week as it was", async () => {
    const id = await ended();
    await reviewCall(env.DB, CARE, { id, over: 0, verdict: change }, by("neha", 30));
    const week = await theWeek();
    const { payments, alertOnce } = fakeDependencies();
    const audit = {
      surface: "ops",
      actor: { kind: "system", id: "test" },
      action: "person.erase",
      subject: { kind: "person", id: PERSON },
      requestId: null,
    } as const;
    const options = { audit, payments, alertOnce, calling: null, requestId: "r", now: after(60), log: createLogger() };
    expect(await eraseAndQueue({ ...env, CRM_QUEUE: fakeQueue() }, PERSON, options)).not.toBeNull();
    expect([await count("calls"), await count("call_reviews")]).toEqual([0, 0]);
    expect(await theWeek()).toEqual(week);
    expect(JSON.stringify(await env.DB.prepare("SELECT * FROM call_tallies").all())).not.toMatch(/Sunday|neha/);
  });

  it("erased or merged by a release that knows of no reviews, has them go with the call", async () => {
    const id = await ended();
    await noteOnCall(env.DB, CARE, { id, note: "They said Sunday." }, by("neha", 30));
    const kept = "55555555-5555-4555-8555-5555555555c8";
    await insertPerson(kept, "+919810000078", "Nikhil Suri");
    await run("UPDATE calls SET person_id = ?1", kept);
    expect(await count(`call_reviews WHERE person_id = '${kept}'`)).toBe(1);
    await run("DELETE FROM calls");
    expect(await count("call_reviews")).toBe(0);
  });

  it("merged into another record, takes the call and its reviews there", async () => {
    const id = await ended();
    await reviewCall(env.DB, CARE, { id, over: 0, verdict: change }, by("neha", 30));
    const kept = "55555555-5555-4555-8555-5555555555c8";
    await insertPerson(kept, "+919810000078", "Nikhil Suri");
    await env.DB.batch(mergeStatements(env.DB, { kept, merged: PERSON }, after(60)));
    expect(await callToReview(env.DB, CARE, id)).toMatchObject({ person: "Nikhil Suri", score: 67 });
    expect(await count(`call_reviews WHERE person_id = '${kept}'`)).toBe(1);
  });
});
