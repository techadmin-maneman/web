// Many calls of a kind, put there by a seeded chance: the order they are reviewed in, and each figure of three weeks held
// against the calls behind it, counted here in a way of its own (docs/decisions/0465-calls-reviewed.md). Everyone and
// everything in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callWeek, kindWeeks } from "../../../src/domain/calls/call-weeks.ts";
import { tallyCalls, type TeamSeen } from "../../../src/domain/calls/calls-counted.ts";
import { callsToReview } from "../../../src/domain/calls/reviewing-calls.ts";
import { firstScored, judgedAtFirst } from "../../../src/policy/call-reviews.ts";
import { LINE_ANSWERS, type LineAnswer } from "../../../src/policy/call-scores.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { KIND, kindSays } from "./a-kind-to-call-by.ts";
import { PERSON, someoneToCall } from "./someone-to-call.ts";

const CARE: readonly TeamSeen[] = [{ team: "care", cities: null }];
const KEYS = ["facts", "asked", "natural"] as const;
const yesNo = (key: string, name: string) => ({ key, name, type: "yes_no" as const });
const WANTS = yesNo("wants_service", "Wants a service");
const HAPPY = yesNo("is_happy", "Is happy");
const SHAPE = {
  finds: [WANTS, HAPPY],
  scorecard: KEYS.map((key) => ({ key, question: `Did it do ${key}?`, yes_when: "It did" })),
  never: ["Said a price", "Claimed a cure"],
  low_below: 70,
  worked: null,
};
const WANTS_IT = { key: WANTS.key, is: "true" };

/** The version calls go by now. */
const version = async () =>
  (await env.DB.prepare("SELECT kind_version FROM call_agents WHERE kind_id = ?1")
    .bind(KIND)
    .first<number>("kind_version")) ?? 0;

interface Made {
  readonly id: string;
  readonly at: string;
  readonly version: number;
  readonly answered: boolean;
  readonly lines: Readonly<Record<string, LineAnswer>>;
  readonly broken: readonly number[];
  readonly answers: Readonly<Record<string, boolean>>;
  readonly cents: number | null;
}
const scoreOf = ({ answered, lines, broken }: Made) => (answered ? firstScored(SHAPE, { lines, broken }) : null);

/** Puts the calls there as they stand once each was read back. */
async function putThere(calls: readonly Made[]): Promise<void> {
  const put = calls.map((call) => {
    const scored = scoreOf(call);
    return env.DB.prepare(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, created_at,
         first_placed_at, placed_at, ended_at, kind_id, kind_version, result, seconds, answers, cost_cents,
         scored, judged, score, score_now, broken_now)
       VALUES (?1, ?2, 'credits', ?1, 1, 'ended', 1, 1, ?3, ?3, ?3, ?3, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)`,
    ).bind(
      ...[call.id, PERSON, call.at, KIND, call.version, call.answered ? "done" : "no_answer", call.answered ? 60 : 0],
      ...[call.answered ? JSON.stringify(call.answers) : null, call.cents],
      ...(scored === null
        ? [null, null, null]
        : [JSON.stringify(scored.kept), JSON.stringify(judgedAtFirst(scored.kept)), scored.score]),
      scored?.kept.broken.length ?? 0,
    );
  });
  await env.DB.batch(put);
}

/** So many calls by chance, on the days from 5 October on, each of one of the versions. */
function byChance(seed: number, { many, days, versions }: { many: number; days: number; versions: readonly number[] }) {
  const chance = chanceOf(seed);
  const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
  const start = Date.parse("2026-10-04T18:30:00.000Z");
  return Array.from({ length: many }, (_, nth): Made => {
    const isScored = chance() < 0.85;
    return {
      id: `call-${String(nth).padStart(3, "0")}`,
      at: new Date(start + Math.floor(chance() * days * 86_400_000)).toISOString(),
      version: pick(versions),
      answered: chance() < 0.8,
      lines: isScored ? Object.fromEntries(KEYS.map((key) => [key, pick(LINE_ANSWERS)])) : {},
      broken: isScored && chance() < 0.1 ? [pick([0, 1])] : [],
      answers: { [WANTS.key]: chance() < 0.5, [HAPPY.key]: chance() < 0.5 },
      cents: chance() < 0.9 ? Math.floor(chance() * 20) : null,
    };
  });
}
const weekAt = async (week: string) => callWeek(env.DB, CARE, { week, now: new Date("2026-12-01T06:00:00.000Z") });

beforeEach(async () => {
  await someoneToCall();
  await kindSays(SHAPE);
});

describe("the calls to review", () => {
  it.each([1, 2, 3])(
    "come rules broken first, then the lowest, those not scored, and the newest, by chance %i",
    async (seed) => {
      const made = byChance(seed, { many: 60, days: 21, versions: [await version()] });
      await putThere(made);
      const place = (call: Made): [number, number] => {
        const score = scoreOf(call)?.score ?? null;
        if (call.broken.length > 0) return [0, 0];
        if (score === null) return [2, 0];
        return score < SHAPE.low_below ? [1, score] : [3, 0];
      };
      const right = made
        .filter(({ answered }) => answered)
        .map((call) => ({ ...call, place: place(call) }))
        .toSorted(
          (one, other) =>
            one.place[0] - other.place[0] || one.place[1] - other.place[1] || Date.parse(other.at) - Date.parse(one.at),
        );
      const { waiting, more, calls } = await callsToReview(env.DB, CARE, "waiting");
      expect([waiting, more]).toEqual([right.length, false]);
      expect(calls.map(({ id }) => id)).toEqual(right.map(({ id }) => id));
    },
  );

  it("are the first 200, and it says that there are more", async () => {
    const made = byChance(4, { many: 201, days: 7, versions: [await version()] }).map((call) => ({
      ...call,
      answered: true,
    }));
    await putThere(made);
    const listed = await callsToReview(env.DB, CARE, "waiting");
    expect([listed.waiting, listed.calls.length, listed.more]).toEqual([201, 200, true]);
    await env.DB.prepare("DELETE FROM calls WHERE id = 'call-000'").run();
    expect(await callsToReview(env.DB, CARE, "waiting")).toMatchObject({ waiting: 200, more: false });
  });
});

const sum = (each: readonly number[]) => each.reduce((all, one) => all + one, 0);

describe("three weeks of calls", () => {
  const WEEKS = ["2026-10-05", "2026-10-12", "2026-10-19"] as const;
  const inWeek = (calls: readonly Made[], week: string) => {
    const from = Date.parse(`${week}T00:00:00+05:30`);
    return calls.filter(({ at }) => Date.parse(at) >= from && Date.parse(at) < from + 7 * 86_400_000);
  };
  /** The figures as anybody would count them from the calls, the first version having no answer chosen. */
  const figuresOf = (calls: readonly Made[], none: number) => {
    if (calls.length === 0) return null;
    const scores = calls.flatMap((call) => scoreOf(call)?.score ?? []);
    const chosen = calls.filter((call) => call.version !== none);
    const cents = calls.flatMap(({ cents: each }) => each ?? []);
    const answered = calls.filter((call) => call.answered);
    return {
      placed: calls.length,
      answered: answered.length,
      worked:
        chosen.length === 0
          ? []
          : [
              {
                when: "Wants a service",
                yes: chosen.filter((call) => call.answered && call.answers[WANTS.key] === true).length,
                of: chosen.filter((call) => call.answered).length,
              },
            ],
      score: scores.length === 0 ? null : Math.round(sum(scores) / scores.length),
      scored: scores.length,
      broken: answered.filter(({ broken }) => broken.length > 0).length,
      low_waiting: answered.filter((call) => {
        const score = scoreOf(call)?.score ?? null;
        return call.broken.length > 0 || (score !== null && score < SHAPE.low_below);
      }).length,
      cost_cents: cents.length === 0 ? null : sum(cents),
    };
  };

  it.each([1, 2, 3, 4])("come to what the calls behind each figure do, by chance %i", async (seed) => {
    const none = await version();
    await kindSays({ worked: WANTS_IT });
    const made = byChance(seed, { many: 90, days: 21, versions: [none, await version()] });
    await putThere(made);
    const right = WEEKS.map((week) => figuresOf(inWeek(made, week), none));
    for (const [nth, week] of WEEKS.entries()) {
      const was = right[nth - 1] ?? null;
      const { kinds } = await weekAt(week);
      expect(kinds).toMatchObject([{ ...right[nth], was, is_first: nth === 0 }]);
      expect(await kindWeeks(env.DB, CARE, { id: KIND, week })).toMatchObject({ figures: right[nth], was });
    }
    const last = await kindWeeks(env.DB, CARE, { id: KIND, week: WEEKS[2] });
    expect(last?.weeks.slice(-3).map(({ score, answered }) => [score, answered])).toEqual(
      right.map((figures) => [figures?.score ?? null, figures?.answered ?? 0]),
    );
    // Once their person is erased the same weeks say the same, but for what is left to review.
    const before = await Promise.all(WEEKS.map(weekAt));
    await env.DB.batch([tallyCalls(env.DB, PERSON), env.DB.prepare("DELETE FROM calls")]);
    const after = await Promise.all(WEEKS.map(weekAt));
    expect(after.map(({ kinds }) => kinds.map(({ worked, score, placed }) => ({ worked, score, placed })))).toEqual(
      before.map(({ kinds }) => kinds.map(({ worked, score, placed }) => ({ worked, score, placed }))),
    );
  });

  it("say a kind that fell, from what to what, and the line that cost it most", async () => {
    const now = await version();
    const call = (id: string, at: string, asked: LineAnswer): Made => ({
      ...{ id, at, version: now, answered: true, broken: [], answers: {}, cents: null },
      lines: { facts: "yes", asked, natural: "yes" },
    });
    await putThere([
      ...["a", "b"].map((id) => call(id, "2026-10-07T06:00:00.000Z", "yes")),
      call("c", "2026-10-14T06:00:00.000Z", "partly"),
      call("d", "2026-10-15T06:00:00.000Z", "yes"),
    ]);
    // 83 and 100 are 92, which is not low and is less than the 100 of the week before.
    expect((await weekAt("2026-10-12")).sentence).toEqual({
      ...{ kind: KIND, name: expect.any(String) as string, score: 92, was: 100, is_first: false, low_waiting: 0 },
      line: { question: "Did it do asked?", lost: 1, known: 2 },
    });
    expect((await weekAt("2026-10-05")).sentence).toBeNull();
  });
});

describe("that a call worked", () => {
  const on = (id: string, at: number, answers: Readonly<Record<string, boolean>> = { [WANTS.key]: true }): Made => ({
    ...{ id, at: "2026-10-07T06:00:00.000Z", version: at, answered: true, lines: {}, broken: [], cents: null },
    answers,
  });
  const many = (from: string, count: number, at: number) =>
    Array.from({ length: count }, (_, nth) => on(`${from}-${String(nth)}`, at));
  const workedIn = async () => (await weekAt("2026-10-05")).kinds.map(({ worked }) => worked);

  it("is of the calls whose version had an answer chosen, and blank where none had", async () => {
    const none = await version();
    await putThere(many("before", 9, none));
    expect(await workedIn()).toEqual([[]]);
    await kindSays({ worked: WANTS_IT });
    await putThere(many("since", 2, await version()));
    expect(await workedIn()).toEqual([[{ when: "Wants a service", yes: 2, of: 2 }]]);
  });

  it("goes by the answer of each call's own version, a line for each where it was changed", async () => {
    await kindSays({ worked: WANTS_IT });
    const first = await version();
    await kindSays({ worked: { key: HAPPY.key, is: "false" } });
    const second = await version();
    await putThere([
      ...many("first", 3, first),
      on("no", first, { [WANTS.key]: false }),
      on("not", second, { [HAPPY.key]: false }),
    ]);
    const lines = [
      { when: "Is happy: No", yes: 1, of: 1 },
      { when: "Wants a service", yes: 3, of: 4 },
    ];
    expect(await workedIn()).toEqual([lines]);
    // Nothing chosen since: what was said of these calls stands.
    await kindSays({ worked: null });
    expect(await workedIn()).toEqual([lines]);
  });

  it("is one line for an answer only given another name", async () => {
    await kindSays({ worked: WANTS_IT });
    const first = await version();
    await kindSays({ finds: [{ ...WANTS, name: "Wants one booked" }, HAPPY] });
    await putThere([...many("first", 2, first), ...many("second", 1, await version())]);
    expect(await workedIn()).toEqual([[{ when: "Wants one booked", yes: 3, of: 3 }]]);
  });
});
