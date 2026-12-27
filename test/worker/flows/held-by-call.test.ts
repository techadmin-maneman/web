// A flow's messages to somebody we may have rung, with no word yet of what they said (src/domain/flows/step-kinds.ts):
// one that promotes waits until the call is read or Care have reached them, as they may have asked us to stop, and what
// tells of their visits goes. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { markDatabase } from "../basics.ts";
import { aCallTo, MAY_HOLD_A_WISH, run, type Rung } from "../calls/someone-to-call.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { aboutTheirVisit, added, passAll } from "../messages/own-message-fixtures.ts";
import { nudgeOwnPatch, remindOfCredits, remindOfDemosSoon, remindOfTomorrow } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999993";
const ANOTHER = "99999999-9999-4999-8999-999999999994";
const MINUTE = 60_000;
const DAY = 24 * 60;
/** An evening at six in India: the reminder hour, and three days after they were welcomed. */
const EVENING = new Date("2026-09-21T12:30:00.000Z");
const later = (minutes: number) => new Date(EVENING.getTime() + minutes * MINUTE);
const before = (minutes: number) => later(-minutes);
const LONG_AGO = "2026-09-01T06:30:00.000Z";

const reached = (at: Date) =>
  run(
    `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
     VALUES ('l-1', ?1, 'call', 'spoke', 'ops@maneman.in', ?2)`,
    PERSON,
    at.toISOString(),
  );
/** Another brand's patch of theirs, and our welcome of three days ago. */
async function wornAndWelcomed() {
  await run(
    "INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES (?1, ?1, 'mono', ?2)",
    PERSON,
    LONG_AGO,
  );
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('w', ?1, ?2, 'own_patch_welcome', 'person', ?2, 'sent', ?1)`,
    before(3 * DAY).toISOString(),
    PERSON,
  );
}
beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000093", contactable: 0 });
  await aPerson({ id: ANOTHER, mobile_e164: "+919810000094" });
  await aConsent(PERSON, { purpose: "whatsapp_visits", created_at: LONG_AGO });
});

describe("what promotes", () => {
  const goes = async (at = EVENING) => (await nudgeOwnPatch(at, 3, 18)).length === 1;
  beforeEach(async () => {
    await aConsent(PERSON, { purpose: "whatsapp_launches", created_at: LONG_AGO });
    await wornAndWelcomed();
  });

  describe.each(MAY_HOLD_A_WISH)("where %s", (_what, call) => {
    it.each([20, 2 * DAY])("waits, %d minutes on, and goes once Care have reached them", async (ago) => {
      await aCallTo(PERSON, call, before(ago));
      expect([await goes(), await goes(later(1))]).toEqual([false, false]);
      const isWritten = await env.DB.prepare("SELECT 1 FROM flow_steps_done WHERE kind = 'message'").first();
      expect(isWritten).toBeNull();
      await reached(later(2));
      expect(await goes(later(3))).toBe(true);
    });
  });

  it.each<readonly [string, Rung, string]>([
    ["is not placed yet", { state: "due" }, PERSON],
    ["was taken by nobody", { state: "ended", result: "no_answer", seconds: 0 }, PERSON],
    ["did not connect", { state: "ended", result: "failed", seconds: 0 }, PERSON],
    ["was read, and they said nothing of it", { state: "ended", result: "done", seconds: 40 }, PERSON],
    ["was to somebody else", { state: "placing" }, ANOTHER],
  ])("goes where the call %s", async (_what, call, to) => {
    await aCallTo(to, call, before(20));
    expect(await goes()).toBe(true);
  });

  it("goes once the call is read, and never where they asked us on it to stop", async () => {
    await aCallTo(PERSON, { state: "placing" }, before(20));
    expect(await goes()).toBe(false);
    await run("UPDATE calls SET state = 'ended', ended_at = placed_at, result = 'asked_not_to_be_called', seconds = 9");
    await env.DB.batch(
      toldToStop(env.DB, { personId: PERSON, source: "on_call", requestId: "made-up", now: later(1) }),
    );
    await nudgeOwnPatch(later(2), 3, 18);
    const said = await env.DB.prepare(
      "SELECT 1 FROM flow_steps_done WHERE kind = 'message' AND result = 'sent'",
    ).first();
    expect(said).toBeNull();
  });
});

describe.each(MAY_HOLD_A_WISH)("what tells of their visits goes as ever where %s", (_what, call) => {
  beforeEach(async () => {
    await aCallTo(PERSON, call, before(5 * DAY));
  });
  const booked = (type: "consultation" | "service", minutes: number) =>
    aVisit({
      ...{ person_id: PERSON, technician_id: "t1", type, status: "scheduled" },
      ...{ window_start: later(minutes).toISOString(), first_seen_at: LONG_AGO },
    });

  it("the evening before, once", async () => {
    await booked("service", DAY);
    expect(await remindOfTomorrow(EVENING)).toHaveLength(1);
    expect(await remindOfTomorrow(later(60))).toEqual([]);
  });

  it("two hours before", async () => {
    await booked("consultation", 120);
    expect(await remindOfDemosSoon(EVENING, new Set<never>())).toHaveLength(1);
  });
});

describe.each(MAY_HOLD_A_WISH)("what tells of no visit booked waits where %s", (_what, call) => {
  it("a month before their credits end, and goes once Care have reached them", async () => {
    const expiresAt = new Date("2026-10-21T18:29:59.999Z");
    const now = new Date("2026-01-05T12:30:00.000Z");
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now, expiresAt }).run();
    await aCallTo(PERSON, call, before(20));
    expect(await remindOfCredits(EVENING)).toEqual([]);
    await reached(later(1));
    expect(await remindOfCredits(later(2))).toHaveLength(1);
  });
});

describe("a stop said on a call, once on record", () => {
  const theStep = () =>
    env.DB.prepare("SELECT result FROM flow_steps_done WHERE kind = 'message'").first<string>("result");
  beforeEach(() =>
    env.DB.batch(toldToStop(env.DB, { personId: PERSON, requestId: "made-up", now: before(60), source: "on_call" })),
  );

  it("leaves what tells of a visit booked", async () => {
    await aVisit({
      ...{ person_id: PERSON, technician_id: "t1", type: "service", status: "scheduled" },
      ...{ window_start: later(DAY).toISOString(), first_seen_at: LONG_AGO },
    });
    await remindOfTomorrow(EVENING);
    expect(await theStep()).toBe("sent");
  });

  it("stops what tells of no visit booked", async () => {
    const expiresAt = new Date("2026-10-21T18:29:59.999Z");
    const now = new Date("2026-01-05T12:30:00.000Z");
    await grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now, expiresAt }).run();
    await remindOfCredits(EVENING);
    expect(await theStep()).toBe("not_sent");
  });
});

it("a wish told to staff, once on record, stops what tells of their visits too", async () => {
  await aVisit({
    ...{ person_id: PERSON, technician_id: "t1", type: "service", status: "scheduled" },
    ...{ window_start: later(DAY).toISOString(), first_seen_at: LONG_AGO },
  });
  const said = { personId: PERSON, requestId: "made-up", now: before(60) };
  await env.DB.batch(toldToStop(env.DB, { ...said, source: "told_staff", staff: { kind: "staff", id: "ops" } }));
  await remindOfTomorrow(EVENING);
  const step = await env.DB.prepare("SELECT result FROM flow_steps_done WHERE kind = 'message'").first("result");
  expect(step).toBe("not_sent");
});

/** The words of a message of the code's, in every flow that sends it, changed to ops' own about a visit. */
async function inOpsWords(template: string) {
  const id = await added(aboutTheirVisit());
  await run("UPDATE message_wordings SET name = 'words_w1' WHERE message = ?1", id);
  await passAll(id);
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT v.flow_id, v.version + 1, v.live_at, ?1, replace(v.definition, ?2, ?3) FROM flow_versions v
     WHERE instr(v.definition, ?2) > 0
       AND v.version = (SELECT MAX(last.version) FROM flow_versions last WHERE last.flow_id = v.flow_id)`,
    ...[ENGINE, `"${template}"`, `"${id}"`],
  );
}

describe.each(MAY_HOLD_A_WISH)("ops' own words about a visit, where %s", (_what, call) => {
  beforeEach(async () => {
    await aCallTo(PERSON, call, before(20));
  });

  it("go while theirs is ahead", async () => {
    await inOpsWords("visit_reminder_v1");
    await aVisit({
      ...{ person_id: PERSON, technician_id: "t1", type: "service", status: "scheduled" },
      ...{ window_start: later(DAY).toISOString(), first_seen_at: LONG_AGO },
    });
    expect(await remindOfTomorrow(EVENING)).toHaveLength(1);
  });

  it("wait where their flow is about none, and go once Care have reached them", async () => {
    await aConsent(PERSON, { purpose: "whatsapp_launches", created_at: LONG_AGO });
    await wornAndWelcomed();
    await inOpsWords("own_patch_nudge_v1");
    expect(await nudgeOwnPatch(EVENING, 3, 18)).toEqual([]);
    await reached(later(2));
    expect(await nudgeOwnPatch(later(3), 3, 18)).toHaveLength(1);
  });
});
