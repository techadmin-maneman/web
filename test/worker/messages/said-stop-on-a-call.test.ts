// What still goes to someone who asked us to stop on a call (docs/decisions/0441-calls-in-the-flows.md, point 7): the
// messages of a visit that is booked, and what they are owed. The rest under the visits consent is stopped as it is sent,
// whoever wrote it. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MessageKind } from "../../../src/config/message-kinds.ts";
import { formPerson } from "../../../src/domain/booking/form-person.ts";
import { leadNumberProved } from "../../../src/domain/booking/public-lead.ts";
import { leadStopStatements } from "../../../src/domain/leads/stopped.ts";
import { refusedOnCall } from "../../../src/domain/messages/said-on-a-call.ts";
import { stopByReply, toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase } from "../basics.ts";
import { chanceOf } from "../calls/agents-by-chance.ts";
import { run } from "../calls/someone-to-call.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { log, message } from "./messaging-fixtures.ts";

const PERSON = "p";
const MOBILE = "+919810000001";
const NOON = new Date("2026-09-21T06:30:00.000Z");
const DAY = 24 * 60;
const later = (minutes: number) => new Date(NOON.getTime() + minutes * 60_000);
const NOT_AGREED = { state: "skipped", last_error: "no consent to its kind of message", attempts: 0 };

const queued = (kind: MessageKind, about: string, at = NOON) =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('m1', ?1, 'p', ?2, 'appointment', ?3, 'queued', ?1)`,
    ...[at.toISOString(), kind, about],
  );
/** One message, as the sender leaves it. */
async function sent(kind: MessageKind, about: string, now = NOON) {
  await queued(kind, about, now);
  await sendMessage({
    ...{ db: env.DB, config: LOCAL_CONFIG, log, messageId: "m1" },
    deps: fakeDependencies({ now: () => now }),
  });
  const row = await message();
  await run("DELETE FROM outbound_messages");
  return row;
}
const booked = (id: string, change: Parameters<typeof aVisit>[0] = {}) =>
  aVisit({
    ...{ id, person_id: PERSON, type: "consultation", status: "scheduled", technician_id: "t1" },
    ...{ first_seen_at: later(-2 * DAY).toISOString(), window_start: later(DAY).toISOString() },
    ...change,
  });
const said = (at: Date) => ({ personId: PERSON, requestId: "made-up", now: at });
const saysStopOnACall = (at = later(-60)) => env.DB.batch(toldToStop(env.DB, { ...said(at), source: "on_call" }));
/** What stops our calls to a lead, beside any stop of theirs. */
const asksNoCalls = async (at: Date) => env.DB.batch(await leadStopStatements(env.DB, { personId: PERSON, now: at }));
/** Whoever has the number types it on the site, and proves nothing. */
const typesIt = (at: Date) =>
  env.DB.batch(
    formPerson(env.DB, {
      ...{ knownId: PERSON, mobile: MOBILE, name: "Arjun Mehta", testRecord: false, ipHash: null, proved: false },
      ...({ purpose: "whatsapp_visits", notice: "made-up", source: "site_booking", now: at } as const),
    }).statements,
  );
/** What a visit booked in the app, or one made to order asked for there, does to an ask not to be contacted. */
const booksInTheApp = () => run("UPDATE people SET contactable = 1 WHERE id = ?1", PERSON);
const agrees = (purpose: "whatsapp_visits" | "whatsapp_launches", at: Date) =>
  aConsent(PERSON, { purpose, created_at: at.toISOString() });

/** The credits an invite gave them, which a message of no flow's tells of. */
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
  await insertPerson(PERSON, MOBILE, "Arjun Mehta");
  await agrees("whatsapp_visits", later(-3 * DAY));
  await agrees("whatsapp_launches", later(-3 * DAY));
  await aTechnician({ id: "t1" });
});

describe("a visit's own messages, after a stop said on a call", () => {
  it.each(["consultation_confirmation", "visit_reminder", "visit_moved", "arrival_notice", "hair_questions"] as const)(
    "%s goes, for one booked before it",
    async (kind) => {
      await booked("next");
      await saysStopOnACall();
      expect(await sent(kind, "next")).toMatchObject({ state: "sent" });
    },
  );

  it("go for one booked after it", async () => {
    await saysStopOnACall(later(-60));
    await booked("next", { first_seen_at: later(-30).toISOString() });
    expect(await sent("visit_reminder", "next")).toMatchObject({ state: "sent" });
  });

  it("go no more once it is called off", async () => {
    await saysStopOnACall();
    await booked("next", { status: "cancelled" });
    expect(await sent("visit_reminder", "next")).toMatchObject({ state: "skipped" });
  });

  it.each<readonly [string, () => Promise<unknown>]>([
    ["on WhatsApp", () => stopByReply(env.DB, { mobileE164: MOBILE, ...said(later(-30)) }, () => Promise.resolve([]))],
    [
      "to staff",
      () =>
        env.DB.batch(
          toldToStop(env.DB, { ...said(later(-30)), source: "told_staff", staff: { kind: "staff", id: "ops" } }),
        ),
    ],
  ])("stop too where they say it %s, before the call or after it", async (_way, alsoSay) => {
    await booked("next");
    await alsoSay();
    expect(await sent("visit_reminder", "next")).toMatchObject({ state: "skipped" });
    await saysStopOnACall(later(-20));
    expect(await sent("visit_reminder", "next")).toMatchObject({ state: "skipped" });
  });
});

describe("what is about no visit booked, after a stop said on a call", () => {
  beforeEach(async () => {
    await booked("done", { status: "completed", window_start: later(-2 * DAY).toISOString() });
  });

  it.each(["consultation_follow_up", "first_check_in", "second_check_in", "fit_aftercare"] as const)(
    "%s is not sent, though another visit is booked",
    async (kind) => {
      await booked("next");
      expect(await sent(kind, "done")).toMatchObject({ state: "sent" });
      await saysStopOnACall();
      expect(await sent(kind, "done")).toMatchObject(NOT_AGREED);
    },
  );

  it("a friend's credits, which no flow tells of, are not told", async () => {
    await anInvite();
    expect(await sent("friend_credited", "p")).toMatchObject({ state: "sent" });
    await saysStopOnACall();
    expect(await sent("friend_credited", "p")).toMatchObject(NOT_AGREED);
  });

  it("goes again once they say yes to visit messages since, and calls stay stopped", async () => {
    await saysStopOnACall();
    await agrees("whatsapp_visits", later(-30));
    expect(await sent("first_check_in", "done")).toMatchObject({ state: "sent" });
    expect(await env.DB.prepare("SELECT source FROM call_stops").first("source")).toBe("on_call");
  });

  it("does not go where the stop is said again after that yes", async () => {
    await saysStopOnACall(later(-60));
    await agrees("whatsapp_visits", later(-30));
    await saysStopOnACall(later(-20));
    expect(await sent("first_check_in", "done")).toMatchObject(NOT_AGREED);
  });
});

it.each([1, 2, 3, 4, 5, 6, 7, 8])(
  "their last word decides, in whatever order they stop us and say yes, and a visit is booked or called off: seed %d",
  async (seed) => {
    const next = chanceOf(seed);
    await booked("done", { status: "completed", window_start: later(-2 * DAY).toISOString() });
    await booked("next");
    let [agreed, stoppedOnCall, isBooked, asked] = [true, false, true, false];
    const turns = {
      onACall: async (at: Date) => {
        await saysStopOnACall(at);
        await asksNoCalls(at);
        [stoppedOnCall, asked] = [true, true];
      },
      onWhatsApp: async (at: Date) => {
        await stopByReply(env.DB, { mobileE164: MOBILE, ...said(at) }, () => Promise.resolve([]));
        await asksNoCalls(at);
        [agreed, asked] = [false, true];
      },
      typed: async (at: Date) => {
        await typesIt(at);
        agreed ||= !asked;
      },
      booksInTheApp: async () => {
        await booksInTheApp();
        asked = false;
      },
      toStaff: async (at: Date) => {
        const staff = { kind: "staff", id: "ops" } as const;
        await env.DB.batch(toldToStop(env.DB, { ...said(at), source: "told_staff", staff }));
        agreed = false;
      },
      yes: async (at: Date) => {
        await agrees("whatsapp_visits", at);
        [agreed, stoppedOnCall] = [true, false];
      },
      visit: async () => {
        isBooked = !isBooked;
        await run("UPDATE appointments SET status = ?1 WHERE id = 'next'", isBooked ? "scheduled" : "cancelled");
      },
    };
    const names = Object.keys(turns) as (keyof typeof turns)[];
    const past: string[] = [];
    for (let turn = 0; turn < 25; turn += 1) {
      const name = names[Math.floor(next() * names.length)] ?? "yes";
      past.push(name);
      await turns[name](later(-60 + turn));
      const states = [await sent("visit_reminder", "next"), await sent("first_check_in", "done")];
      const goes = states.map((row) => row?.state === "sent");
      expect({ past, goes }).toEqual({ past, goes: [agreed && isBooked, agreed && !stoppedOnCall] });
    }
  },
);

describe("a lead with a visit booked, who says it on a call and whose number is then typed on the site", () => {
  const types = async () => {
    await typesIt(later(-30));
    await aLead(PERSON, { source: "form", created_at: later(-30).toISOString() });
  };
  beforeEach(async () => {
    await booked("next");
    await saysStopOnACall();
    await asksNoCalls(later(-60));
  });

  it("gets them all again by a yes of their own in the app, and still no call", async () => {
    await agrees("whatsapp_visits", later(-30));
    expect(await sent("first_check_in", "next")).toMatchObject({ state: "sent" });
    expect(await env.DB.prepare("SELECT contactable FROM people WHERE id = ?1").bind(PERSON).first("contactable")).toBe(
      0,
    );
    // Nor is that yes taken back by whoever types the number after it.
    await typesIt(later(-20));
    expect(await sent("first_check_in", "next")).toMatchObject({ state: "sent" });
  });

  it("gets no other by a visit booked in the app after somebody typed the number", async () => {
    await types();
    await booksInTheApp();
    expect(await sent("visit_reminder", "next")).toMatchObject({ state: "sent" });
    expect(await sent("first_check_in", "next")).toMatchObject(NOT_AGREED);
  });

  it("keeps the visit's messages and no other, until a code proves the number", async () => {
    await types();
    expect(await sent("visit_reminder", "next")).toMatchObject({ state: "sent" });
    expect(await sent("first_check_in", "next")).toMatchObject(NOT_AGREED);
    await leadNumberProved(env.DB, { personId: PERSON, ipHash: "the-code", now: later(-10) });
    expect(await sent("first_check_in", "next")).toMatchObject({ state: "sent" });
  });

  it("gets none by that code where they said no to messages on a call after the form", async () => {
    await types();
    await env.DB.batch(refusedOnCall(env.DB, { ...said(later(-20)), callId: "a-call" }));
    await leadNumberProved(env.DB, { personId: PERSON, ipHash: "the-code", now: later(-10) });
    const latest =
      "SELECT granted, source FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at DESC, rowid DESC";
    expect(await env.DB.prepare(latest).first()).toEqual({ granted: 0, source: "on_call" });
    expect(await sent("first_check_in", "next")).toMatchObject({ state: "skipped" });
  });

  it("gets neither where they had stopped our messages on WhatsApp too", async () => {
    await stopByReply(env.DB, { mobileE164: MOBILE, ...said(later(-50)) }, () => Promise.resolve([]));
    await types();
    expect(await sent("visit_reminder", "next")).toMatchObject({ state: "skipped" });
    expect(await sent("first_check_in", "next")).toMatchObject({ state: "skipped" });
  });
});
