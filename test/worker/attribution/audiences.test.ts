// The Converted clients lists (ADR 0355): a client whose first fit is paid added once, by the next run, to Google's
// and Meta's lists of our clients; never a test record, one who asked us to stop, or a first fit from before sending
// began; taken off again when they are erased or ask us to stop; each platform's failures tried again or held on their
// own, never holding up a conversion (each platform's request as it leaves is in audience-requests.test.ts). Every
// name and number here is made up.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stopSharing } from "../../../src/domain/attribution/attribution.ts";
import { sendAudiences } from "../../../src/domain/attribution/audiences.ts";
import { conversionUpkeep } from "../../../src/domain/attribution/conversion-upkeep.ts";
import { sendConversions } from "../../../src/domain/attribution/conversion-sends.ts";
import { googlePhoneHash, metaPhoneHash } from "../../../src/lib/ad-match.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import {
  createStubAudience,
  STUB_AUDIENCE_ANSWER,
  STUB_AUDIENCE_CALLS,
} from "../../../src/providers/audiences/stub.ts";
import { createStubConversions, STUB_SENT } from "../../../src/providers/conversions/stub.ts";
import { aPayment, aPerson, aVisit } from "../fixtures/index.ts";
import { eraseByMobile, markDatabase, NOW } from "../helpers.ts";

const MINUTE = 60_000;
const log = createLogger();
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

const lists = () => ({ google: createStubAudience("google", log), meta: createStubAudience("meta", log) });

let alerts: { raised: string[]; resolved: string[] };

/** One run of the audiences job, as the cron makes it every five minutes. */
const run = (now = NOW, sendsFrom: string | null = null) =>
  sendAudiences(env.DB, lists(), {
    now,
    budget: createCallBudget(100),
    log,
    sendsFrom,
    alerts: {
      alertOnce: (raised) => {
        alerts.raised.push(raised.key);
        return Promise.resolve();
      },
      resolveAlert: (key) => {
        alerts.resolved.push(key);
        return Promise.resolve();
      },
    },
  });

const members = async () =>
  (
    await env.DB.prepare(
      `SELECT platform, state, error, member_hash, tries, added_at IS NOT NULL AS added, removed_at IS NOT NULL AS removed
       FROM audience_members ORDER BY platform`,
    ).all()
  ).results;

async function client(mobile: string, testRecord = false) {
  const { id = "" } = await aPerson({ mobile_e164: mobile, test_record: testRecord ? 1 : 0 });
  return id;
}

const upkeep = (personId: string) =>
  env.DB.batch(
    conversionUpkeep(env.DB, "SELECT value FROM json_each(?1)", JSON.stringify([personId]), NOW.toISOString()),
  );

/** A visit of the type given, done two days before NOW, and paid for when it was done. */
async function paidVisit(personId: string, type: "first_fit" | "service" | "consultation", daysAgo = 2) {
  const start = later(-daysAgo * 24 * 60).toISOString();
  const { id: visit = "" } = await aVisit({ person_id: personId, type, status: "completed", window_start: start });
  if (type !== "consultation") {
    await aPayment({
      person_id: personId,
      appointment_id: visit,
      amount: 354_000,
      amount_ex_gst: 300_000,
      captured_at: start,
    });
  }
  await upkeep(personId);
}

beforeEach(async () => {
  alerts = { raised: [], resolved: [] };
  await markDatabase();
});

afterEach(() => {
  STUB_AUDIENCE_ANSWER.google = null;
  STUB_AUDIENCE_ANSWER.meta = null;
  STUB_AUDIENCE_CALLS.length = 0;
  STUB_SENT.length = 0;
});

describe("a client whose first fit is paid", () => {
  it("is on both lists by the next run, by their number hashed as each platform takes it", async () => {
    const id = await client("+919810000041");
    await paidVisit(id, "first_fit");
    expect(await members()).toEqual([
      { platform: "google", state: "pending", error: null, member_hash: null, tries: 0, added: 0, removed: 0 },
      { platform: "meta", state: "pending", error: null, member_hash: null, tries: 0, added: 0, removed: 0 },
    ]);

    await run();

    const google = await googlePhoneHash("+919810000041");
    const meta = await metaPhoneHash("+919810000041");
    expect(STUB_AUDIENCE_CALLS).toEqual([
      { platform: "google", adding: true, hash: google },
      { platform: "meta", adding: true, hash: meta },
    ]);
    expect(await members()).toEqual([
      { platform: "google", state: "added", error: null, member_hash: google, tries: 0, added: 1, removed: 0 },
      { platform: "meta", state: "added", error: null, member_hash: meta, tries: 0, added: 1, removed: 0 },
    ]);
  });

  it("is added once, however often their visits are written or they pay again", async () => {
    const id = await client("+919810000042");
    await paidVisit(id, "first_fit", 30);
    await run();
    await upkeep(id);
    await paidVisit(id, "service");
    await run(later(5));

    expect(STUB_AUDIENCE_CALLS.filter((call) => call.adding)).toHaveLength(2);
    expect(await members()).toHaveLength(2);
  });

  it("is added though a list fails while the conversions go, and a failing list holds up no conversion", async () => {
    const id = await client("+919810000043");
    await paidVisit(id, "first_fit");
    STUB_AUDIENCE_ANSWER.meta = { kind: "retry", error: "503 Meta is down" };
    await run();
    await sendConversions(
      env.DB,
      { meta: createStubConversions("meta", log), google: createStubConversions("google", log) },
      {
        now: NOW,
        budget: createCallBudget(100),
        log,
        bookingPage: "https://maneman.test/book",
        sendsFrom: null,
        alerts: { alertOnce: () => Promise.resolve(), resolveAlert: () => Promise.resolve() },
      },
    );

    expect(STUB_SENT.map((sent) => `${sent.platform} ${sent.conversion.event}`)).toContain("meta first_fit_paid");
    expect(await members()).toMatchObject([
      { platform: "google", state: "added" },
      { platform: "meta", state: "pending", error: "503 Meta is down", tries: 1 },
    ]);
    STUB_AUDIENCE_ANSWER.meta = null;
    await run(later(1));
    expect(await members()).toMatchObject([{ state: "added" }, { state: "added", error: null }]);
  });
});

describe("a client who joins no list", () => {
  it("is one with a consultation or a service paid but no first fit", async () => {
    const id = await client("+919810000044");
    await paidVisit(id, "consultation");
    await paidVisit(id, "service");
    await run();
    expect(await members()).toEqual([]);
  });

  it("is a test record, or one who asked us to stop, kept as skipped with why", async () => {
    await paidVisit(await client("+919810000045", true), "first_fit");
    const stopped = await client("+919810000046");
    await stopSharing(env.DB, {
      personId: stopped,
      actor: { kind: "staff", id: "care@maneman.test" },
      requestId: "r-1",
      now: NOW,
    });
    await paidVisit(stopped, "first_fit");
    await run();

    expect(STUB_AUDIENCE_CALLS).toEqual([]);
    const reasons = await env.DB.prepare("SELECT DISTINCT state, error FROM audience_members ORDER BY error").all();
    expect(reasons.results).toEqual([
      { state: "skipped", error: "sharing_stopped" },
      { state: "skipped", error: "test_record" },
    ]);
  });

  it("is one whose first fit came before sending began", async () => {
    await paidVisit(await client("+919810000047"), "first_fit");
    await run(NOW, later(-24 * 60).toISOString());

    expect(STUB_AUDIENCE_CALLS).toEqual([]);
    expect(await members()).toMatchObject([
      { state: "skipped", error: "before_release" },
      { state: "skipped", error: "before_release" },
    ]);
  });
});

describe("a client on the lists", () => {
  it("is taken off both when erased, by the hash each was given, which then goes", async () => {
    const id = await client("+919810000048");
    await paidVisit(id, "first_fit");
    await run();
    const given = STUB_AUDIENCE_CALLS.map((call) => call.hash);
    await eraseByMobile("+919810000048");
    expect(await members()).toMatchObject([{ state: "removing" }, { state: "removing" }]);

    await run(later(5));

    expect(STUB_AUDIENCE_CALLS.filter((call) => !call.adding).map((call) => call.hash)).toEqual(given);
    expect(await members()).toEqual([
      { platform: "google", state: "removed", error: null, member_hash: null, tries: 0, added: 1, removed: 1 },
      { platform: "meta", state: "removed", error: null, member_hash: null, tries: 0, added: 1, removed: 1 },
    ]);
  });

  it("is taken off when they ask us to stop, and one still to be added never is", async () => {
    const added = await client("+919810000049");
    await paidVisit(added, "first_fit");
    await run();
    const waiting = await client("+919810000050");
    await paidVisit(waiting, "first_fit");
    for (const personId of [added, waiting]) {
      await stopSharing(env.DB, {
        personId,
        actor: { kind: "staff", id: "care@maneman.test" },
        requestId: "r",
        now: NOW,
      });
    }
    await run(later(5));

    expect(STUB_AUDIENCE_CALLS.filter((call) => !call.adding)).toHaveLength(2);
    const states = await env.DB.prepare(
      "SELECT person_id = ?1 AS was_added, state, error FROM audience_members ORDER BY was_added DESC, platform",
    )
      .bind(added)
      .all();
    expect(states.results).toEqual([
      { was_added: 1, state: "removed", error: null },
      { was_added: 1, state: "removed", error: null },
      { was_added: 0, state: "skipped", error: "sharing_stopped" },
      { was_added: 0, state: "skipped", error: "sharing_stopped" },
    ]);
  });
});

describe("a list that fails", () => {
  it("is tried again after 1, 5, 30, 120 and 720 minutes, then an add is given up, its words kept", async () => {
    await paidVisit(await client("+919810000051"), "first_fit");
    STUB_AUDIENCE_ANSWER.google = { kind: "retry", error: "503 Google is down" };
    let at = 0;
    for (const wait of [0, 1, 5, 30, 120, 720]) {
      at += wait;
      await run(later(at));
    }
    expect(STUB_AUDIENCE_CALLS.filter((call) => call.platform === "google")).toHaveLength(6);
    expect(await members()).toMatchObject([
      { platform: "google", state: "failed", error: "503 Google is down", member_hash: null, tries: 6 },
      { platform: "meta", state: "added" },
    ]);
  });

  it("never gives up taking a client off", async () => {
    const id = await client("+919810000052");
    await paidVisit(id, "first_fit");
    await run();
    await eraseByMobile("+919810000052");
    STUB_AUDIENCE_ANSWER.meta = { kind: "retry", error: "503 Meta is down" };
    let at = 0;
    for (const wait of [0, 1, 5, 30, 120, 720, 720]) {
      at += wait;
      await run(later(at));
    }
    expect(await members()).toMatchObject([
      { platform: "google", state: "removed" },
      { platform: "meta", state: "removing", tries: 7 },
    ]);
  });

  it("refusing our account holds every member an hour, a try not spent, and tells ops once until one goes", async () => {
    await paidVisit(await client("+919810000053"), "first_fit");
    await paidVisit(await client("+919810000054"), "first_fit");
    STUB_AUDIENCE_ANSWER.meta = { kind: "held", error: "403 190 token expired" };
    await run();
    await run(later(30));

    expect(STUB_AUDIENCE_CALLS.filter((call) => call.platform === "meta")).toHaveLength(1);
    expect(alerts.raised).toEqual(["audiences_held:meta"]);
    const held = await env.DB.prepare(
      "SELECT state, tries, next_at FROM audience_members WHERE platform = 'meta' ORDER BY created_at",
    ).all();
    expect(held.results).toEqual([
      { state: "pending", tries: 0, next_at: later(60).toISOString() },
      { state: "pending", tries: 0, next_at: later(60).toISOString() },
    ]);

    STUB_AUDIENCE_ANSWER.meta = null;
    await run(later(60));
    expect(alerts.resolved).toContain("audiences_held:meta");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audience_members WHERE state = 'added'").first()).toEqual({
      n: 4,
    });
  });
});
