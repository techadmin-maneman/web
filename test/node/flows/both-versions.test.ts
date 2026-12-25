// The same clients taken through both versions of each flow that holds a place, hour by hour, with the same changes at the
// same times: the messages are the same, at the same hour (docs/decisions/0440-flows-move-by-events.md). The version that
// holds a place is told of each change as it may be in life: at once, late, twice, or never.

import { describe, expect, it } from "vitest";

import type { Source } from "../../../src/domain/flows/pass.ts";
import { TIMED_KINDS } from "../../../src/policy/timed-messages.ts";
import { figuresOf } from "../../../src/domain/flows/timed.ts";
import { settle, type Place } from "../../../src/policy/flow-place.ts";
import { walk, type Action, type Clock, type FlowFact, type RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { PERSON_LIMITS } from "../../../src/policy/person-limits.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../../src/policy/job-visibility.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { databaseThrough } from "../database/migrations.ts";

const HOUR = 3_600_000;
const INDIA_AHEAD = 5.5 * HOUR;
const EVENING = 18;
const db = databaseThrough();

function versionOf(flow: string, version: number): FlowDefinition {
  const row = db.prepare("SELECT definition FROM flow_versions WHERE flow_id = ? AND version = ?").get(flow, version);
  return FlowDefinition.parse(JSON.parse(String(row?.definition)));
}

/** The settings as they come. */
const valueOf = figuresOf({
  checkInDays: { first: 2, second: 21 },
  creditReminderDays: { first: 30, last: 7 },
  nextVisitDays: NEXT_VISIT_DAYS,
  ownPatchNudgeDays: 3,
  personLimits: PERSON_LIMITS,
  promotionTimes: PROMOTION_TIMES,
  reminderHour: DAY_BEFORE_REMINDER_HOUR,
});

/** Numbers below `under`, the same each time for a seed. */
function numbersFrom(seed: number): (under: number) => number {
  let state = seed * 2_654_435_761 + 1;
  return (under) => {
    state = (Math.imul(state ^ (state >>> 15), 2_246_822_519) + 0x9e3779b9) | 0;
    return ((state ^ (state >>> 13)) >>> 0) % under;
  };
}

/** What is true of a client, by the hour from the start of their run. */
interface Client {
  readonly event: RunNow["event"];
  readonly start: number;
  readonly hours: number;
  readonly moments: RunNow["moments"];
  readonly since: Date | null;
  readonly done: RunNow["done"];
  readonly from?: string;
  /** As its source has it (src/domain/flows/pass.ts). */
  readonly gone: Source["gone"];
  readonly facts: (at: number) => ReadonlySet<FlowFact>;
}

/** A change that is true from one hour, and may be put back at a later one, more than once. */
type Turns = readonly number[];
const isOn = (turns: Turns, hour: number): boolean => turns.filter((turn) => turn <= hour).length % 2 === 1;

const agreedAlways = (random: (under: number) => number): Turns => (random(3) === 0 ? [] : [-1]);

interface Told {
  /** The hours at which the client is looked at because something was told, whatever is true by then. */
  readonly looks: ReadonlySet<number>;
}

/** Some of the changes told at once, some hours later, some twice, some never. */
function toldOf(changes: readonly number[], random: (under: number) => number): Told {
  const looks = changes.flatMap((hour) => {
    const late = hour + random(30);
    return [[hour], [late], [hour, hour, late], []][random(4)] ?? [];
  });
  return { looks: new Set(looks) };
}

/** What went, as the text and the hour. */
type Went = readonly string[];

/** Messages under the launches' consent: what is written without it is told to nobody (`WHATSAPP_ONLY`). */
const UNDER_LAUNCHES = new Set<string>([
  "fit_nudge_v1",
  "fit_last_nudge_v1",
  "review_request_v1",
  "referral_nudge_v1",
  "own_patch_nudge_v1",
]);

function sentBy(flow: FlowDefinition, client: Client, told: Told): Went {
  const { falls } = flow;
  const done = new Map(client.done);
  const lastSent = new Map<string, Date>();
  const went: string[] = [];
  let place: Place = { step: client.from ?? null, left: null };
  let ended = false;
  const isOver = () => ended;
  const kindOf = (id: string) => {
    const step = flow.steps.find((each) => each.id === id);
    return step?.kind === "message" ? (TIMED_KINDS as Readonly<Record<string, string>>)[step.template] : undefined;
  };
  const runAt = (hour: number): RunNow => ({
    event: client.event,
    moments: client.moments,
    since: client.since,
    facts: client.facts(hour),
    done,
    waiting: new Set(),
    answers: new Map(),
    sentAt: (step) => lastSent.get(kindOf(step) ?? "") ?? null,
    gone: (step, came) => {
      const last = lastSent.get(kindOf(step) ?? "");
      if (kindOf(step) === "review_request" && client.facts(hour).has("review_asked")) return true;
      return last !== undefined && (client.gone === "ever" || (client.gone === "since" && last >= came));
    },
  });
  const look = (hour: number, at: Clock): readonly Action[] => {
    if (falls === undefined) {
      const { open, ended: end } = walk(flow, runAt(hour), at, client.from);
      ended = end !== null;
      return open.map(({ step }) => step);
    }
    const { step, left, open, ended: end } = settle({ ...flow, falls }, runAt(hour), place, at);
    place = { step, left };
    ended = end !== null;
    return open === null ? [] : [open.step];
  };
  for (let hour = 0; hour < client.hours && !isOver(); hour += 1) {
    const now = new Date(client.start + hour * HOUR);
    const at: Clock = { now, valueOf };
    if (falls !== undefined && told.looks.has(hour)) look(hour, at);
    // Three minutes later the hour's messages go.
    const later: Clock = { now: new Date(now.getTime() + 3 * 60_000), valueOf };
    if (isOver()) break;
    const isEvening = new Date(later.now.getTime() + INDIA_AHEAD).getUTCHours() >= EVENING;
    for (const step of look(hour, later)) {
      if (step.goes !== "any_time" && !isEvening) continue;
      const template = step.template ?? "";
      const agreed = !UNDER_LAUNCHES.has(template) || client.facts(hour).has("agreed_to_launches");
      done.set(step.id, { result: agreed ? "sent" : "not_sent", at: later.now });
      lastSent.set(kindOf(step.id) ?? "", later.now);
      if (agreed) went.push(`${template} ${later.now.toISOString()}`);
    }
    look(hour, later);
  }
  return went;
}

const CAME = Date.parse("2026-03-03T00:30:00.000Z");
const demoOrFit = (random: (under: number) => number) => CAME + random(14) * HOUR;

/** Up to four turns within `hours`. */
const someTurns = (random: (under: number) => number, hours: number): Turns =>
  Array.from({ length: random(5) }, () => random(hours)).toSorted((a, b) => a - b);

type Facts = Readonly<Partial<Record<FlowFact, Turns>>>;
interface Drawn {
  readonly client: Client;
  readonly changes: readonly number[];
}

function drawn(client: Omit<Client, "facts">, facts: Facts, more?: (hour: number) => readonly FlowFact[]): Drawn {
  const each = Object.entries(facts) as [FlowFact, Turns][];
  return {
    client: {
      ...client,
      facts: (hour) =>
        new Set([...each.flatMap(([fact, turns]) => (isOn(turns, hour) ? [fact] : [])), ...(more?.(hour) ?? [])]),
    },
    changes: each.flatMap(([, turns]) => turns.filter((turn) => turn >= 0)),
  };
}

type Draw = (random: (under: number) => number, agreed: Turns) => Drawn;
const NOTHING_DONE: RunNow["done"] = new Map();

const FLOWS: Readonly<Record<string, Draw>> = {
  after: (random, agreed) => {
    const visit = demoOrFit(random);
    const hours = 24 * 10;
    const booked = someTurns(random, hours);
    // Marked once and welcomed as they are, and marked still: the two apart are drawn below.
    const own = random(3) === 0 ? someTurns(random, hours).slice(0, 1) : [];
    return drawn(
      {
        event: "demo_done",
        start: visit,
        hours,
        moments: { visit: new Date(visit) },
        since: null,
        done: NOTHING_DONE,
        gone: "ever",
      },
      {
        agreed_to_launches: agreed,
        demo_lost: random(2) === 0 ? someTurns(random, hours) : [],
        own_patch: own,
        own_patch_welcomed: own,
        on_order: random(3) === 0 ? someTurns(random, hours) : [],
        fit_booked: booked,
        fit_was_booked: booked.slice(0, 1),
      },
    );
  },
  fit: (random, agreed) => {
    const visit = demoOrFit(random);
    const hours = 24 * 24;
    return drawn(
      {
        event: "fit_done",
        start: visit,
        hours,
        moments: { visit: new Date(visit) },
        since: null,
        done: NOTHING_DONE,
        gone: "ever",
      },
      {
        agreed_to_launches: agreed,
        replacement: random(3) === 0 ? [-1] : [],
        review_asked: random(4) === 0 ? [random(hours)] : [],
      },
    );
  },
  service: (random, agreed) => {
    const visit = demoOrFit(random);
    return drawn(
      {
        event: "service_done",
        start: visit,
        hours: 72,
        moments: { visit: new Date(visit) },
        since: null,
        done: NOTHING_DONE,
        gone: "ever",
      },
      { agreed_to_launches: agreed },
    );
  },
  credits: (random) => {
    const days = random(50) + 1;
    const start = CAME + random(24) * HOUR;
    const end = new Date(start + days * 24 * HOUR + random(24) * HOUR);
    const hours = Math.floor((end.getTime() - start) / HOUR);
    return drawn(
      {
        event: "credits_ending",
        start,
        hours,
        moments: { credits_end: end },
        since: new Date(start),
        done: NOTHING_DONE,
        gone: "since",
      },
      { credits_used: someTurns(random, hours) },
    );
  },
  next: (random) => {
    const start = Date.parse("2026-03-02T18:30:00.000Z");
    const due = start + random(12) * 24 * HOUR;
    const hours = 24 * 24;
    return drawn(
      {
        event: "service_due",
        start,
        hours,
        moments: { service_due: new Date(due) },
        since: null,
        done: NOTHING_DONE,
        gone: "ever",
      },
      { booked_since: someTurns(random, hours) },
      (hour) => (start + hour * HOUR >= due + 24 * HOUR ? ["service_overdue"] : []),
    );
  },
  own: (random, agreed) => {
    const start = CAME + random(24) * HOUR;
    const hours = 24 * 6;
    const welcomed = { result: random(5) === 0 ? "not_sent" : "sent", at: new Date(start) };
    return drawn(
      {
        event: "own_patch_marked",
        start,
        hours,
        moments: { trigger: new Date(start) },
        since: null,
        done: new Map([["welcome", welcomed]]),
        from: "welcome",
        gone: "ever",
      },
      {
        agreed_to_launches: agreed,
        own_patch: [-1, ...(random(3) === 0 ? someTurns(random, hours) : [])],
        person_lost: random(3) === 0 ? someTurns(random, hours) : [],
        visit_booked_or_own_service_done: random(2) === 0 ? someTurns(random, hours) : [],
      },
    );
  },
  day: (random) => {
    const start = CAME + random(24) * HOUR;
    const hours = random(24 * 4) + 1;
    const visit = new Date(start + hours * HOUR + random(4) * 15 * 60_000);
    return drawn(
      {
        event: "visit_booked",
        start,
        hours,
        moments: { visit },
        since: new Date(start),
        done: NOTHING_DONE,
        gone: "never",
      },
      {
        demo: random(2) === 0 ? [-1] : [],
        own_patch_service: random(4) === 0 ? [-1] : [],
        questions_left: random(2) === 0 ? [-1, random(hours)] : [],
        // One called off stays so.
        visit_cancelled: random(3) === 0 ? [random(hours)] : [],
      },
    );
  },
};

const CLIENTS = 60;
const seeds = Array.from({ length: CLIENTS }, (_, index) => index + 1);

/** Each client whose messages are not as `isRight` says, with what each version sent. */
function wrongOf(
  flow: string,
  agreedOf: typeof agreedAlways,
  isRight: (before: Went, now: Went) => boolean,
  now = versionOf(flow, 2),
) {
  const before = versionOf(flow, 1);
  let sent = 0;
  const wrong = seeds.flatMap((seed) => {
    const random = numbersFrom(seed);
    const agreed = agreedOf(random);
    const { client, changes } = FLOWS[flow]?.(random, agreed) ?? expect.fail(flow);
    const told = toldOf([...changes, ...agreed.filter((hour) => hour >= 0)], random);
    const was = sentBy(before, client, told);
    const is = sentBy(now, client, told);
    sent += is.length;
    return isRight(was, is) ? [] : [{ seed, was, is }];
  });
  return { sent, wrong: wrong.slice(0, 3) };
}

const isSame = (before: Went, now: Went): boolean => JSON.stringify(before) === JSON.stringify(now);

describe("both versions of a flow", () => {
  it.each(Object.keys(FLOWS))("send the same clients the same messages at the same hour: %s", (flow) => {
    const { sent, wrong } = wrongOf(flow, agreedAlways, isSame);
    expect(wrong).toEqual([]);
    expect(sent).toBeGreaterThan(CLIENTS / 5);
  });

  it("are told apart by it where a path loses its way back", () => {
    const { steps, ...rest } = versionOf("after", 2);
    const without = steps.map((step) =>
      step.kind === "branch" ? { ...step, paths: step.paths.map(({ falls: _, ...path }) => path) } : step,
    );
    expect(wrongOf("after", agreedAlways, isSame, { ...rest, steps: without }).wrong).not.toEqual([]);
  });

  // The version before asks whether the welcome ever went, and this one whether they wear one of their own now.
  it("differ after a demo by whether they wear a patch of their own now, and by nothing else in it", () => {
    const asNow = (before: FlowDefinition) =>
      JSON.parse(JSON.stringify(before).replaceAll('"own_patch_welcomed"', '"own_patch"')) as FlowDefinition;
    const draw: Draw = (random) => {
      const visit = demoOrFit(random);
      const hours = 24 * 10;
      const own = someTurns(random, hours);
      const welcomed = random(2) === 0 ? own.slice(0, 1) : [];
      return drawn(
        {
          event: "demo_done",
          start: visit,
          hours,
          moments: { visit: new Date(visit) },
          since: null,
          done: NOTHING_DONE,
          gone: "ever",
        },
        { agreed_to_launches: [-1], own_patch: own, own_patch_welcomed: welcomed },
      );
    };
    const nudgesOf = (went: Went) => went.filter((each) => each.startsWith("fit_")).length;
    const each = seeds.map((seed) => {
      const random = numbersFrom(seed);
      const { client, changes } = draw(random, []);
      const told = toldOf(changes, random);
      const now = sentBy(versionOf("after", 2), client, told);
      expect(now).toEqual(sentBy(asNow(versionOf("after", 1)), client, told));
      return nudgesOf(now) - nudgesOf(sentBy(versionOf("after", 1), client, told));
    });
    // Never welcomed, and marked: no nudge now. Welcomed, and the mark taken back: nudged now.
    expect(each.some((more) => more < 0)).toBe(true);
    expect(each.some((more) => more > 0)).toBe(true);
  });

  // Version 1 let a message go without the consent and never looked again; one who agrees in time is sent it now.
  it.each(["after", "fit", "service", "own"])("differ only by one who agreed in time: %s", (flow) => {
    const agreedLate = (random: (under: number) => number): Turns => [random(24 * 9)];
    const isMore = (before: Went, now: Went) =>
      before.every((each) => now.includes(each)) &&
      now.every((each) => before.includes(each) || UNDER_LAUNCHES.has(each.split(" ")[0] ?? "")) &&
      new Set(now.map((each) => each.split(" ")[0])).size === now.length;
    expect(wrongOf(flow, agreedLate, isMore).wrong).toEqual([]);
  });
});
