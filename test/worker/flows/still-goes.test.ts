// A message ops wrote in the place of each of the code's timed ones, and what it is about changed after it was queued
// (src/domain/flows/still-goes.ts): ops' is sent only where the code's is, and each row where the code's alone goes says
// so. Both go through the flow's own pass and the sender. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE, REVIEW } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { OWN_PATCH_CARE, OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { clawBack, grantCredits } from "../../../src/domain/money/credits.ts";
import { ENGINE, type FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { aConsent, aHairProfile, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { passOf } from "./timed-pass.ts";

const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 6 pm in India on Monday 21 September 2026, when every message but the one two hours before a demo is written. */
const EVENING = new Date("2026-09-21T12:30:00.000Z");
const after = (ms: number, from = EVENING) => new Date(from.getTime() + ms).toISOString();

const run = (sql: string, ...values: (string | number | null)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

/** What a row is about: a client who had it, and a time to do it at. */
type Change = (person: string, at: string) => Promise<unknown>;

const visit = (person: string, start: string, row: object = {}) =>
  aVisit({ id: `${person}-visit`, person_id: person, status: "scheduled", window_start: start, ...row });
const done = (type: string, daysAgo: number, row: object = {}) => {
  // Four hours before the evening on its own day.
  const start = after(-daysAgo * DAY - 4 * HOUR);
  return (person: string) => visit(person, start, { type, status: "completed", synced_at: start, ...row });
};
const visitAs = (status: string): Change => {
  return (person) => run("UPDATE appointments SET status = ?2 WHERE id = ?1", `${person}-visit`, status);
};
/** Moved by so much, with the row a move leaves. */
const moved = (ms: number): Change => {
  return async (person, at) => {
    const id = `${person}-visit`;
    const was = await env.DB.prepare("SELECT window_start FROM appointments WHERE id = ?1").bind(id).first<string>();
    const start = (was as unknown as { window_start: string }).window_start;
    const now = after(ms, new Date(start));
    await run(
      `INSERT INTO dispatch_moves (id, appointment_id, was_start, now_start, reason, actor, created_at, updated_at)
       VALUES (?1, ?1, ?2, ?3, 'client_asked', 'asha@team.test', ?4, ?4)`,
      ...[id, start, now, at],
    );
    await run("UPDATE appointments SET window_start = ?2 WHERE id = ?1", id, now);
  };
};
/** Moved within its day, and looked at again by its flow, which begins a run for the new time and writes no second one. */
const movedAndSeen: Change = async (person, at) => {
  await moved(HOUR)(person, at);
  expect(await pass(EVENING_BEFORE, new Date(at))).toEqual([]);
  const runs = await env.DB.prepare("SELECT outcome FROM flow_runs WHERE person_id = ?1 ORDER BY counted_from")
    .bind(person)
    .all();
  expect(runs.results).toEqual([{ outcome: "superseded" }, { outcome: null }]);
};
const booked = (type: string): Change => {
  return (person) => aVisit({ person_id: person, type, status: "scheduled", window_start: after(10 * DAY) });
};
const lost: Change = (person, at) =>
  run(
    `INSERT INTO visit_outcomes (id, appointment_id, outcome, lost_reason, started_at, ended_at, duration_minutes, updated_at)
     VALUES (?1, ?1, 'done', 'price', ?2, ?2, 90, ?2)`,
    ...[`${person}-visit`, at],
  );
/** The two questions a reminder may ask, answered. */
const answered = (person: string) => aHairProfile(person, { norwood_stage: "IV", remedies: '["minoxidil"]' });
const lostPerson: Change = (person, at) =>
  run("INSERT INTO person_attribution (person_id, lost_reason, updated_at) VALUES (?1, 'price', ?2)", person, at);

const credits = (endsInDays: number) => (person: string) =>
  grantCredits(env.DB, {
    ...{ personId: person, visits: 1, source: "ops", sourceId: person },
    now: new Date(after(-200 * DAY)),
    // The last instant of its day in India.
    expiresAt: new Date(Date.parse(after(endsInDays * DAY + 6 * HOUR)) - 1),
  }).run();
/** The days before free visits run out that ops remind of them, set anew. */
const remindedOn = (first: number, last: number): Change => {
  return (_person, at) =>
    run(
      "INSERT OR REPLACE INTO ops_settings (name, value, set_by, set_at) VALUES ('credit_reminder_days', ?1, 'ops', ?2)",
      ...[JSON.stringify({ first, last }), at],
    );
};
const creditsUsed: Change = (person, at) => clawBack(env.DB, "ops", person, new Date(at));

const welcomed = (daysAgo: number) => async (person: string) => {
  const at = after(-daysAgo * DAY - 4 * HOUR);
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES (?1, ?2, ?3, 'own_patch_welcome', 'person', ?3, 'sent', ?2)`,
    ...[`${person}-welcome`, at, person],
  );
  await run(
    "INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES (?1, ?1, 'mono', ?2)",
    ...[person, at],
  );
};

type Goes = "both go" | "neither goes" | "the code's alone goes";
/** What changed five minutes after the message was written, and how long after it was written it is sent. */
type Case = readonly [what: string, goes: Goes, change?: Change | null, sentAfter?: number];

interface Step {
  readonly flow: string;
  readonly step: string;
  readonly template: string;
  readonly source: Source;
  readonly isPromotional?: true;
  /** When it is written; the evening without one. */
  readonly at?: Date;
  readonly given: (person: string) => Promise<unknown>;
  readonly cases: readonly Case[];
}

const TOMORROW_NOON = after(18 * HOUR);
const NOTHING: Case = ["nothing changed", "both go"];
/** What may come of a visit still ahead. */
const AHEAD: readonly Case[] = [
  NOTHING,
  ["the visit moved an hour on", "both go", moved(HOUR)],
  ["the visit moved a week on", "neither goes", moved(7 * DAY)],
  ["the visit was cancelled", "neither goes", visitAs("cancelled")],
  ["the technician began it", "neither goes", visitAs("in_progress")],
  ["it was done", "neither goes", visitAs("completed")],
  ["the client did not come", "neither goes", visitAs("terminated")],
];
/** What may come of a demo done, for a message on one day after it. */
const TO_BOOK: readonly Case[] = [
  NOTHING,
  ["the fit was booked", "neither goes", booked("first_fit")],
  ["the client was lost", "the code's alone goes", lost],
  ["the day passed", "the code's alone goes", null, DAY],
];
const NEXT_DAY: Case = ["the day passed", "the code's alone goes", null, DAY];
const THREE_DAYS: Case = ["three days passed", "the code's alone goes", null, 3 * DAY];

const STEPS: readonly Step[] = [
  {
    ...{ flow: "day", step: "reminder", template: "visit_reminder_v1", source: EVENING_BEFORE },
    given: async (person) => {
      await answered(person);
      await visit(person, TOMORROW_NOON, { type: "consultation" });
    },
    cases: [
      ...AHEAD,
      ["the visit moved an hour on, and its flow had begun again", "both go", movedAndSeen],
      ["the visit moved to tonight", "neither goes", moved(-15 * HOUR)],
      ["it was the visit's morning", "neither goes", null, 15 * HOUR],
    ],
  },
  {
    ...{ flow: "day", step: "reminder_questions", template: "visit_reminder_questions_v1", source: EVENING_BEFORE },
    given: (person) => visit(person, TOMORROW_NOON, { type: "service" }),
    cases: [...AHEAD, ["the questions were answered", "the code's alone goes", answered]],
  },
  {
    ...{ flow: "day", step: "own_patch_reminder", template: "own_patch_reminder_v1", source: EVENING_BEFORE },
    given: (person) => visit(person, TOMORROW_NOON, { type: "service", tier: "own_patch" }),
    cases: AHEAD,
  },
  {
    ...{ flow: "day", step: "soon", template: "consultation_soon_v1", source: TWO_HOURS_BEFORE },
    // Ten in the morning, for a demo at noon.
    at: new Date("2026-09-22T04:31:00.000Z"),
    given: (person) => visit(person, TOMORROW_NOON, { type: "consultation" }),
    cases: [
      ...AHEAD.filter(([what]) => what !== "the visit moved an hour on"),
      ["the visit moved an hour on", "neither goes", moved(HOUR)],
      ["the visit moved to that evening", "neither goes", moved(5 * HOUR)],
      ["the visit's time had come", "neither goes", null, 2 * HOUR],
    ],
  },
  {
    ...{ flow: "after", step: "follow_up", template: "consultation_follow_up_v3", source: AFTER_DEMO },
    given: done("consultation", 0),
    cases: [
      NOTHING,
      ["the fit was booked", "the code's alone goes", booked("first_fit")],
      ["the demo was not one after all", "the code's alone goes", visitAs("cancelled")],
      THREE_DAYS,
    ],
  },
  {
    ...{ flow: "after", step: "nudge", template: "fit_nudge_v1", source: FIT_NUDGES, isPromotional: true },
    given: done("consultation", 2),
    cases: TO_BOOK,
  },
  {
    ...{ flow: "after", step: "last_nudge", template: "fit_last_nudge_v1", source: FIT_NUDGES, isPromotional: true },
    given: done("consultation", 7),
    cases: TO_BOOK,
  },
  {
    ...{ flow: "fit", step: "aftercare", template: "fit_aftercare_v4", source: AFTER_FIT },
    given: done("first_fit", 0),
    cases: [NOTHING, THREE_DAYS],
  },
  {
    ...{ flow: "fit", step: "first_check_in", template: "first_check_in_v1", source: AFTER_FIT },
    given: done("first_fit", 2),
    cases: [NOTHING, NEXT_DAY],
  },
  {
    ...{ flow: "fit", step: "review", template: "review_request_v1", source: REVIEW, isPromotional: true },
    given: done("first_fit", 7),
    cases: [NOTHING, NEXT_DAY],
  },
  {
    ...{ flow: "fit", step: "second_check_in", template: "second_check_in_v3", source: AFTER_FIT },
    given: done("first_fit", 21),
    cases: [NOTHING, NEXT_DAY],
  },
  {
    ...{ flow: "service", step: "invite", template: "referral_nudge_v1", source: INVITE, isPromotional: true },
    given: async (person) => {
      const start = after(-40 * DAY);
      await aVisit({ person_id: person, type: "service", status: "completed", window_start: start });
      await done("service", 0)(person);
    },
    cases: [NOTHING, THREE_DAYS],
  },
  {
    ...{ flow: "next", step: "due_reminder", template: "next_visit_due_v1", source: NEXT_SERVICE },
    given: done("service", 25),
    cases: [
      NOTHING,
      ["the next was booked", "neither goes", booked("service")],
      ["the service fell due and passed", "the code's alone goes", null, 8 * DAY],
      ["the client came to be at risk", "the code's alone goes", null, 13 * DAY],
    ],
  },
  {
    ...{ flow: "next", step: "overdue_reminder", template: "next_visit_overdue_v1", source: NEXT_SERVICE },
    given: done("service", 32),
    cases: [
      NOTHING,
      ["the next was booked", "neither goes", booked("service")],
      ["the client came to be at risk", "the code's alone goes", null, 7 * DAY],
    ],
  },
  {
    ...{ flow: "credits", step: "first", template: "credits_expiring_v2", source: CREDITS_ENDING },
    given: credits(30),
    cases: [
      NOTHING,
      ["the visits were used", "neither goes", creditsUsed],
      ["the last week came", "the code's alone goes", null, 24 * DAY],
      ["the day of the last reminder changed", "both go", remindedOn(30, 5)],
      ["its own day came to be later", "the code's alone goes", remindedOn(20, 7)],
    ],
  },
  {
    ...{ flow: "credits", step: "last", template: "credits_expiring_v2", source: CREDITS_ENDING },
    given: credits(7),
    cases: [
      NOTHING,
      ["the visits were used", "neither goes", creditsUsed],
      ["the visits ended", "neither goes", null, 8 * DAY],
      ["the day of the first reminder changed", "both go", remindedOn(40, 7)],
    ],
  },
  {
    ...{ flow: "own", step: "care", template: "own_patch_care_v1", source: OWN_PATCH_CARE },
    given: done("service", 0, { tier: "own_patch" }),
    // Its words say "today", so the code's own goes on that day alone too.
    cases: [NOTHING, ["three days passed", "neither goes", null, 3 * DAY]],
  },
  {
    ...{ flow: "own", step: "nudge", template: "own_patch_nudge_v1", source: OWN_PATCH_NUDGE, isPromotional: true },
    given: welcomed(3),
    cases: [
      NOTHING,
      ["a visit was booked", "neither goes", booked("service")],
      ["the client was lost", "the code's alone goes", lostPerson],
      NEXT_DAY,
    ],
  },
];

/** A new client who agrees to every message, with what the step is about. */
async function client(id: string, mobile: string, { given }: Step): Promise<string> {
  await aPerson({ id, mobile_e164: mobile });
  const long = after(-300 * DAY);
  await aConsent(id, { created_at: long });
  await aConsent(id, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1", created_at: long });
  await given(id);
  return id;
}

/** A message ops wrote, its words passed by WhatsApp. */
async function passed(isPromotional = false) {
  const words = {
    en: { text: "Hi {{1}}, a line from the team at Mane Man.", labels: [] },
    hi: { text: "नमस्ते {{1}}, मैन मैन की टीम से एक संदेश।", labels: [] },
  };
  const id = await added(isPromotional ? promotional() : { ...promotional(), kind: "visit", words });
  await run("UPDATE message_wordings SET name = 'words_w1' WHERE message = ?1", id);
  await passAll(id);
  return id;
}

/** Puts a message of ops' own in the place of the code's, in a new version of its flow. */
async function putOwn({ flow, step, template, isPromotional }: Step): Promise<void> {
  const id = await passed(isPromotional);
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT flow_id, version + 1, live_at, ?1, replace(definition, ?3, ?4)
     FROM flow_versions WHERE flow_id = ?2 ORDER BY version DESC LIMIT 1`,
    ...[ENGINE, flow, `"${template}"`, `"${id}"`],
  );
  const named = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM flow_versions, json_each(definition, '$.steps') s WHERE s.value ->> '$.id' = ?1 AND s.value ->> '$.template' = ?2",
  )
    .bind(step, id)
    .first("n");
  expect(named).toBe(1);
}

/** Whether what the pass wrote for a client is sent, and why not. */
async function sent(id: string, at: Date): Promise<{ readonly goes: boolean; readonly why: string | null }> {
  const deps = fakeDependencies({
    now: () => at,
    messaging: {
      send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" }),
      connection: () => Promise.resolve({ open: true }),
    },
  });
  const kind = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE id = ?1").bind(id).first<string>("kind");
  // The code's goes by the bridge, which waits for no approval of WhatsApp's.
  const messaging = kind === "flow_message" ? { msg91: MSG91 } : {};
  await sendMessage({ db: env.DB, config: config(messaging), deps, log, messageId: id });
  const row = await env.DB.prepare("SELECT state, last_error AS why FROM outbound_messages WHERE id = ?1")
    .bind(id)
    .first<{ state: string; why: string | null }>();
  return { goes: row?.state === "sent", why: row?.why ?? null };
}

const pass = (source: Source, at: Date) =>
  passOf([source], at, { hours: 18, held: { awaiting: new Set(), reviewLink: "https://g.page/r/test/review" } });

/** The message written for a client by one pass, which is their only one, and of the step asked for. */
async function written({ source, step, at = EVENING }: Step): Promise<string> {
  const ids = await pass(source, at);
  const steps = await env.DB.prepare(
    "SELECT flow_step FROM outbound_messages WHERE id IN (SELECT value FROM json_each(?1))",
  )
    .bind(JSON.stringify(ids))
    .all<{ flow_step: string }>();
  expect(steps.results).toEqual([{ flow_step: step }]);
  return ids[0] ?? "";
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
});

const NAMED: Readonly<Record<Goes, readonly [codes: boolean, ops: boolean]>> = {
  "both go": [true, true],
  "neither goes": [false, false],
  "the code's alone goes": [true, false],
};

describe.each(STEPS.map((step) => [`${step.flow}: ${step.step}`, step] as const))("%s", (_name, step) => {
  const cases = step.cases.map(
    ([what, goes, change = null, sentAfter = 10 * MINUTE]) => [what, goes, { change, sentAfter }] as const,
  );
  it.each(cases)("%s: %s", async (_what, goes, { change, sentAfter }) => {
    const wrote = step.at ?? EVENING;
    const answers = [];
    for (const [id, mobile] of [
      ["rohit", "+919810000001"],
      ["kabir", "+919810000002"],
    ] as const) {
      if (id === "kabir") await putOwn(step);
      const person = await client(id, mobile, step);
      const message = await written(step);
      await change?.(person, after(5 * MINUTE, wrote));
      answers.push(await sent(message, new Date(after(sentAfter, wrote))));
    }
    expect(
      answers.map((each) => each.goes),
      JSON.stringify(answers),
    ).toEqual(NAMED[goes]);
  });
});

describe("ops' message on the path of a lost client", () => {
  const LOST: Step = {
    ...{ flow: "after", step: "lost_word", template: "", cases: [] },
    source: { ...FIT_NUDGES, waits: [...FIT_NUDGES.waits, "lost_wait"] },
    given: async (person) => {
      await done("consultation", 2)(person);
      await lost(person, after(-DAY));
    },
  };
  /** The path's wait two days long, and the message after it. */
  async function putOnLost(): Promise<void> {
    const id = await passed();
    const row = await env.DB.prepare(
      "SELECT version, live_at, definition FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 1",
    ).first<{ version: number; live_at: string; definition: string }>();
    const definition = JSON.parse(row?.definition ?? "") as { steps: { id: string }[] };
    const steps = [
      ...definition.steps.filter((step) => step.id !== "lost_wait"),
      { id: "lost_wait", kind: "wait", until: { after: "visit", by: { days: 2 } }, next: "lost_word" },
      {
        ...{ id: "lost_word", kind: "message", template: id },
        ...{ goes: "from_reminder_hour", late: "same_day", next: "end" },
      },
    ];
    await run(
      "INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('after', ?1, ?2, ?3, ?4)",
      ...[(row?.version ?? 0) + 1, row?.live_at ?? "", ENGINE, JSON.stringify({ ...definition, steps })],
    );
  }
  const putRight: Change = (person) =>
    run("UPDATE visit_outcomes SET lost_reason = NULL WHERE appointment_id = ?1", `${person}-visit`);

  it.each([
    ["goes while they are lost", null, { goes: true, why: null }],
    ["does not go once they are put right", putRight, { goes: false, why: "its step would not go now" }],
  ] as const)("%s", async (_what, change, answer) => {
    await putOnLost();
    const person = await client("kabir", "+919810000002", LOST);
    const message = await written(LOST);
    await change?.(person, after(5 * MINUTE));
    expect(await sent(message, new Date(after(10 * MINUTE)))).toEqual(answer);
  });
});

it("ops' message after a wait made longer than the flow kept its runs goes", async () => {
  const LAST: Step = {
    ...{ flow: "after", step: "last_nudge", template: "fit_last_nudge_v1", source: FIT_NUDGES, cases: [] },
    given: done("consultation", 12),
  };
  await putOwn(LAST);
  await run(
    `UPDATE flow_versions SET definition = replace(definition, '"days":7', '"days":12') WHERE flow_id = 'after'`,
  );
  await client("kabir", "+919810000002", LAST);
  expect(await sent(await written(LAST), new Date(after(10 * MINUTE)))).toEqual({ goes: true, why: null });
});

describe("ops' message the evening before a visit, where ops took what asks of a reminder that day off the flow", () => {
  const PLAIN: Step = {
    ...{ flow: "day", step: "reminder", template: "visit_reminder_v1", source: EVENING_BEFORE, cases: [] },
    given: (person) => visit(person, TOMORROW_NOON, { type: "service" }),
  };
  /** The day's newest version with its steps changed. */
  async function change(edit: (step: FlowStep) => FlowStep): Promise<void> {
    const newest = "flow_id = 'day' AND version = (SELECT MAX(version) FROM flow_versions WHERE flow_id = 'day')";
    const text = await env.DB.prepare(`SELECT definition FROM flow_versions WHERE ${newest}`).first("definition");
    const flow = JSON.parse(String(text)) as FlowDefinition;
    const changed = JSON.stringify({ ...flow, steps: flow.steps.map(edit) });
    await run(`UPDATE flow_versions SET definition = ?1 WHERE ${newest}`, changed);
  }
  const unasked = (step: FlowStep): FlowStep =>
    step.id === "which_reminder" && step.kind === "branch" ? { ...step, paths: step.paths.slice(1) } : step;
  const movedOn = () => moved(3 * HOUR)("kabir", after(5 * MINUTE));
  const passAfter = (minutes: number) => pass(EVENING_BEFORE, new Date(after(minutes * MINUTE)));

  it("does not go again for a visit moved within its day", async () => {
    await putOwn(PLAIN);
    await change(unasked);
    await client("kabir", "+919810000002", PLAIN);
    await answered("kabir");
    await written(PLAIN);
    await movedOn();
    expect([await passAfter(15), await passAfter(30)]).toEqual([[], []]);
  });

  it("does not go after the code's own on another path, for a visit moved within its day", async () => {
    await putOwn(PLAIN);
    await change(unasked);
    await client("kabir", "+919810000002", PLAIN);
    await written({ ...PLAIN, step: "reminder_questions" });
    await answered("kabir");
    await movedOn();
    expect([await passAfter(15), await passAfter(30)]).toEqual([[], []]);
  });

  it("goes beside the code's own where it follows that, and neither goes again for a visit moved", async () => {
    await putOwn({ ...PLAIN, step: "own_patch_reminder", template: "own_patch_reminder_v1" });
    await change((step) =>
      step.id === "reminder" && step.kind === "message" ? { ...step, next: "own_patch_reminder" } : unasked(step),
    );
    await client("kabir", "+919810000002", PLAIN);
    await answered("kabir");
    const went = [...(await passAfter(0)), ...(await passAfter(15)), ...(await passAfter(30))];
    expect(went).toHaveLength(2);
    await movedOn();
    expect([await passAfter(45), await passAfter(60), await passAfter(75)]).toEqual([[], [], []]);
  });
});
