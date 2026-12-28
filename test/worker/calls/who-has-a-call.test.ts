// Who has what a caller asked for on a call to us (nextOf, src/policy/calls-to-us.ts), as staff see it on the board:
// every wish, by whose record the call goes on, by what became of passing it to Care.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aVisit } from "../fixtures/index.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { lineToUs, over } from "./line-to-us.ts";
import { after, run } from "./someone-to-call.ts";

type Said = Parameters<typeof over>[0];
const AT = { day: "2026-10-06", time: "16:30" };
const WISHES = {
  nothing: {},
  "a person": { result: "asked_for_person" },
  "a time": { result: "call_later", told: AT },
  "a call, at no time": { result: "call_later" },
  "a time that is past": { result: "call_later", told: { day: "2026-10-01" } },
  "a person, at a time": { result: "asked_for_person", told: AT },
  "a problem": { told: { problem: true } },
  "a problem, and a time": { result: "call_later", told: { ...AT, problem: true } },
  "a problem, and a person": { result: "asked_for_person", told: { problem: true } },
  "that nobody can read": { result: "failed" },
  "no more calls": { result: "asked_not_to_be_called" },
  "no more calls, and a time": { result: "asked_not_to_be_called", told: AT },
  "no more calls, and a problem": { result: "asked_not_to_be_called", told: { problem: true } },
} as const satisfies Readonly<Record<string, Said>>;
type Wish = keyof typeof WISHES;

const CARE = ["asked_for_person"];
const PROBLEM = ["told_problem"];
const UNREAD = ["call_not_known"];
const BOTH = ["asked_for_person", "told_problem"];
const FOLLOW_UP = ["lead_follow_up"];
const NOBODY: string[] = [];

/** Who has it where the call was not passed on: a lead's follow-up is seen, and nobody else's is. */
type Has = Readonly<Record<Wish, readonly string[]>>;
const CARES: Has = {
  nothing: NOBODY,
  "a person": CARE,
  "a time": CARE,
  "a call, at no time": CARE,
  "a time that is past": CARE,
  "a person, at a time": CARE,
  "a problem": PROBLEM,
  "a problem, and a time": BOTH,
  "a problem, and a person": BOTH,
  "that nobody can read": UNREAD,
  "no more calls": NOBODY,
  "no more calls, and a time": NOBODY,
  "no more calls, and a problem": NOBODY,
};
const A_LEADS: Has = { ...CARES, "a time": FOLLOW_UP, "a problem, and a time": ["lead_follow_up", "told_problem"] };
/** Who has it where the number was only said on the call. */
const ONLY_SAID: Has = {
  ...CARES,
  nothing: CARE,
  "no more calls": CARE,
  "no more calls, and a time": CARE,
  "no more calls, and a problem": CARE,
};
/** Where it was passed on and nobody took it, Care have whoever may be called; where Care took it, what is left to see to. */
const missed = (has: Has): Has => ({
  ...has,
  ...{ nothing: CARE, "a time": CARE, "a problem": BOTH, "a problem, and a time": BOTH },
});
const taken: Has = {
  ...(Object.fromEntries(Object.keys(WISHES).map((wish) => [wish, NOBODY])) as unknown as Has),
  ...{ "a problem": PROBLEM, "a problem, and a time": PROBLEM, "a problem, and a person": PROBLEM },
  "that nobody can read": UNREAD,
};

const booked = (id: string, type: "consultation" | "first_fit", status: "scheduled" | "completed") =>
  aVisit({
    person_id: id,
    type,
    status,
    window_start: `2026-${status === "completed" ? "09" : "10"}-22T05:00:00.000Z`,
  });
const CALLERS: Readonly<Record<string, { has: Has; isOnRecord?: false; isSaid?: true; is?: (id: string) => unknown }>> =
  {
    "a number nobody has": { has: A_LEADS, isOnRecord: false },
    "a lead": { has: A_LEADS },
    "a lead with a visit booked": { has: CARES, is: (id) => booked(id, "consultation", "scheduled") },
    "a lead who was lost": {
      has: A_LEADS,
      is: (id) =>
        run(
          `INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'price', ?2, ?2)
         ON CONFLICT (person_id) DO UPDATE SET lost_reason = 'price', lost_at = excluded.lost_at`,
          ...[id, after(-60).toISOString()],
        ),
    },
    "a client": { has: CARES, is: (id) => booked(id, "first_fit", "completed") },
    "a lead who once asked us to stop": {
      has: A_LEADS,
      is: (id) =>
        run(
          "INSERT INTO call_stops (id, person_id, source, at) VALUES (?1, ?1, 'told_staff', '2026-10-01T06:00:00.000Z')",
          id,
        ),
    },
    "a lead whose number is only said": { has: ONLY_SAID, isSaid: true },
    "a client whose number is only said": {
      has: ONLY_SAID,
      isSaid: true,
      is: (id) => booked(id, "first_fit", "completed"),
    },
  };

const PASSED = {
  "not passed on": null,
  "passed to Care, whom nobody took": "missed",
  "taken by Care": "taken",
} as const;
const OURS = ["asked_for_person", "told_problem", "call_not_known", "lead_follow_up"];

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

it.each(
  Object.entries(CALLERS).flatMap(([who, caller]) =>
    Object.keys(PASSED).map((pass) => [who, pass as keyof typeof PASSED, caller] as const),
  ),
)(
  "is on the lists staff work from, once for each thing asked: %s, %s",
  async (_, pass, { has, isOnRecord = true, isSaid = false, is }) => {
    const line = lineToUs();
    const wishes = Object.keys(WISHES) as Wish[];
    const mobileOf = (at: number) => `+9198100001${String(at).padStart(2, "0")}`;
    for (const [at, wish] of wishes.entries()) {
      const [mobile, said]: [string, Said] = [mobileOf(at), WISHES[wish]];
      const id = `66666666-6666-4666-8666-6666666666${String(at).padStart(2, "0")}`;
      if (isOnRecord) await insertPerson(id, mobile, "Karan Bhatia");
      await is?.(id);
      const told = { ...said.told, ...(isSaid ? { number: mobile } : {}) };
      line.calls.set(wish, over({ ...said, told, from: isSaid ? null : mobile, passed: PASSED[pass] }));
      await line.rings(wish, isSaid ? null : mobile);
    }
    await line.settles(3);
    await line.settles(4);
    const people = await env.DB.prepare("SELECT id, mobile_e164 FROM people").all<{
      id: string;
      mobile_e164: string;
    }>();
    // The day after, once the time they asked for has come.
    const { tasks } = await outstandingTasks(env.DB, new Date("2026-10-06T12:00:00.000Z"), TASK_SLA_HOURS);
    const found = wishes.map((wish, at) => {
      const person = people.results.find(({ mobile_e164: mobile }) => mobile === mobileOf(at))?.id;
      const theirs = tasks.filter((task) => task.person?.id === person && OURS.includes(task.group));
      return [wish, theirs.map(({ group }) => group).sort()];
    });
    const passed = PASSED[pass];
    const expected = passed === null ? has : passed === "missed" ? missed(has) : taken;
    expect(Object.fromEntries(found)).toEqual(expected);
  },
);

/** All a call may write on a record beside itself. */
const WRITTEN = `SELECT (SELECT COUNT(*) FROM call_stops) AS stops, (SELECT COUNT(*) FROM lead_follow_ups) AS follow_ups,
  (SELECT COUNT(*) FROM leads) AS leads, (SELECT COUNT(*) FROM people) AS people, p.name, a.lost_reason, a.calls_stopped_at,
  c.result, c.person_id = p.id AS theirs
  FROM calls c JOIN people p LEFT JOIN person_attribution a ON a.person_id = p.id`;

it.each([
  ["a stop", { result: "asked_not_to_be_called" }],
  ["a time", { result: "call_later", told: AT }],
] as const)(
  "changes nothing on a record by a number only said, but that Care have the call: %s",
  async (_, said: Said) => {
    const id = "66666666-6666-4666-8666-666666666601";
    await insertPerson(id, "+919810000101", "");
    await run(
      "INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'price', ?2, ?2)",
      ...[id, after(-60).toISOString()],
    );
    const line = lineToUs();
    const told = { ...said.told, number: "98100 00101" };
    line.calls.set(
      "theirs",
      over({ ...said, told, saidName: "Rohit", transcript: [{ who: "person", said: "Rohit" }] }),
    );
    await line.rings("theirs", null);
    await line.settles(3);
    const nothing = {
      stops: 0,
      follow_ups: 0,
      leads: 0,
      people: 1,
      name: "",
      lost_reason: "price",
      calls_stopped_at: null,
    };
    expect((await env.DB.prepare(WRITTEN).all()).results).toEqual([{ ...nothing, result: said.result, theirs: 1 }]);
  },
);
