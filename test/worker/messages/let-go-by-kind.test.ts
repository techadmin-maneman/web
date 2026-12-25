// Every kind of message that waits while a call nobody has read may hold a wish that we stop (src/config/message-kinds.ts),
// asked everything again as it is let go (src/queues/messaging.ts): it was written, a call held it, something came to be,
// Care reached them, and it goes only where it is still true. One no call held goes as ever. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MESSAGE_KINDS, waitsForCalls, type MessageKind } from "../../../src/config/message-kinds.ts";
import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE, REVIEW } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { OWN_PATCH_CARE, OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { clawBack, grantCredits } from "../../../src/domain/money/credits.ts";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { requeueUnsentMessages } from "../../../src/scheduled/unsent-messages.ts";
import { captureLogs, fakeDependencies, fakeQueue, markDatabase } from "../basics.ts";
import { aCallTo, run } from "../calls/someone-to-call.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { passOf } from "../flows/timed-pass.ts";
import { askToChange, confirmChange, FIRST, KEPT, merge, MERGED, SECOND, twoRecords } from "../merging/merged.ts";
import { added, passAll, promotional } from "./own-message-fixtures.ts";
import { config, log } from "./visit-messages-fixtures.ts";

const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const THIRD = "+919876533333";
/** Whose message it is: the record a merge lets go, so that its message passes to the one kept. */
const PERSON = MERGED;
const HOUR = 60;
const DAY = 24 * HOUR;
/** 6 pm in India on Monday 21 September 2026, when each is written, and so many minutes after. */
const EVENING = new Date("2026-09-21T12:30:00.000Z");
const later = (minutes: number) => new Date(EVENING.getTime() + minutes * 60_000);
const iso = (minutes: number) => later(minutes).toISOString();
const LONG_AGO = iso(-300 * DAY);

const done = (type: string, daysAgo: number, row: object = {}) => {
  const start = iso(-daysAgo * DAY - 4 * HOUR);
  const visit = { id: "done", person_id: PERSON, technician_id: "t1", type, status: "completed" };
  return aVisit({ ...visit, window_start: start, first_seen_at: LONG_AGO, synced_at: start, ...row });
};
const visitUndone = () => run("UPDATE appointments SET status = 'cancelled' WHERE id = 'done'");
const lost = () =>
  run("INSERT INTO person_attribution (person_id, lost_reason, updated_at) VALUES (?1, 'price', ?2)", PERSON, iso(10));
const decidedAgainst = () =>
  run(
    `INSERT INTO visit_outcomes (id, appointment_id, outcome, lost_reason, started_at, ended_at, duration_minutes, updated_at)
     VALUES ('done', 'done', 'done', 'price', ?1, ?1, 90, ?1)`,
    iso(10),
  );

/** One written by its flow's own pass. */
const byItsFlow = (source: Source, given: () => Promise<unknown>) => async () => {
  await given();
  const [id = ""] = await passOf([source], EVENING, {
    hours: 18,
    held: { awaiting: new Set(), reviewLink: "https://g.page/r/test/review" },
  });
  return id;
};
/** One written by what somebody did, with no flow. */
const byAct = (kind: MessageKind, subject: string, given: () => Promise<unknown>) => async () => {
  await given();
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('m1', ?1, ?2, ?3, 'made_up', ?4, 'queued', ?1)`,
    ...[iso(0), PERSON, kind, subject],
  );
  return "m1";
};

const theirOwnPatch = () =>
  run("INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES ('p', ?1, 'mono', ?2)", PERSON, LONG_AGO);
const wearsNone = () => run("UPDATE current_patches SET kind = 'none'");
const welcomed = async () => {
  await theirOwnPatch();
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('w', ?1, ?2, 'own_patch_welcome', 'person', ?2, 'sent', ?1)`,
    ...[iso(-3 * DAY - 4 * HOUR), PERSON],
  );
};
/** The nudge about their own patch, in ops' own words. */
const inOpsWords = async () => {
  await welcomed();
  const id = await added(promotional());
  await run("UPDATE message_wordings SET name = 'words_w1' WHERE message = ?1", id);
  await passAll(id);
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT flow_id, version + 1, live_at, ?1, replace(definition, '"own_patch_nudge_v1"', ?2)
     FROM flow_versions WHERE flow_id = 'own' ORDER BY version DESC LIMIT 1`,
    ...[ENGINE, `"${id}"`],
  );
};

const FRIEND = "11111111-1111-4111-8111-111111111113";
/** An invite between them and a friend, settled so; `mine` where they sent it. */
const invite = (mine: boolean, state: string) => async () => {
  await aPerson({ id: FRIEND, name: "Kabir Rao", mobile_e164: "+919876544444" });
  const at = { created_at: LONG_AGO, updated_at: LONG_AGO };
  const [from, to] = mine ? [PERSON, FRIEND] : [FRIEND, PERSON];
  await writeRow("referral_codes", { code: "INVITE1", person_id: from, ...at }, {});
  await writeRow(
    "referral_attributions",
    { id: "r", code: "INVITE1", referred_person_id: to, first_touch_at: LONG_AGO, via: "consultation", ...at },
    { grant_state: state },
  );
  for (const personId of [from, to])
    await grantCredits(env.DB, { personId, visits: 1, source: "referral", sourceId: "r", now: later(-DAY) }).run();
};
const settledAs = (state: string) => () => run("UPDATE referral_attributions SET grant_state = ?1", state);
const inCohort = async () => {
  await run(
    "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Made up', 9, ?1)",
    LONG_AGO,
  );
  await run("INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (41, ?1, ?2)", PERSON, LONG_AGO);
  await run(
    `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
     VALUES ('send-1', 41, ?1, 'cohort_app_v1', ?2)`,
    ...[PERSON, iso(0)],
  );
};
const servesTheirArea = (served: 0 | 1) => () =>
  run(
    `INSERT INTO serviceable_pincodes (pincode, city, area, served) VALUES ('400050', 'Mumbai', 'Bandra', ?1)
     ON CONFLICT DO UPDATE SET served = ?1`,
    served,
  );

interface Row {
  /** Writes it at EVENING, with what it is about, and answers its ID. */
  readonly write: () => Promise<string>;
  /** What it was written for, no longer so. */
  readonly movedOn: () => Promise<unknown>;
  /** One a referrer is owed, which asks for no consent (docs/decisions/0048-referrals.md). */
  readonly asksNoConsent?: true;
  /** One whose words are true on the visit's own day alone. */
  readonly saysToday?: true;
  /** One of ops' own, held to its day wherever it goes late (docs/decisions/0443-messages-and-calls-ops-write.md). */
  readonly keepsToItsDay?: true;
  /** One whose own words ask, call or none, whether a visit is booked. */
  readonly asksBooked?: true;
}
const afterVisit = (source: Source, type: string, daysAgo: number, row: object = {}): Row => ({
  write: byItsFlow(source, () => done(type, daysAgo, row)),
  movedOn: visitUndone,
});
const toBook = (daysAgo: number): Row => ({
  ...afterVisit(FIT_NUDGES, "consultation", daysAgo),
  movedOn: decidedAgainst,
});

const ROWS: Partial<Record<MessageKind, Row>> = {
  next_service_reminder: { ...afterVisit(NEXT_SERVICE, "service", 25), asksBooked: true },
  friend_fitted: {
    write: byAct("friend_fitted", "r", invite(true, "granted")),
    movedOn: settledAs("rejected"),
    asksNoConsent: true,
  },
  friend_credited: { write: byAct("friend_credited", "r", invite(false, "granted")), movedOn: settledAs("rejected") },
  referral_rejected: {
    write: byAct("referral_rejected", "r", invite(false, "rejected")),
    movedOn: settledAs("approved"),
  },
  credits_expiring: {
    write: byItsFlow(CREDITS_ENDING, () =>
      grantCredits(env.DB, {
        ...{ personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: later(-200 * DAY) },
        expiresAt: new Date(later(30 * DAY + 6 * HOUR).getTime() - 1),
      }).run(),
    ),
    movedOn: () => clawBack(env.DB, "ops", "o1", later(10)),
  },
  launch_alert: { write: byAct("launch_alert", "400050", servesTheirArea(1)), movedOn: servesTheirArea(0) },
  consultation_follow_up: afterVisit(AFTER_DEMO, "consultation", 0),
  fit_aftercare: afterVisit(AFTER_FIT, "first_fit", 0),
  first_check_in: afterVisit(AFTER_FIT, "first_fit", 2),
  second_check_in: afterVisit(AFTER_FIT, "first_fit", 21),
  fit_nudge: toBook(2),
  fit_last_nudge: toBook(7),
  review_request: afterVisit(REVIEW, "first_fit", 7),
  referral_nudge: {
    write: byItsFlow(INVITE, async () => {
      await done("service", 40, { id: "first" });
      await done("service", 0);
    }),
    movedOn: visitUndone,
  },
  own_patch_welcome: { write: byAct("own_patch_welcome", PERSON, theirOwnPatch), movedOn: wearsNone },
  own_patch_nudge: { write: byItsFlow(OWN_PATCH_NUDGE, welcomed), movedOn: lost, asksBooked: true },
  own_patch_care: { ...afterVisit(OWN_PATCH_CARE, "service", 0, { tier: "own_patch" }), saysToday: true },
  cohort_message: {
    write: byAct("cohort_message", "send-1", inCohort),
    movedOn: () => run("UPDATE usage_cohort_members SET left_at = ?1", iso(10)),
  },
  flow_message: { write: byItsFlow(OWN_PATCH_NUDGE, inOpsWords), movedOn: lost, asksBooked: true, keepsToItsDay: true },
};

const bookedBy = (person: string) => () =>
  aVisit({
    ...{ id: "since", person_id: person, technician_id: "t1", type: "consultation", status: "scheduled" },
    ...{ first_seen_at: iso(10), window_start: iso(3 * DAY) },
  });
async function withdrawn() {
  for (const purpose of ["whatsapp_visits", "whatsapp_launches"] as const)
    await aConsent(PERSON, { purpose, granted: 0, created_at: iso(10) });
}
const erased = () => {
  const { payments, alertOnce, calling } = fakeDependencies();
  const by = {
    surface: "ops",
    actor: { kind: "system", id: "test" },
    action: "person.erase",
    requestId: null,
  } as const;
  const audit = { ...by, subject: { kind: "person", id: PERSON } } as const;
  const options = { audit, payments, alertOnce, calling, requestId: "r", now: later(10), log };
  return eraseAndQueue({ ...env, CRM_QUEUE: fakeQueue() }, PERSON, options);
};
const numberChanged = async () => {
  await askToChange("change", PERSON, THIRD, later(9));
  await confirmChange("change", later(10));
};
const merged = async () => {
  expect(await merge(KEPT, PERSON, later(10))).toBe("merged");
};

/** Sends it as things stand so many minutes on, and answers how it stands, and the number it went to. */
async function send(id: string, minutes: number) {
  const to: string[] = [];
  const deps = fakeDependencies({
    now: () => later(minutes),
    messaging: {
      send: (each) => {
        to.push(each.to);
        return Promise.resolve({ ok: true, providerMessageId: "wa-1" });
      },
      connection: () => Promise.resolve({ open: true }),
    },
  });
  const read = (column: "kind" | "state") =>
    env.DB.prepare(`SELECT ${column} FROM outbound_messages WHERE id = ?1`).bind(id).first<string>(column);
  const settings = (await read("kind")) === "flow_message" ? { msg91: MSG91 } : {};
  await sendMessage({ db: env.DB, config: config(settings), deps, log, messageId: id });
  return { state: await read("state"), to };
}

/** When it is next looked at by itself, in minutes from EVENING. */
const nextLook = async (): Promise<number> => {
  const at = await env.DB.prepare("SELECT MAX(queued_at) AS at FROM outbound_messages").first<string>("at");
  return (Date.parse(at ?? "") - EVENING.getTime()) / 60_000;
};
/** The sweeper's pass so many minutes on, by the IDs it sends to messaging again. */
const swept = (minutes: number) =>
  requeueUnsentMessages({
    ...{ db: env.DB, queue: fakeQueue(), log, now: later(minutes), budget: createCallBudget(50) },
    deps: fakeDependencies(),
  });
const HELD = { state: "queued", to: [] };
/** Nine the next morning, as the hours for promotions open. */
const NINE_AM = 15 * HOUR;

/** Written, held by a call until Care reach them so many minutes on, and sent as the sweeper next takes it. */
async function letGoAfter({ write }: Row, meanwhile: () => Promise<unknown>, reached = 30) {
  const id = await write();
  await aCallTo(PERSON, { state: "ended", result: "failed", seconds: 40 }, later(-30));
  expect(await send(id, 1)).toEqual(HELD);
  expect(await swept(6)).toEqual([]);
  await meanwhile();
  for (let look = await nextLook(); look < reached; look = await nextLook()) {
    const still = await send(id, look);
    // One of ops' own is asked its step's times though a call holds it still.
    if (still.state === "skipped") return still;
    expect(still).toEqual(HELD);
  }
  const of = await env.DB.prepare("SELECT person_id FROM outbound_messages WHERE id = ?1")
    .bind(id)
    .first<string>("person_id");
  await run(
    `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
     VALUES ('l', ?1, 'call', 'spoke', 'ops@maneman.in', ?2)`,
    ...[of ?? "", iso(reached)],
  );
  // One skipped already, as for whoever is erased, is not swept.
  const at = (await swept(reached + 4)).includes(id) ? reached + 5 : await nextLook();
  return send(id, at);
}

const NOT_SENT = { state: "skipped", to: [] };
const sentTo = (number: string) => ({ state: "sent", to: [number] });

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await twoRecords();
  await aTechnician({ id: "t1" });
  await aLead(PERSON, {});
  for (const purpose of ["whatsapp_visits", "whatsapp_launches"] as const)
    await aConsent(PERSON, { purpose, created_at: LONG_AGO });
});

it("has a row for every kind that waits", () => {
  const waiting = MESSAGE_KINDS.filter((kind) => waitsForCalls(kind));
  expect(Object.keys(ROWS).toSorted()).toEqual(waiting.toSorted());
});

/** Those with no step, or one that may go days late: what they say is as true then. */
const GOES_DAYS_LATE: ReadonlySet<string> = new Set<MessageKind>([
  ...(["next_service_reminder", "credits_expiring", "friend_fitted", "friend_credited", "referral_rejected"] as const),
  ...(["launch_alert", "own_patch_welcome", "cohort_message"] as const),
]);
/** Those that ask them to book, which nobody booked is sent. What the others say is as true once they have. */
const ASKS_TO_BOOK: ReadonlySet<string> = new Set<MessageKind>([
  ...(["fit_nudge", "fit_last_nudge", "own_patch_welcome", "own_patch_nudge", "next_service_reminder"] as const),
  ...(["launch_alert", "cohort_message", "flow_message"] as const),
]);
describe.each(Object.entries(ROWS))("%s, held by a call and let go", (kind, row) => {
  it("goes where nothing changed", async () => {
    expect(await letGoAfter(row, () => Promise.resolve())).toEqual(sentTo(SECOND));
  });

  it("is sent within minutes of Care reaching them, while the hours are open", async () => {
    expect(await letGoAfter(row, () => Promise.resolve(), 2.5 * HOUR)).toEqual(sentTo(SECOND));
    expect(await nextLook()).toBe(2.5 * HOUR + 4);
  });

  it("goes the next morning where they were reached after them, unless its words were of the day before", async () => {
    const after = await letGoAfter(row, () => Promise.resolve(), 4 * HOUR);
    expect(after).toEqual(row.saysToday === true ? NOT_SENT : sentTo(SECOND));
    expect(await nextLook()).toBe(NINE_AM);
  });

  it("is held past that morning to its step's own times, as any other", async () => {
    const after = await letGoAfter(row, () => Promise.resolve(), 3 * DAY);
    expect(after).toEqual(GOES_DAYS_LATE.has(kind) ? sentTo(SECOND) : NOT_SENT);
  });

  it("goes to one who booked since only where it does not ask them to book", async () => {
    expect(await letGoAfter(row, bookedBy(PERSON))).toEqual(ASKS_TO_BOOK.has(kind) ? NOT_SENT : sentTo(SECOND));
  });

  it("does not go where what it was written for is no longer so", async () => {
    expect(await letGoAfter(row, row.movedOn)).toEqual(NOT_SENT);
  });

  it("goes without their consent only where it asks for none", async () => {
    expect(await letGoAfter(row, withdrawn)).toEqual(row.asksNoConsent === true ? sentTo(SECOND) : NOT_SENT);
  });

  it("goes to nobody erased", async () => {
    expect(await letGoAfter(row, erased)).toEqual(NOT_SENT);
  });

  it("goes to their new number", async () => {
    expect(await letGoAfter(row, numberChanged)).toEqual(sentTo(THIRD));
  });

  it("goes to the record theirs was merged into", async () => {
    expect(await letGoAfter(row, merged)).toEqual(sentTo(FIRST));
  });

  it("asks the same of the record theirs was merged into, where that one has booked since", async () => {
    const after = letGoAfter(row, async () => {
      await bookedBy(KEPT)();
      await merged();
    });
    expect(await after).toEqual(ASKS_TO_BOOK.has(kind) ? NOT_SENT : sentTo(FIRST));
  });
});

describe.each(Object.entries(ROWS))("%s, which no call held", (_kind, row) => {
  it("goes as ever once WhatsApp is back, twenty minutes on", async () => {
    expect(await send(await row.write(), 20)).toEqual(sentTo(SECOND));
  });

  it("goes as ever where WhatsApp was down till the night, the next morning if it promotes", async () => {
    const id = await row.write();
    const thatNight = await send(id, 5 * HOUR);
    const sent = thatNight.state === "queued" ? await send(id, await nextLook()) : thatNight;
    expect(sent).toEqual(row.keepsToItsDay === true ? NOT_SENT : sentTo(SECOND));
  });

  it("goes as ever to one who booked before it left, but where its own words ask that", async () => {
    const id = await row.write();
    await bookedBy(PERSON)();
    expect(await send(id, 11)).toEqual(row.asksBooked === true ? NOT_SENT : sentTo(SECOND));
  });
});
