// A message a call held, let go before or after each time its flow's step may name (src/domain/flows/still-goes.ts). A hold
// that ends by the next opening of the hours for promotions waives the step's day, or its so many hours, and no other
// time; one that ends later waives none. The flow is one ops made, whose runs no time closes. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { aCallTo, run } from "../calls/someone-to-call.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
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

interface Rule {
  /** The wait before the message, and when its visit starts. */
  readonly until: object;
  readonly visit: number;
  /** What the message's step names. */
  readonly step: object;
  /** The steps after it. */
  readonly then?: readonly { readonly id: string }[];
  /** What comes to be while it is held. */
  readonly meanwhile?: () => Promise<unknown>;
  /** What it comes to, by when it is let go. */
  readonly comesTo: readonly (readonly [what: string, letGo: number, comesTo: typeof SENT | typeof TOO_LATE])[];
}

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
      ["the next morning", NEXT_MORNING, SENT],
      ["held past it", HELD_PAST, TOO_LATE],
    ],
  },
  "its day, ahead of a visit": {
    ...{ until: beforeVisit({ days: 1 }), visit: 27 * HOUR, step: { late: "same_day" } },
    comesTo: [
      ["on it", 30, SENT],
      ["the next morning, the visit still ahead", NEXT_MORNING, SENT],
      ["held past it", HELD_PAST, TOO_LATE],
    ],
  },
  "its day, ahead of a visit early the next": {
    ...{ until: beforeVisit({ days: 1 }), visit: OPENING - 30, step: { late: "same_day" } },
    comesTo: [
      ["on it", 30, SENT],
      ["the next morning, the visit's time come", NEXT_MORNING, TOO_LATE],
    ],
  },
  "so many hours, after a visit": {
    ...{ until: afterVisit({ hours: 1 }), visit: -90, step: { late: { hours: 2 } } },
    comesTo: [
      ["within them", 30, SENT],
      ["past them", 5 * HOUR, SENT],
      ["held past the morning", HELD_PAST, TOO_LATE],
    ],
  },
  "so many hours, ahead of a visit": {
    ...{ until: beforeVisit({ hours: 3 }), visit: 150, step: { late: { hours: 1 } } },
    comesTo: [
      ["within them", 15, SENT],
      ["past them, the visit still ahead", 120, SENT],
      ["the visit's time come", 180, TOO_LATE],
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
      ["the next morning, ahead of it again", NEXT_MORNING, SENT],
    ],
  },
};

/** The message its step wrote at noon, for a run of a flow of ops' own. */
async function written({ until, visit, step, then = [] }: Rule): Promise<void> {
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
    { id: "wait", kind: "wait", until, next: "say" },
    { id: "say", kind: "message", template, goes: "any_time", ...step, next: then[0]?.id ?? "end" },
    ...then,
    { id: "end", kind: "end", outcome: "done" },
  ];
  const starts = [{ event: "visit_booked", often: "every_time" }];
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition)
     VALUES ('ours', 1, ?1, ?1, ?2, ?3)`,
    ...[LONG_AGO, ENGINE, JSON.stringify({ starts, only_for: [], leaves: [], steps })],
  );
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
       started_at) VALUES ('r', 'ours', 1, ?1, 'appointment', ?2, 'visit_booked', ?3, ?3, ?3)`,
    ...[PERSON, VISIT, LONG_AGO],
  );
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
       flow_run_id, flow_step) VALUES ('m1', ?1, ?2, 'flow_message', 'appointment', ?3, 'queued', ?1, 'r', 'say')`,
    ...[iso(0), PERSON, VISIT],
  );
}

async function sentAt(minutes: number) {
  const messaging = {
    send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" } as const),
    connection: () => Promise.resolve({ open: true } as const),
  };
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
  const deps = fakeDependencies({ now: () => at(minutes), messaging });
  await sendMessage({ db: env.DB, config: config({ msg91 }), deps, log, messageId: "m1" });
  return env.DB.prepare("SELECT state, last_error AS why FROM outbound_messages WHERE id = 'm1'").first();
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000001" });
  await aConsent(PERSON, { purpose: "whatsapp_launches", created_at: LONG_AGO });
});

describe.each(Object.entries(RULES))("held by a call, its step naming %s", (_rule, rule) => {
  it.each(rule.comesTo)("let go %s", async (_what, letGo, comesTo) => {
    await written(rule);
    await aCallTo(PERSON, { state: "placed" }, at(-5));
    expect(await sentAt(0)).toMatchObject({ state: "queued" });
    if (letGo > NEXT_MORNING) expect(await sentAt(OPENING)).toMatchObject({ state: "queued" });
    await rule.meanwhile?.();
    await run("UPDATE calls SET state = 'ended', result = 'done', seconds = 40");
    expect(await swept(at(letGo))).toEqual([{ id: "m1", seconds: 0 }]);
    expect(await sentAt(letGo)).toEqual(comesTo);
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
