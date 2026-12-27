// A call scored as it is read back, reviewed by its team, counted in its week, and gone with its person
// (docs/decisions/0465-calls-reviewed.md). Everyone and everything in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callWeek, weekOf } from "../../../src/domain/calls/call-weeks.ts";
import { tallyCalls, type TeamSeen } from "../../../src/domain/calls/calls-counted.ts";
import { keepCaller } from "../../../src/domain/calls/keeping-callers.ts";
import {
  callsToReview,
  callToReview,
  noteOnCall,
  reviewCall,
  type Verdict,
} from "../../../src/domain/calls/reviewing-calls.ts";
import { cityOf } from "../../../src/domain/clients/places.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { addDays, indiaDate } from "../../../src/lib/india-time.ts";
import type { EndedCall } from "../../../src/providers/calling/index.ts";
import { anAddress } from "../fixtures/people.ts";
import { aCallOfAKind, KIND, type Ringing } from "./a-kind-to-call-by.ts";
import { after, MOBILE, PERSON, run } from "./someone-to-call.ts";

const CARE: readonly TeamSeen[] = [{ team: "care", cities: null }];
const GROWTH: readonly TeamSeen[] = [{ team: "growth", cities: null }];
const by = (id: string, at = 30) => ({
  actor: { kind: "staff", id } as const,
  requestId: "r",
  now: after(at),
});
const NEHA = by("neha.kapoor@example.com");
const ARJUN = by("arjun.rao@example.com", 31);

const line = (key: string) => ({ key, question: `Did it do ${key}?`, yes_when: "It did" });
const SHAPE = {
  finds: [{ key: "wants_service", name: "Wants a service", type: "yes_no" as const }],
  scorecard: ["facts", "asked", "natural", "hinglish", "heard"].map(line),
  never: ["Said a price", "Claimed a cure"],
  low_below: 70,
  worked: { key: "wants_service", is: "true" },
};
/** Yes, Partly, Yes, No and one not known: 5 points of 8. */
const SCORED = {
  lines: { facts: "yes", asked: "partly", natural: "yes", hinglish: "no", heard: "not_known" },
  broken: [],
  why: { lines: { asked: "It offered a day, and let it go." }, broken: {} },
} as const;

let ringing: Ringing;
const endedAs = async (ended: Partial<EndedCall>): Promise<string> => {
  await ringing.minute(1);
  ringing.ends({ scored: SCORED, answers: { wants_service: "true" }, costCents: 3.5, ...ended });
  await ringing.minute(10);
  return (await env.DB.prepare("SELECT id FROM calls").first<string>("id")) ?? "";
};
const listOf = async (seen = CARE, tab: "waiting" | "reviewed" = "waiting") => callsToReview(env.DB, seen, tab);
const theWeek = (seen = CARE) => {
  const week = weekOf(indiaDate(after(1)));
  return callWeek(env.DB, seen, { week, now: new Date(`${addDays(week, 8)}T12:00:00Z`) });
};

beforeEach(async () => {
  ringing = await aCallOfAKind(SHAPE);
});

describe("a call answered", () => {
  it("waits for the team that reviews its kind, with its score, and for no other", async () => {
    await endedAs({});
    expect(await listOf()).toMatchObject({
      waiting: 1,
      calls: [{ score: 63, standing: "low", line: { question: "Did it do hinglish?", answer: "no" } }],
    });
    expect(await listOf(GROWTH)).toEqual({ waiting: 0, more: false, calls: [] });
    expect((await theWeek(GROWTH)).kinds).toEqual([]);
  });

  it("goes with the number of somebody whose name we do not have, and of nobody else", async () => {
    const id = await endedAs({});
    const shown = async () => [
      (await callsToReview(env.DB, CARE, "waiting")).calls[0],
      await callToReview(env.DB, CARE, id),
    ];
    expect(await shown()).toMatchObject(Array(2).fill({ person: "Karan Bhatia", mobile: null }));
    await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
    expect(await shown()).toMatchObject(Array(2).fill({ person: "", mobile: MOBILE }));
  });

  it("is seen by those of its cities alone, and with no city by those of every city", async () => {
    await run("DELETE FROM addresses");
    const id = await endedAs({});
    const inOneCity = [{ team: "care", cities: JSON.stringify(["Nowhere"]) }];
    expect((await listOf(inOneCity)).waiting).toBe(0);
    expect(await callToReview(env.DB, inOneCity, id)).toBeNull();
    expect((await theWeek(inOneCity)).kinds).toEqual([]);
  });

  it.each(["no_answer", "voicemail", "busy"] as const)("is in no list where it came to %s", async (result) => {
    await endedAs({ result, seconds: 0, transcript: [] });
    expect((await listOf()).waiting).toBe(0);
    expect(await env.DB.prepare("SELECT scored FROM calls").first("scored")).toBeNull();
  });

  it("is in no list and no figure while nobody can say yet that it was placed", async () => {
    await ringing.minute(1);
    expect((await theWeek()).kinds).toMatchObject([{ placed: 1, answered: 0 }]);
    await run("UPDATE calls SET state = 'placing', provider_call_id = NULL");
    expect((await listOf()).waiting).toBe(0);
    expect((await theWeek()).kinds).toEqual([]);
  });

  it("keeps nothing of its score where somebody else spoke, and says so", async () => {
    await endedAs({ spoke: "somebody_else" });
    expect((await listOf()).calls).toMatchObject([{ standing: "not_scored", unscored: "somebody_else", score: null }]);
  });

  it("is not scored where no score came, and its team can answer the lines themselves", async () => {
    const id = await endedAs({ scored: { lines: {}, broken: [] } });
    expect((await listOf()).calls).toMatchObject([{ standing: "not_scored", unscored: "none_came" }]);
    const verdict = { what: "line", line: "asked", answer: "yes" } as const;
    expect(await reviewCall(env.DB, CARE, { id, over: 0, verdict }, NEHA)).toBe("done");
    expect(await callToReview(env.DB, CARE, id)).toMatchObject({ score: 100, first_score: null });
  });
});

describe("a review", () => {
  const change = { what: "line", line: "asked", answer: "yes", said: "It offered a day and a time." } as const;

  it("agreed leaves the list with the name and the time", async () => {
    const id = await endedAs({});
    expect(await reviewCall(env.DB, CARE, { id, over: 0, verdict: { what: "agreed" } }, NEHA)).toBe("done");
    expect((await listOf()).waiting).toBe(0);
    expect((await listOf(CARE, "reviewed")).calls).toMatchObject([
      { score: 63, first_score: 63, reviewed: { by: NEHA.actor.id, at: NEHA.now.toISOString() } },
    ]);
  });

  it("of one line works the score out again and never writes over the first", async () => {
    const id = await endedAs({});
    const before = await env.DB.prepare("SELECT scored, score FROM calls").first();
    expect(await reviewCall(env.DB, CARE, { id, over: 0, verdict: change }, NEHA)).toBe("done");
    expect(await callToReview(env.DB, CARE, id)).toMatchObject({ score: 75, first_score: 63, standing: "fine" });
    expect(await env.DB.prepare("SELECT scored, score FROM calls").first()).toEqual(before);
    expect((await theWeek()).kinds).toMatchObject([{ score: 75 }]);
  });

  it("of a rule makes the score 0, and taken off brings back the lines' own", async () => {
    const id = await endedAs({});
    const put = { what: "rules", broken: [0] } as const;
    expect(await reviewCall(env.DB, CARE, { id, over: 0, verdict: put }, NEHA)).toBe("done");
    expect(await callToReview(env.DB, CARE, id)).toMatchObject({ score: 0, rules: ["Said a price"] });
    expect(await reviewCall(env.DB, CARE, { id, over: 1, verdict: { ...put, broken: [] } }, ARJUN)).toBe("done");
    expect(await callToReview(env.DB, CARE, id)).toMatchObject({ score: 63, standing: "low", reviews: 2 });
  });

  it("made at once by two counts once, and the second may still change it", async () => {
    const id = await endedAs({});
    const both = await Promise.all([
      reviewCall(env.DB, CARE, { id, over: 0, verdict: { what: "agreed" } }, NEHA),
      reviewCall(env.DB, CARE, { id, over: 0, verdict: change }, ARJUN),
    ]);
    expect(both.toSorted()).toEqual(["conflict", "done"]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM call_reviews").first("n")).toBe(1);
    expect(await reviewCall(env.DB, CARE, { id, over: 1, verdict: change }, ARJUN)).toBe("done");
  });

  it("of a line they changed, with another reason, keeps the new one, and nobody else's nor none", async () => {
    const id = await endedAs({});
    const says = (said: string | undefined, over: number, who = NEHA) =>
      reviewCall(env.DB, CARE, { id, over, verdict: { ...change, said } }, who);
    expect(await says("It asked.", 0)).toBe("done");
    expect([await says("It asked.", 1), await says(undefined, 1)]).toEqual(["unknown", "unknown"]);
    expect(await says("It asked twice.", 1, ARJUN)).toBe("unknown");
    expect(await says("It asked twice.", 1)).toBe("done");
    const call = await callToReview(env.DB, CARE, id);
    expect(call).toMatchObject({ score: 75, reviews: 2 });
    expect(call?.lines.find(({ key }) => key === change.line)?.change).toMatchObject({ said: "It asked twice." });
  });

  it("sent again, its answer lost, is kept once", async () => {
    const id = await endedAs({});
    const sent = () => reviewCall(env.DB, CARE, { id, over: 0, verdict: change }, NEHA);
    expect([await sent(), await sent()]).toEqual(["done", "done"]);
    const note = () => noteOnCall(env.DB, CARE, { id, note: "Good opening." }, NEHA);
    expect([await note(), await note()]).toEqual(["done", "done"]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM call_reviews").first("n")).toBe(2);
  });

  it.each<[string, Verdict]>([
    ["an agreement", { what: "agreed" }],
    ["a line", change],
    ["the rules", { what: "rules", broken: [0] }],
  ])("of %s sent again, its answer lost, is refused once somebody else's went over it", async (_what, verdict) => {
    const id = await endedAs({});
    const sent = () => reviewCall(env.DB, CARE, { id, over: 0, verdict }, NEHA);
    expect(await sent()).toBe("done");
    const theirs = { what: "line", line: "asked", answer: "no" } as const;
    expect(await reviewCall(env.DB, CARE, { id, over: 1, verdict: theirs }, ARJUN)).toBe("done");
    expect(await sent()).toBe("conflict");
    expect(await callToReview(env.DB, CARE, id)).toMatchObject({ reviews: 2, last: { by: ARJUN.actor.id } });
  });

  it("is refused for another team's call, and for a line its version does not have", async () => {
    const id = await endedAs({});
    expect(await reviewCall(env.DB, GROWTH, { id, over: 0, verdict: change }, NEHA)).toBe("nothing");
    expect(await reviewCall(env.DB, CARE, { id, over: 0, verdict: { ...change, line: "gone" } }, NEHA)).toBe("unknown");
  });

  it("that is a note leaves the call waiting", async () => {
    const id = await endedAs({});
    expect(await noteOnCall(env.DB, CARE, { id, note: "Ring them at six." }, NEHA)).toBe("done");
    expect((await listOf()).waiting).toBe(1);
  });

  it("stays as its kind goes to another team, which has the call from then", async () => {
    const id = await endedAs({});
    await reviewCall(env.DB, CARE, { id, over: 0, verdict: change }, NEHA);
    await run("UPDATE call_kinds SET team = 'growth' WHERE id = ?1", KIND);
    expect(await callToReview(env.DB, CARE, id)).toBeNull();
    expect(await callToReview(env.DB, GROWTH, id)).toMatchObject({ score: 75, last: { by: NEHA.actor.id } });
  });
});

/** A name counts only where they are heard giving it. */
const GIVES_NAME = [
  { who: "assistant", said: "May I know your name?" },
  { who: "person", said: "Farhan" },
] as const;

it("keeps no caller that says the name they gave on the call, or the one on their record", async () => {
  const id = await endedAs({ saidName: "Farhan", transcript: GIVES_NAME });
  expect(await env.DB.prepare("SELECT answers FROM calls").first("answers")).toContain("Farhan");
  await run("UPDATE people SET name = 'Kunal Vohra' WHERE id = ?1", PERSON);
  const kept = (part: string) =>
    keepCaller(env.DB, CARE, { id, caller: { name: "In a hurry", part, goes_well: "It is quick." } }, NEHA);
  for (const part of ["You are Farhan.", "You are Kunal."])
    expect(await kept(part)).toEqual({ outcome: "wrong", why: { at: "part", why: "person" } });
  expect(await kept("You have two minutes.")).toEqual({ outcome: "done" });
});

describe("a write let in by whose call it was", () => {
  /** The database, with something done after all was read and just before the writes. */
  const onceItWrites = (act: () => Promise<unknown>): D1Database => {
    let [isWriting, isDone] = [false, false];
    return {
      prepare: (sql: string) => {
        isWriting ||= /^\s*(?:INSERT|UPDATE)/.test(sql);
        return env.DB.prepare(sql);
      },
      batch: async (statements: D1PreparedStatement[]) => {
        if (isWriting && !isDone) {
          isDone = true;
          await act();
        }
        return env.DB.batch(statements);
      },
    } as D1Database;
  };
  /** Care, in the one city the call's person is in. */
  const inTheirCity = async (id: string): Promise<readonly TeamSeen[]> => [
    { team: "care", cities: JSON.stringify([await cityOf(env.DB, "call", id)]) },
  ];
  beforeEach(async () => {
    await run(
      "INSERT OR IGNORE INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122018', 'Sector 65', 'Gurgaon', 1)",
    );
    await anAddress(PERSON);
  });
  const CALLER = { name: "Asks at home", part: "You have two minutes.", goes_well: "It agrees" };
  const WRITES = {
    review: (db: D1Database, seen: readonly TeamSeen[], id: string) =>
      reviewCall(db, seen, { id, over: 0, verdict: { what: "agreed" } }, NEHA),
    note: (db: D1Database, seen: readonly TeamSeen[], id: string) => noteOnCall(db, seen, { id, note: "Good." }, NEHA),
    caller: async (db: D1Database, seen: readonly TeamSeen[], id: string) =>
      (await keepCaller(db, seen, { id, caller: CALLER }, NEHA)).outcome,
  };
  const MEANWHILE = {
    "its kind went to another team": () => run("UPDATE call_kinds SET team = 'growth' WHERE id = ?1", KIND),
    "they moved to another city": () => run("UPDATE addresses SET pincode = '000000'"),
  };
  const left = async () =>
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM call_reviews) + (SELECT COUNT(*) FROM call_callers WHERE kept_by <> 'ready')
         + (SELECT SUM(reviews) FROM calls)
         + (SELECT COUNT(*) FROM audit_log WHERE action LIKE 'call.%') AS n`,
    ).first("n");

  it.each(Object.keys(WRITES).flatMap((write) => Object.keys(MEANWHILE).map((what) => [write, what] as const)))(
    "is not made, as a %s, where %s meanwhile",
    async (write, what) => {
      const id = await endedAs({});
      const seen = await inTheirCity(id);
      const make = WRITES[write as keyof typeof WRITES];
      expect(await make(onceItWrites(MEANWHILE[what as keyof typeof MEANWHILE]), seen, id)).toBe("nothing");
      expect(await left()).toBe(0);
    },
  );

  it.each<readonly [string, string, () => Promise<unknown>]>([
    ["name", "person", () => run("UPDATE people SET name = 'Kabir Anand' WHERE id = ?1", PERSON)],
    ["address", "place", () => anAddress(PERSON, { building: "Kabir House" })],
    ["city they wait for", "place", () => run("UPDATE people SET said_city = 'Kabir' WHERE id = ?1", PERSON)],
  ])("is refused, as a caller who says a %s added just before it is kept", async (_what, why, add) => {
    const id = await endedAs({});
    const caller = { ...CALLER, part: `You are at ${why === "person" ? "work, Kabir" : "Kabir House, in Kabir"}.` };
    const kept = await keepCaller(onceItWrites(add), await inTheirCity(id), { id, caller }, NEHA);
    expect(kept).toEqual({ outcome: "wrong", why: { at: "part", why } });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM call_callers WHERE kept_by <> 'ready'").first("n")).toBe(0);
  });

  it.each(Object.keys(WRITES))("is made, as a %s, where nothing changed", async (write) => {
    const id = await endedAs({});
    const seen = await inTheirCity(id);
    expect(await WRITES[write as keyof typeof WRITES](env.DB, seen, id)).toBe("done");
  });
});

describe("the person's own copy", () => {
  it.each([
    [[], null],
    [[0], "Said a price. It named a figure."],
    [[0, 1], "Said a price. It named a figure.\nClaimed a cure"],
  ])("gives each rule a call broke with its reason, for %j", async (broken, words) => {
    await endedAs({ scored: { ...SCORED, broken, why: { ...SCORED.why, broken: { 0: "It named a figure." } } } });
    const held = (await readPersonData(env.DB, env.BACKUPS, PERSON)) as { calls: Record<string, unknown>[] };
    expect(held.calls).toMatchObject([{ broken: words }]);
    expect(held.calls[0]?.scored).toContain("Did it do asked? Partly. It offered a day, and let it go.");
  });
});

describe("the week", () => {
  it("counts a call once, by what it came to and what it cost", async () => {
    await endedAs({});
    expect((await theWeek()).kinds).toMatchObject([
      {
        placed: 1,
        answered: 1,
        worked: [{ when: "Wants a service", yes: 1, of: 1 }],
        score: 63,
        scored: 1,
        low_waiting: 1,
        cost_cents: 3.5,
        is_first: true,
      },
    ]);
  });

  it("says which kind is low, and the line that cost it most", async () => {
    await endedAs({});
    expect((await theWeek()).sentence).toMatchObject({
      kind: KIND,
      score: 63,
      line: { question: "Did it do hinglish?", lost: 1, known: 1 },
    });
  });

  it("keeps its figures once the person is erased, with nothing of who they were", async () => {
    await endedAs({});
    const { kinds } = await theWeek();
    const person = await env.DB.prepare("SELECT person_id FROM calls").first<string>("person_id");
    await env.DB.batch([tallyCalls(env.DB, person ?? ""), env.DB.prepare("DELETE FROM calls")]);
    expect((await theWeek()).kinds).toEqual(kinds.map((kind) => ({ ...kind, low_waiting: 0 })));
    expect(JSON.stringify(await env.DB.prepare("SELECT * FROM call_tallies").all())).not.toContain(person);
  });
});
