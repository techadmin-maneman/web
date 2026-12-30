// What an agent is told to do with what its tools give back (src/policy/visit-words.ts), by a seeded chance: each kind that books or
// moves, whoever is on the call, what they ask for, and each answer our routes would give of them (src/domain/calls/
// demo-on-a-call.ts, moving-on-a-call.ts), none and an error too. Every answer in the routes' own list has its words held. Everyone is made up.

import { expect, it } from "vitest";
import {
  BOOK_DEMO,
  FREE_TIMES,
  MOVE_VISIT,
  visitRules,
  type VisitRule,
  visitWords,
} from "../../../src/policy/visit-words.ts";
import { ANSWERS } from "../../../src/routes/hooks/call-bookings.ts";

const PERSON = "offer a call back.";
const KINDS = ["demo", "move", "both"] as const;
type Kind = (typeof KINDS)[number];

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function chanceOf(seed: number): () => number {
  let at = seed;
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let mixed = Math.imul(at ^ (at >>> 15), 1 | at);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Who is on the call, as we can see them. */
interface Caller {
  readonly visit: "none seen" | "free to move" | "with a charge";
  readonly pincode: "not said" | "not served" | "served";
  readonly named: boolean;
  readonly times: "free" | "another day" | "none";
}
interface Heard {
  readonly tool: string;
  readonly answer: string;
  readonly visit: boolean;
}
const TIMES = { free: "times", "another day": "not_free", none: "no_times" } as const;

/** What our routes answer when nothing goes wrong. */
function answerOf(kind: Kind, tool: string, on: Caller): Omit<Heard, "tool"> {
  const timed = (visit: boolean) => ({ answer: TIMES[on.times], visit });
  const hasOne = on.visit !== "none seen";
  if (tool === MOVE_VISIT || (tool === FREE_TIMES && kind !== "demo")) {
    if (on.visit === "with a charge") return { answer: "late", visit: true };
    if (hasOne) return tool === MOVE_VISIT && on.times === "free" ? { answer: "moved", visit: true } : timed(true);
    if (tool === MOVE_VISIT || kind === "move") return { answer: "no_visit", visit: false };
  }
  if (hasOne) return { answer: "has_visit", visit: true };
  if (on.pincode !== "served")
    return { answer: on.pincode === "not said" ? "need_pincode" : "not_served", visit: false };
  if (tool === BOOK_DEMO && !on.named) return { answer: "need_name", visit: false };
  return tool === FREE_TIMES || on.times !== "free" ? timed(false) : { answer: "booked", visit: true };
}

const NAMED = (rules: readonly VisitRule[]) => rules.flatMap(({ answers }) => answers);
/** The rules that are for what was heard, the one for who asked to move first. */
function rulesFor(rules: readonly VisitRule[], { tool, answer, visit }: Heard, toMove: boolean): VisitRule[] {
  const heard = NAMED(rules).includes(answer) ? answer : "anything else";
  return rules.filter(
    (rule) =>
      rule.answers.includes(heard) &&
      (rule.from?.includes(tool) ?? true) &&
      (rule.visit ?? visit) === visit &&
      (!rule.toMove || toMove),
  );
}

it.each(Array.from({ length: 40 }, (_, seed) => seed + 1))("say what is so and what is next, by chance %i", (seed) => {
  const chance = chanceOf(seed);
  const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
  for (let nth = 0; nth < 100; nth += 1) {
    const kind = pick(KINDS);
    const on: Caller = {
      visit: pick(["none seen", "free to move", "with a charge"]),
      pincode: pick(["not said", "not served", "served"]),
      named: pick([true, false]),
      times: pick(["free", "another day", "none"]),
    };
    const toMove = kind === "move" || (kind === "both" && pick([true, false]));
    const acts = { demo: [BOOK_DEMO], move: [MOVE_VISIT], both: [BOOK_DEMO, MOVE_VISIT] }[kind];
    const tool = pick([FREE_TIMES, FREE_TIMES, ...acts]);
    const lost = pick([null, null, null, "not_yet", "no answer", "an error", "call_care", "a word of nobody's"]);
    const heard: Heard = { tool, ...(lost === null ? answerOf(kind, tool, on) : { answer: lost, visit: false }) };
    const rules = visitRules(kind, PERSON);
    const [first, ...others] = rulesFor(rules, heard, toMove);
    const told = [first, ...others].map((rule) => rule?.then ?? "").join(" ");
    const of = JSON.stringify({ kind, on, toMove, heard, told });

    // Each thing heard has one rule of its own, and one before it at most.
    expect(
      [first, ...others].filter((rule) => rule && !rule.toMove),
      of,
    ).toHaveLength(1);
    // Who asked to move a visit is told first that none is seen, just where none is, and a demo is theirs to ask for.
    const isTold = toMove && lost === null && on.visit === "none seen";
    if (tool !== BOOK_DEMO) {
      expect(/you cannot see (one|a visit of theirs) to come/.test(first?.then ?? ""), of).toBe(
        isTold || heard.answer === "no_visit",
      );
      if (isTold && kind === "both")
        expect(first?.then, of).toMatch(/ask if they want a demo\..* only if they do\. Else, offer/);
    }
    // Nothing is said to be done but on the tool's own word, and nothing that may be is said to have failed.
    expect(told.includes("it is done"), of).toBe(["booked", "moved"].includes(heard.answer));
    if (tool !== FREE_TIMES && lost !== null)
      expect(told, of).toMatch(/[Nn]ever say it failed|neither done nor failed/);
    // Something comes next: a question, a time, a tool, a word of a message, or a person.
    expect(told, of).toMatch(/ask |Offer |offer |use |WhatsApp|maneman\.in/);
  }
});

it.each(KINDS)("are read as the rules have them, for %s", (kind) => {
  const lines = visitWords(kind, PERSON).split("\n");
  const own = lines.slice(lines.indexOf("What each answer means:") + 1, lines.lastIndexOf(""));
  const rules = visitRules(kind, PERSON);
  expect(own).toHaveLength(rules.filter(({ toMove }) => !toMove).length);
  for (const { answers, from = [], visit, toMove, then } of rules) {
    const line = lines.find((each) => each.endsWith(then) && answers.every((answer) => each.includes(answer))) ?? "";
    const heard = line.slice(0, line.length - then.length);
    expect(heard).toMatch(toMove ? /^If they asked to move a visit and / : /^- /);
    expect([FREE_TIMES, BOOK_DEMO, MOVE_VISIT].filter((tool) => heard.includes(tool))).toEqual(from);
    expect(/with (a|no) "visit"/.exec(heard)?.[1]).toBe(visit === undefined ? undefined : visit ? "a" : "no");
  }
});

/** Why an answer is not one that says first that no visit is seen to who asked to move one. A new answer is in the rule or here. */
const NOT_IN_THE_RULE: Partial<Record<(typeof ANSWERS)[number], string>> = {
  has_visit: "names the visit",
  not_yet: "says nothing of whether there is one",
  call_care: "says nothing of whether there is one",
  booked: "book_demo's alone",
  need_name: "book_demo's alone",
  moved: "names the visit",
  late: "names the visit",
  no_visit: "says so itself",
};
it("say first that no visit is seen, whichever answer of the free times has none", () => {
  const rule = visitRules("both", PERSON).find(({ toMove }) => toMove);
  expect(ANSWERS.filter((answer) => !rule?.answers.includes(answer))).toEqual(Object.keys(NOT_IN_THE_RULE));
  const own = visitRules("both", PERSON).find(({ answers }) => answers.includes("no_visit"));
  expect(own?.then).toMatch(
    /never that they have none, and ask if they want a demo\. Use free_times only if they do\. Else, offer/,
  );
});

/** What the words of each answer have in them, and what they never have. */
const SAYS: Record<(typeof ANSWERS)[number], readonly [has: RegExp, never?: RegExp]> = {
  times: [/^free times for a demo\. Offer them|^they have that visit to come\. Say when it is/],
  not_free: [/is not free\. Offer the ones you are given/],
  no_times: [/^there is none in the next two weeks\. Say so, and offer/, /visit/],
  need_pincode: [/^ask for their pincode, then ask again/, /name/],
  not_served: [/do not come to their area yet\. Say so, that maneman\.in is where to ask/, /ask for/],
  has_visit: [/^they have a visit to come, at the time in "visit"/],
  not_yet: [/ask once more|neither done nor failed.* do not say that no message will come/],
  call_care: [/^never say it failed or was done, and offer/],
  booked: [/^it is done\. Say the day and the time in "visit"/],
  need_name: [/^ask for their first name, then ask again/, /pincode/],
  moved: [/^it is done\. Say the day and the time in "visit"/],
  late: [/has a charge, so nothing was moved\..* never how much, and offer/],
  no_visit: [/^you cannot see a visit of theirs to come\. Say only that/],
};
it.each(KINDS)("say of each answer what it means, for %s", (kind) => {
  for (const { answers, toMove, then } of visitRules(kind, PERSON))
    for (const answer of ANSWERS.filter((each) => !toMove && answers.includes(each))) {
      const [has, never] = SAYS[answer];
      expect(then, answer).toMatch(has);
      if (never) expect(then, answer).not.toMatch(never);
    }
  const offersMove = visitRules(kind, PERSON).find(({ answers }) => answers.includes("has_visit"))?.then;
  expect(offersMove?.endsWith("Else offer to move it."), kind).toBe(kind !== "demo");
});
