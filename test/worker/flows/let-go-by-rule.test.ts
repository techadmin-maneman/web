// A message a call held, let go before or after each time its flow's step may name (src/domain/flows/still-goes.ts): it
// comes to what the same message, held by nothing, comes to at that moment. The flow is one ops made, whose runs no time
// closes. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { aCallTo, run } from "../calls/someone-to-call.ts";
import { aChat, aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { swept } from "../messages/messaging-fixtures.ts";
import { added, passAll } from "../messages/own-message-fixtures.ts";
import { config, log, PERSON, VISIT } from "../messages/visit-messages-fixtures.ts";

/** Noon in India on Monday 21 September 2026, when the message is written and a call holds it; minutes count from it. */
const NOON = new Date("2026-09-21T06:30:00.000Z");
const at = (minutes: number) => new Date(NOON.getTime() + minutes * 60_000);
const iso = (minutes: number) => at(minutes).toISOString();
const HOUR = 60;
const DAY = 24 * HOUR;
const LONG_AGO = iso(-20 * DAY);
/** Nine the next morning, as the hours for promotions open, and the first sweep after it. */
const OPENING = 21 * HOUR;
const NEXT_MORNING = OPENING + 6;
/** Let go at ten the next morning, held as the hours opened. */
const HELD_PAST = OPENING + HOUR;

const SENT = { state: "sent", why: null };
const TOO_LATE = { state: "skipped", why: "its step would not go now" };

interface Flow {
  /** The wait before the message, and when its visit starts. */
  readonly until: object;
  readonly visit: number;
  /** What the message's step names. */
  readonly step: object;
  /** The steps between that wait and it, and those after it. */
  readonly between?: Steps;
  /** Set where whoever is in it has one place, as in all that calls. */
  readonly falls?: readonly object[];
  readonly then?: Steps;
}
interface Rule extends Flow {
  /** What comes to be while it is held. */
  readonly meanwhile?: () => Promise<unknown>;
  /** What it comes to, by when it is let go. */
  readonly comesTo: readonly (readonly [what: string, letGo: number, comesTo: typeof SENT | typeof TOO_LATE])[];
}

type Steps = readonly { readonly id: string }[];
const beforeVisit = (by: object) => ({ before: "visit", by });
const afterVisit = (by: object) => ({ after: "visit", by });

/** Another message of the flow, after it. */
const OTHER = [
  {
    id: "other",
    ...{ kind: "message", template: "first_check_in_v1", goes: "any_time", late: "any", next: "end" },
  },
];

/** That one, gone ten minutes in unless it waits still, and written then or so many minutes in. */
const theOther = (state: "sent" | "queued", written = 10) =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at, sent_at,
       flow_run_id, flow_step) VALUES ('m2', ?1, ?2, 'first_check_in', 'appointment', ?3, ?4, ?1, IIF(?4 = 'sent', ?5, NULL),
       'r', 'other')`,
    ...[iso(written), PERSON, VISIT, state, iso(10)],
  );

const RULES: Readonly<Record<string, Rule>> = {
  "any time": {
    ...{ until: afterVisit({ hours: 1 }), visit: -90, step: { late: "any" } },
    comesTo: [
      ["that day", 30, SENT],
      ["the next morning", NEXT_MORNING, SENT],
      ["held past it", HELD_PAST, SENT],
    ],
  },
  "its day, after a visit": {
    ...{ until: afterVisit({ hours: 1 }), visit: -90, step: { late: "same_day" } },
    comesTo: [
      ["on it", 30, SENT],
      ["the next morning", NEXT_MORNING, TOO_LATE],
      ["held past it", HELD_PAST, TOO_LATE],
    ],
  },
  "its day, ahead of a visit": {
    ...{ until: beforeVisit({ days: 1 }), visit: 27 * HOUR, step: { late: "same_day" } },
    comesTo: [
      ["on it", 30, SENT],
      ["the next morning, the visit still ahead", NEXT_MORNING, TOO_LATE],
      ["held past it", HELD_PAST, TOO_LATE],
    ],
  },
  "so many hours, after a visit": {
    ...{ until: afterVisit({ hours: 1 }), visit: -90, step: { late: { hours: 2 } } },
    comesTo: [
      ["within them", 30, SENT],
      ["past them", 5 * HOUR, TOO_LATE],
      ["held past the morning", HELD_PAST, TOO_LATE],
    ],
  },
  "so many hours, ahead of a visit": {
    ...{ until: beforeVisit({ hours: 3 }), visit: 150, step: { late: { hours: 1 } } },
    comesTo: [
      ["within them", 15, SENT],
      ["past them, the visit still ahead", 120, TOO_LATE],
    ],
  },
  "until the visit": {
    ...{ until: beforeVisit({ hours: 3 }), visit: 150, step: { late: "until_moment" } },
    comesTo: [
      ["ahead of it", 120, SENT],
      ["its time come", 180, TOO_LATE],
    ],
  },
  "until the next wait": {
    ...{ until: beforeVisit({ hours: 3 }), visit: 150, step: { late: "until_next_wait" } },
    then: [{ id: "next", ...{ kind: "wait", until: beforeVisit({ hours: 1 }), next: "end" } }],
    comesTo: [
      ["ahead of it", 60, SENT],
      ["that wait come", 120, TOO_LATE],
    ],
  },
  "the wait before it": {
    ...{ until: beforeVisit({ hours: 3 }), visit: 150, step: { late: "any" } },
    meanwhile: () => run("UPDATE appointments SET window_start = ?1", iso(7 * HOUR)),
    comesTo: [
      ["its visit moved on, and the wait to come again", HOUR, TOO_LATE],
      ["its visit moved on, and the wait come again", 5 * HOUR, SENT],
    ],
  },
  "another that went within three hours": {
    ...{ until: afterVisit({ hours: 1 }), visit: -90 },
    step: { late: "any", unless: [{ sent: ["other"], within: { hours: 3 } }] },
    then: OTHER,
    meanwhile: () => theOther("sent"),
    comesTo: [
      ["within them", HOUR, TOO_LATE],
      ["past them", 5 * HOUR, SENT],
    ],
  },
  "another that went within three hours, written long before": {
    ...{ until: afterVisit({ hours: 1 }), visit: -90 },
    step: { late: "any", unless: [{ sent: ["other"], within: { hours: 3 } }] },
    then: OTHER,
    meanwhile: () => theOther("sent", -5 * HOUR),
    comesTo: [["within them", HOUR, TOO_LATE]],
  },
  "another within three hours, which was written and has not gone": {
    ...{ until: afterVisit({ hours: 1 }), visit: -90 },
    step: { late: "any", unless: [{ sent: ["other"], within: { hours: 3 } }] },
    then: OTHER,
    meanwhile: () => theOther("queued"),
    comesTo: [["within them", 12, SENT]],
  },
  "the reminder hour, which is not asked again": {
    ...{ until: beforeVisit({ days: 1 }), visit: 27 * HOUR, step: { goes: "from_reminder_hour", late: "same_day" } },
    comesTo: [
      ["ahead of it", 30, SENT],
      ["after it", 7 * HOUR, SENT],
      ["the next morning, its day gone", NEXT_MORNING, TOO_LATE],
    ],
  },
};

/** The message its step wrote at noon, for a run of a flow of ops' own. */
async function written({ until, visit, step, between = [], then = [], falls }: Flow): Promise<void> {
  const template = await added();
  await run("UPDATE message_wordings SET name = 'words_w1' WHERE message = ?1", template);
  await passAll(template);
  await aVisit({
    ...{ id: VISIT, person_id: PERSON, type: "service", technician_id: "t1", status: "scheduled" },
    ...{ window_start: iso(visit), first_seen_at: LONG_AGO },
  });
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES ('ours', 'Ours', 90, 1, 0, '{}', ?1, ?1)`,
    LONG_AGO,
  );
  const steps = [
    { id: "wait", kind: "wait", until, next: between[0]?.id ?? "say" },
    ...between,
    { id: "say", kind: "message", template, goes: "any_time", ...step, next: then[0]?.id ?? "end" },
    ...then,
    { id: "end", kind: "end", outcome: "done" },
  ];
  const starts = [{ event: "visit_booked", often: "every_time" }];
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition)
     VALUES ('ours', 1, ?1, ?1, ?2, ?3)`,
    ...[LONG_AGO, ENGINE, JSON.stringify({ starts, only_for: [], leaves: [], falls, steps })],
  );
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
       started_at) VALUES ('r', 'ours', 1, ?1, 'appointment', ?2, 'visit_booked', ?3, ?3, ?3)`,
    ...[PERSON, VISIT, LONG_AGO],
  );
  await queuedAtNoon();
}

const queuedAtNoon = () =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
       flow_run_id, flow_step) VALUES ('m1', ?1, ?2, 'flow_message', 'appointment', ?3, 'queued', ?1, 'r', 'say')`,
    ...[iso(0), PERSON, VISIT],
  );

async function sentAt(minutes: number, messageId = "m1") {
  const messaging = {
    send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" } as const),
    connection: () => Promise.resolve({ open: true } as const),
  };
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
  const deps = fakeDependencies({ now: () => at(minutes), messaging });
  await sendMessage({ db: env.DB, config: config({ msg91 }), deps, log, messageId });
  return env.DB.prepare("SELECT state, last_error AS why FROM outbound_messages WHERE id = ?1").bind(messageId).first();
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000001" });
  await aConsent(PERSON, { purpose: "whatsapp_launches", created_at: LONG_AGO });
});

const READ = "UPDATE calls SET state = 'ended', result = 'done', seconds = 40";
/** What it comes to, held from noon by a call that is read just before it is let go. */
async function heldTill(letGo: number, meanwhile?: () => Promise<unknown>) {
  await aCallTo(PERSON, { state: "placed" }, at(-5));
  // It is asked its step's times at each look, though a call holds it still.
  for (const look of [0, OPENING].filter((each) => each < letGo - 6)) {
    const looked = await sentAt(look);
    if (looked?.state === "skipped") return looked;
    expect(looked).toMatchObject({ state: "queued" });
  }
  await meanwhile?.();
  await run(READ);
  expect(await swept(at(letGo))).toEqual([{ id: "m1", seconds: 0 }]);
  return sentAt(letGo);
}

describe.each(Object.entries(RULES))("held by a call, its step naming %s", (_rule, rule) => {
  it.each(rule.comesTo)("let go %s", async (_what, letGo, comesTo) => {
    await written(rule);
    expect(await heldTill(letGo, rule.meanwhile)).toEqual(comesTo);
  });
});

it("goes though another its step names went meanwhile, where no call held it", async () => {
  await written({
    ...{ until: afterVisit({ hours: 1 }), visit: -90, then: OTHER },
    ...{ step: { late: "any", unless: [{ sent: ["other"], within: { hours: 3 } }] }, comesTo: [] },
  });
  await theOther("sent");
  expect(await sentAt(HOUR)).toEqual(SENT);
});

const LATE = {
  "any time": "any",
  "its day": "same_day",
  "two hours": { hours: 2 },
  "until the visit": "until_moment",
};
const TIMED = {
  "ahead of a visit that day": { until: beforeVisit({ hours: 3 }), visit: 150 },
  "ahead of a visit the next": { until: beforeVisit({ days: 1 }), visit: 27 * HOUR },
  "after a visit": { until: afterVisit({ hours: 1 }), visit: -90 },
};
/** A call between them, which ended ten minutes before the message was written. */
const RING = {
  ...{ id: "ring", kind: "call", script: { en: "Hello", hi: "" }, asks: [], tries: 1, hours_apart: 1 },
  ...{ hours: { from: 10, to: 19 } },
  ...{ longest: { days: 1 }, if_none: "say", next: "say" },
};
const wayTo = (paths: readonly object[]) => ({ id: "which", kind: "branch", paths, otherwise: "other_wait" });
const SHAPES: Readonly<Record<string, (until: object) => Pick<Flow, "between" | "then">>> = {
  "one wait": () => ({}),
  "a wait, then a call": () => ({ between: [RING] }),
  "a wait, then two ways that meet": () => ({
    between: [
      wayTo([{ when: [{ fact: "own_patch" }], next: "say" }]),
      { id: "other_wait", ...{ kind: "wait", until: beforeVisit({ days: 2 }), next: "say" } },
    ],
  }),
  "a wait before it and one after": (until) => ({
    then: [
      {
        ...{ id: "next", kind: "wait", next: "end" },
        until: "before" in until ? beforeVisit({ hours: 1 }) : afterVisit({ hours: 4 }),
      },
    ],
  }),
};

describe.each(Object.entries(SHAPES))("held and let go, or never held, in a flow of %s", (_shape, shape) => {
  describe.each(Object.entries(TIMED))("%s", (_when, timed) => {
    const rules = Object.entries({
      ...LATE,
      ...(shape(timed.until).then && { "until the next wait": "until_next_wait" }),
    });
    it.each(rules)("comes to the same, its step naming %s", async (_late, late) => {
      await written({ ...timed, ...shape(timed.until), falls: [], step: { late } });
      await run(
        "INSERT INTO flow_steps_done (run_id, step, kind, state, result, at) VALUES ('r', 'ring', 'call', 'done', 'done', ?1)",
        iso(-10),
      );
      const again = async () => {
        await run("DELETE FROM outbound_messages");
        await run("DELETE FROM calls");
        await queuedAtNoon();
      };
      for (const letGo of [30, 2 * HOUR, NEXT_MORNING]) {
        const never = await sentAt(letGo);
        expect([SENT, TOO_LATE]).toContainEqual(never);
        await again();
        expect({ letGo, ...(await heldTill(letGo)) }).toEqual({ letGo, ...never });
        await again();
      }
    });
  });
});

it.each(["two hours", "until the visit"] as const)(
  "let go after the visit does not go by a wait that came since it was written, its step naming %s",
  async (late) => {
    const between = [
      wayTo([{ when: [{ fact: "own_patch" }], next: "say" }]),
      { id: "other_wait", ...{ kind: "wait", until: afterVisit({ hours: 1 }), next: "say" } },
    ];
    await written({ ...TIMED["ahead of a visit that day"], between, falls: [], step: { late: LATE[late] } });
    expect(await heldTill(5 * HOUR)).toEqual(TOO_LATE);
  },
);

it("let go once the hours are shut waits for them to open, and is asked its day again there", async () => {
  await written({ until: afterVisit({ hours: 1 }), visit: -90, step: { late: "same_day" } });
  await aCallTo(PERSON, { state: "placed" }, at(-5));
  await sentAt(0);
  await run(READ);
  expect(await swept(at(10 * HOUR))).toEqual([]);
  expect(await sentAt(10 * HOUR)).toMatchObject({ state: "queued" });
  expect(await swept(at(NEXT_MORNING))).toEqual([{ id: "m1", seconds: 0 }]);
  expect(await sentAt(NEXT_MORNING)).toEqual(TOO_LATE);
});

it("of two let go in one sweep, the one that names the other is stopped once that has gone", async () => {
  await written({
    ...{ until: afterVisit({ hours: 1 }), visit: -90, then: OTHER },
    step: { late: "any", unless: [{ sent: ["other"], within: { hours: 3 } }] },
  });
  await aConsent(PERSON, { purpose: "whatsapp_visits", created_at: LONG_AGO });
  await theOther("queued", 0);
  await aCallTo(PERSON, { state: "placed" }, at(-5));
  for (const id of ["m1", "m2"]) expect(await sentAt(0, id)).toMatchObject({ state: "queued" });
  await run(READ);
  expect((await swept(at(HOUR))).map(({ id }) => id).toSorted()).toEqual(["m1", "m2"]);
  expect(await sentAt(HOUR, "m2")).toEqual(SENT);
  expect(await sentAt(HOUR)).toEqual(TOO_LATE);
});

describe("the day its words name, once the visit has begun", () => {
  const BEGUN = { state: "skipped", why: "the visit has begun" };
  const saying = (words: string, language = "en") =>
    run("UPDATE message_wording_texts SET body = ?1 WHERE language = ?2", words, language);

  it.each(["today", "tomorrow"])("is untrue in one written before it did: %s", async (day) => {
    await written({ until: beforeVisit({ hours: 3 }), visit: 150, step: { late: "any" } });
    await saying(`See you ${day}, {{1}}.`);
    expect(await sentAt(3 * HOUR)).toEqual(BEGUN);
  });

  /** One written after it, in a flow a visit done starts; no call holds it. */
  const afterOneDone = async () => {
    await written({ until: afterVisit({ hours: 1 }), visit: -90, step: { late: "any" } });
    await run("UPDATE appointments SET status = 'completed'");
    await run("UPDATE flow_versions SET definition = replace(definition, 'visit_booked', 'service_done')");
    await run("UPDATE flow_runs SET event = 'service_done'");
  };

  it.each([
    ["Thank you for today, {{1}}.", HOUR],
    ["Thank you, {{1}}. We will call you tomorrow.", HOUR],
    ["Thank you, {{1}}. We will call you tomorrow.", DAY],
  ])("is as it says in one written after it did: %s, %d minutes on", async (words, minutes) => {
    await afterOneDone();
    await saying(words);
    expect(await sentAt(minutes)).toEqual(SENT);
  });

  it.each(["{{1}}, हम आपको कल कॉल करेंगे।", "{{1}}, कल की विज़िट के लिए धन्यवाद।"])(
    "is as it says in Hindi, where one word is tomorrow and yesterday: %s",
    async (words) => {
      await aChat({ mobile_e164: "+919810000001", language: "hi", last_inbound_at: LONG_AGO });
      await afterOneDone();
      await saying(words, "hi");
      expect(await sentAt(DAY)).toEqual(SENT);
      const sent = await env.DB.prepare("SELECT text FROM outbound_messages WHERE id = 'm1'").first("text");
      expect(sent).toContain("कल");
    },
  );
});
