// Every promotional message, whoever wrote it and whenever, asked again as it is sent (src/queues/messaging.ts): it waits
// while a call nobody has read may hold a wish that we stop, and what is about a visit, money or safety does not. The
// kinds that promote are those whose stop link says so (src/config/message-templates.ts). Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MESSAGE_KINDS, waitsForCalls, type MessageKind } from "../../../src/config/message-kinds.ts";
import { STOP_LINKS } from "../../../src/config/message-templates.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { joinPacedLine } from "../../../src/domain/messages/paced-line.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase } from "../basics.ts";
import { aCallTo, MAY_HOLD_A_WISH, run } from "../calls/someone-to-call.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { log, message, swept } from "./messaging-fixtures.ts";

/** Noon in India, and half past eight that evening, half an hour before the hours for promotions close. */
const NOON = new Date("2026-09-21T06:30:00.000Z");
const HALF_PAST_EIGHT = new Date("2026-09-21T15:00:00.000Z");
const NEXT_OPENING = "2026-09-22T03:30:00.000Z";
const later = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000);

const PROMOTES = (Object.keys(STOP_LINKS) as MessageKind[]).filter((kind) => STOP_LINKS[kind] === "whatsapp_launches");
/** What each is about, where that is not the person. */
const ABOUT: Partial<Record<MessageKind, string>> = {
  launch_alert: "400050",
  cohort_message: "send-1",
  fit_nudge: "demo",
  fit_last_nudge: "demo",
  review_request: "demo",
  referral_nudge: "demo",
};

const queued = (kind: MessageKind, at: Date) =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('m1', ?1, 'p', ?2, 'made_up', ?3, 'queued', ?1)`,
    ...[at.toISOString(), kind, ABOUT[kind] ?? "p"],
  );
const send = (now: Date) =>
  sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps: fakeDependencies({ now: () => now }), log, messageId: "m1" });
const due = () => env.DB.prepare("SELECT due_at FROM outbound_messages WHERE id = 'm1'").first("due_at");

/** The invite the friend's credits come of, and those credits. */
async function anInvite() {
  await aPerson({ id: "friend", name: "Kabir Rao", mobile_e164: "+919876544444" });
  const at = { created_at: NOON.toISOString(), updated_at: NOON.toISOString() };
  await writeRow("referral_codes", { code: "INVITE1", person_id: "friend", ...at }, {});
  const invited = { id: "p", code: "INVITE1", referred_person_id: "p", first_touch_at: NOON.toISOString() };
  await writeRow("referral_attributions", { ...invited, via: "consultation", ...at }, { grant_state: "granted" });
  await grantCredits(env.DB, { personId: "p", visits: 1, source: "referral", sourceId: "p", now: NOON }).run();
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await insertPerson("p", "+919810000001", "Arjun Mehta");
  const at = later(NOON, -24 * 60).toISOString();
  await aConsent("p", { purpose: "whatsapp_launches", created_at: at });
  await aConsent("p", { purpose: "whatsapp_visits", created_at: at });
  await aLead("p", {});
  await aTechnician({ id: "t1" });
  await aVisit({
    ...{ id: "demo", person_id: "p", type: "consultation", status: "completed", technician_id: "t1" },
    ...{ first_seen_at: at, window_start: later(NOON, -8 * 60).toISOString() },
  });
  await run("INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES ('p', 'p', 'mono', ?1)", at);
  await run(
    `INSERT INTO serviceable_pincodes (pincode, city, area, served) VALUES ('400050', 'Mumbai', 'Bandra', 1)
     ON CONFLICT DO UPDATE SET served = 1`,
  );
  await run("INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Made up', 9, ?1)", at);
  await run(
    `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
     VALUES ('send-1', 41, 'p', 'cohort_app_v1', ?1)`,
    at,
  );
});

describe.each(PROMOTES)("%s", (kind) => {
  it.each(MAY_HOLD_A_WISH)("waits where %s, and goes once Care have reached them", async (_what, call) => {
    await queued(kind, later(NOON, -1));
    await aCallTo("p", call, later(NOON, -30));
    await send(NOON);
    expect(await message()).toMatchObject({ state: "queued", attempts: 0 });
    expect(await due()).toBe(NEXT_OPENING);
    await run(
      `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
       VALUES ('l', 'p', 'call', 'spoke', 'ops@maneman.in', ?1)`,
      later(NOON, 5).toISOString(),
    );
    await send(later(NOON, 60));
    expect(await message()).toMatchObject({ state: "sent" });
  });
});

describe.each(["cohort_message", "launch_alert"] as const)("%s, which invites them to book", (kind) => {
  const booked = { person_id: "p", type: "consultation", technician_id: "t1" } as const;
  /** Held, then let go as Care reach them, with what else came to be meanwhile. */
  const letGoAfter = async (minutes: number, meanwhile: () => Promise<unknown>) => {
    await queued(kind, later(NOON, -1));
    await run("UPDATE cohort_sends SET created_at = ?1", later(NOON, -1).toISOString());
    await aCallTo("p", { state: "ended", result: "failed", seconds: 40 }, later(NOON, -30));
    await send(NOON);
    expect(await message()).toMatchObject({ state: "queued" });
    await run(
      `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
       VALUES ('l', 'p', 'call', 'spoke', 'ops@maneman.in', ?1)`,
      later(NOON, 15).toISOString(),
    );
    await meanwhile();
    await send(later(NOON, minutes));
    return message();
  };
  const visit = (status: "scheduled" | "cancelled" | "completed", seen: number, start: number) =>
    aVisit({
      ...{ ...booked, id: "since", status, first_seen_at: later(NOON, seen).toISOString() },
      window_start: later(NOON, start).toISOString(),
    });
  const DAY = 24 * 60;
  const finished = (id: string, minutes: number) =>
    run(
      `INSERT INTO visit_outcomes (id, appointment_id, outcome, started_at, ended_at, duration_minutes, updated_at)
       VALUES (?1, ?1, 'done', ?2, ?2, 0, ?2)`,
      ...[id, later(NOON, minutes).toISOString()],
    );

  it.each([60, 2 * DAY, 21 * DAY])("is not sent to one booked while it waited, %d minutes on", async (minutes) => {
    const after = await letGoAfter(minutes, () => visit("scheduled", 16, 3 * DAY));
    expect(after).toMatchObject({ state: "skipped", last_error: "they booked since it was written" });
  });

  it("is not sent to one whose visit, booked before, was done while it waited", async () => {
    const after = await letGoAfter(2 * DAY, () => visit("completed", -5 * DAY, 3 * 60));
    expect(after).toMatchObject({ state: "skipped" });
  });

  it("is not sent to one whose visit was finished while it waited, before the time it was booked for", async () => {
    const early = async () => {
      await visit("completed", -5 * DAY, -30);
      await finished("since", 20);
    };
    expect(await letGoAfter(60, early)).toMatchObject({ state: "skipped" });
  });

  it("goes where their visit was finished before it was written, though booked for later", async () => {
    const early = async () => {
      await visit("completed", -5 * DAY, 30);
      await finished("since", -20);
    };
    expect(await letGoAfter(60, early)).toMatchObject({ state: "sent" });
  });

  it.each<readonly [string, () => Promise<unknown>]>([
    ["called off", () => visit("cancelled", 16, 3 * DAY)],
    ["booked before it was written", () => visit("scheduled", -5 * DAY, 3 * DAY)],
  ])("goes where their visit was %s", async (_what, meanwhile) => {
    expect(await letGoAfter(60, meanwhile)).toMatchObject({ state: "sent" });
  });
});

it.each<readonly [string, boolean, object]>([
  [
    "is not sent to one who left the cohort while a call held it",
    true,
    { state: "skipped", last_error: "they left the cohort" },
  ],
  ["goes as ever to one who left the cohort, where no call held it", false, { state: "sent" }],
])("a cohort's %s", async (_what, isHeld, comesTo) => {
  await queued("cohort_message", later(NOON, -1));
  if (isHeld) {
    await aCallTo("p", { state: "placed" }, later(NOON, -5));
    await send(NOON);
    expect(await message()).toMatchObject({ state: "queued" });
    await run("UPDATE calls SET state = 'ended', result = 'done', seconds = 40");
  }
  await run("UPDATE cohort_sends SET created_at = ?1", later(NOON, -1).toISOString());
  await run(
    "INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at, left_at) VALUES (41, 'p', ?1, ?2)",
    ...[later(NOON, -99).toISOString(), later(NOON, 5).toISOString()],
  );
  await send(later(NOON, 60));
  expect(await message()).toMatchObject(comesTo);
});

describe("the sweeper", () => {
  const DOWN = { open: false, fault: "unreachable", detail: "made up" } as const;
  const AT_ONCE = [{ id: "m1", seconds: 0 }];
  const read = () => run("UPDATE calls SET state = 'ended', result = 'done', seconds = 40");
  beforeEach(async () => {
    await queued("friend_credited", HALF_PAST_EIGHT);
    await anInvite();
    await aCallTo("p", { state: "placing" }, later(HALF_PAST_EIGHT, -30));
    await send(HALF_PAST_EIGHT);
  });

  it("takes one no call holds any more at its next pass, once", async () => {
    expect(await swept(later(HALF_PAST_EIGHT, 5))).toEqual([]);
    await read();
    expect(await swept(later(HALF_PAST_EIGHT, 10))).toEqual(AT_ONCE);
    expect(await swept(later(HALF_PAST_EIGHT, 15))).toEqual([]);
  });

  it("gives those behind it their turns from then, not from the opening it waited for", async () => {
    await read();
    const at = later(HALF_PAST_EIGHT, 10);
    await swept(at);
    const [launch] = await joinPacedLine(env.DB, later(at, 1), [{ id: "launch" }]);
    expect(launch?.delaySeconds).toBe(0);
  });

  it("leaves it where WhatsApp is down, and takes it once it is back", async () => {
    await read();
    expect(await swept(later(HALF_PAST_EIGHT, 5), DOWN)).toEqual([]);
    expect(await swept(later(HALF_PAST_EIGHT, 10))).toEqual(AT_ONCE);
  });

  it("leaves it to the morning where the hours are shut", async () => {
    await read();
    expect(await swept(later(HALF_PAST_EIGHT, 45))).toEqual([]);
    expect(await due()).toBe(NEXT_OPENING);
    expect(await swept(later(new Date(NEXT_OPENING), 6))).toEqual(AT_ONCE);
  });
});

it("one let go that reaches the sender after the hours close waits for the morning", async () => {
  await queued("friend_credited", HALF_PAST_EIGHT);
  await run("UPDATE outbound_messages SET late_from = ?1", NEXT_OPENING);
  await anInvite();
  await send(later(HALF_PAST_EIGHT, 45));
  expect(await message()).toMatchObject({ state: "queued", attempts: 0 });
  expect(await due()).toBe(NEXT_OPENING);
});

it("is not kept waiting where they no longer agree: it is not sent", async () => {
  await queued("cohort_message", NOON);
  await aCallTo("p", { state: "placing" }, later(NOON, -30));
  await aConsent("p", { purpose: "whatsapp_launches", granted: 0, created_at: NOON.toISOString() });
  await send(NOON);
  expect(await message()).toMatchObject({ state: "skipped" });
});

/** The database, with something of somebody else's written just before the read or write `at` picks, by its place and SQL. */
function writtenBefore(at: (nth: number, sql: string) => boolean, write: () => Promise<unknown>) {
  const real = new WeakMap<object, D1PreparedStatement>();
  let count = 0;
  const begin = async (sql: string) => {
    if (at(count++, sql)) await write();
  };
  const watched = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const proxy = {
      bind: (...values: unknown[]) => watched(statement.bind(...values), sql),
      first: async (...column: [string]) => (await begin(sql), statement.first(...column)),
      all: async () => (await begin(sql), statement.all()),
      run: async () => (await begin(sql), statement.run()),
    } as unknown as D1PreparedStatement;
    real.set(proxy, statement);
    return proxy;
  };
  const db = {
    prepare: (sql: string) => watched(env.DB.prepare(sql), sql),
    batch: async (statements: D1PreparedStatement[]) => (
      await begin("batch"),
      env.DB.batch(statements.map((each) => real.get(each) ?? each))
    ),
  } as unknown as D1Database;
  return { db, reads: () => count };
}

/** The call read, with a wish that we stop: its end and the consents withdrawn, in one write. */
const wish = () =>
  env.DB.batch([
    env.DB.prepare(
      "UPDATE calls SET state = 'ended', ended_at = placed_at, result = 'asked_not_to_be_called', seconds = 9",
    ),
    ...toldToStop(env.DB, { personId: "p", source: "on_call", requestId: "made-up", now: NOON }),
  ]);

describe("changed just before it is claimed", () => {
  const atClaim = (_nth: number, sql: string) => sql.includes("attempts = attempts + 1");
  const sentAs = async (kind: MessageKind, change: () => Promise<unknown>, lateFrom?: string) => {
    await queued(kind, later(NOON, -1));
    if (lateFrom !== undefined) await run("UPDATE outbound_messages SET late_from = ?1", lateFrom);
    let isChanged = false;
    const { db } = writtenBefore(atClaim, async () => {
      isChanged = true;
      await change();
    });
    const to: string[] = [];
    const send = (each: { readonly to: string }) => {
      to.push(each.to);
      return Promise.resolve({ ok: true, providerMessageId: "wa-1" } as const);
    };
    const connection = () => Promise.resolve({ open: true } as const);
    const deps = fakeDependencies({ now: () => NOON, messaging: { send, connection } });
    await sendMessage({ db, config: LOCAL_CONFIG, deps, log, messageId: "m1" });
    expect(isChanged).toBe(true);
    return { ...(await message()), to };
  };
  const NOT_AGREED = { state: "skipped", last_error: "no consent to its kind of message", attempts: 0, to: [] };
  const noTo = (purpose: "whatsapp_visits" | "whatsapp_launches") => () =>
    aConsent("p", { purpose, granted: 0, created_at: NOON.toISOString() });

  it.each(PROMOTES)("%s is not sent where a call is read with a wish that we stop", async (kind) => {
    const called = async () => {
      await aCallTo("p", { state: "placed" }, later(NOON, -30));
      await wish();
    };
    expect(await sentAs(kind, called)).toMatchObject(NOT_AGREED);
  });

  it.each(PROMOTES)("%s is not sent where they take back their consent to it", async (kind) => {
    expect(await sentAs(kind, noTo("whatsapp_launches"))).toMatchObject(NOT_AGREED);
  });

  it.each(PROMOTES)("%s is sent where they take back another", async (kind) => {
    expect(await sentAs(kind, noTo("whatsapp_visits"))).toMatchObject({ state: "sent", to: ["+919810000001"] });
  });

  it.each(PROMOTES)("%s is not sent to one erased", async (kind) => {
    const erased = () => run("UPDATE people SET erased_at = ?1", NOON.toISOString());
    expect(await sentAs(kind, erased)).toMatchObject({ state: "skipped", last_error: "person erased", to: [] });
  });

  it.each(PROMOTES)("%s waits where another call is placed", async (kind) => {
    const placed = () => aCallTo("p", { state: "placing" }, NOON);
    expect(await sentAs(kind, placed)).toMatchObject({ state: "queued", attempts: 0, to: [] });
    expect(await due()).toBe(NEXT_OPENING);
  });

  /** Noted by staff as not to be contacted, while their consent stands. */
  const noted = async () => {
    await run("UPDATE people SET contactable = 0");
    await run(
      `INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES ('p', 1, ?1)
       ON CONFLICT DO UPDATE SET lost_no_contact = 1`,
      NOON.toISOString(),
    );
  };
  it("one a call held is not sent where they are noted as not to be contacted, though they agree", async () => {
    const after = await sentAs("cohort_message", noted, NEXT_OPENING);
    expect(after).toMatchObject({ state: "skipped", last_error: "they asked not to be contacted", to: [] });
  });

  it("one no call held goes by their consent alone, as ever", async () => {
    expect(await sentAs("cohort_message", noted)).toMatchObject({ state: "sent" });
  });

  it("is left to whoever has it where another delivery claims it first", async () => {
    const taken = () => run("UPDATE outbound_messages SET sending_at = ?1", NOON.toISOString());
    expect(await sentAs("cohort_message", taken)).toMatchObject({ state: "queued", attempts: 0, to: [] });
  });
});

describe.each(["cohort_message", "launch_alert", "fit_nudge"] as const)("%s, as its call is read", (kind) => {
  const MOST_READS = 16;
  it.each(Array.from({ length: MOST_READS }, (_, nth) => nth))(
    "is not sent where the wish comes just before the sender's read %d",
    async (nth) => {
      await queued(kind, later(NOON, -1));
      await aCallTo("p", { state: "placed" }, later(NOON, -30));
      const { db, reads } = writtenBefore((each) => each === nth, wish);
      const deps = fakeDependencies({ now: () => NOON });
      await sendMessage({ db, config: LOCAL_CONFIG, deps, log, messageId: "m1" });
      expect((await message())?.state).not.toBe("sent");
      expect(reads()).toBeLessThan(MOST_READS);
    },
  );
});

describe("what does not wait", () => {
  /** Tomorrow's, but two hours on for the message that goes then. */
  const next = (kind: MessageKind) =>
    aVisit({
      ...{ id: "next", person_id: "p", type: "consultation", status: "scheduled", technician_id: "t1" },
      ...{
        first_seen_at: later(NOON, -24 * 60).toISOString(),
        window_start: later(NOON, (kind === "consultation_soon" ? 2 : 24) * 60).toISOString(),
      },
    });
  const sentWhileUnread = async (kind: MessageKind) => {
    await next(kind);
    await run(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('m1', ?1, 'p', ?2, 'appointment', 'next', 'queued', ?1)`,
      ...[NOON.toISOString(), kind],
    );
    await aCallTo("p", { state: "placing" }, later(NOON, -30));
    await send(NOON);
    return message();
  };

  // One about nothing on record is skipped, as ever; none is left queued.
  it.each(MESSAGE_KINDS.filter((kind) => !waitsForCalls(kind)))("%s is dealt with at once", async (kind) => {
    expect((await sentWhileUnread(kind))?.state).not.toBe("queued");
  });

  it.each([
    ...(["consultation_confirmation", "visit_reminder", "reschedule_confirmation", "visit_moved"] as const),
    ...(["arrival_notice", "consultation_soon", "hair_questions", "nothing_to_pay"] as const),
    ...(["consultation_exists", "book_in_app", "messages_stopped"] as const),
  ])("%s is sent", async (kind) => {
    expect(await sentWhileUnread(kind)).toMatchObject({ state: "sent" });
  });
});
