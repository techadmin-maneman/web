// The free times for a demo, as the calling provider asks for them during a call (src/routes/hooks/call-bookings.ts): only for
// whoever the call is with, by our own record of it, and in time whatever fails. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { visit, IMRAN, SANA, technician } from "../booking/client-booking-fixtures.ts";
import { aHold, anOutcome } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, request, savedAddress } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { lineToUs } from "./line-to-us.ts";
import { approve } from "./made-up-agents.ts";
import { heldAt } from "./slow-database.ts";
import { aCallTo, after, MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";
import { LINES } from "./two-providers.ts";

const TOKEN = "a-calling-token-of-thirty-two-characters";
const ITS_ADDRESS = "13.126.9.249";
const NEW = "+919810000073";
const [[, make]] = LINES;
/** Monday 5 October is NOW, so times are offered from the day after. */
const [TUESDAY, FRIDAY] = ["2026-10-06", "2026-10-09"];
const SERVED = "122018";

interface Said {
  readonly day: string;
  readonly time: string;
  readonly said: string;
}
interface Answer {
  readonly answer: string;
  readonly times?: readonly Said[];
  readonly visit?: Said;
  readonly area?: string | null;
}

let logs: ReturnType<typeof captureLogs>;
beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await run(
    `INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at, area_named_by) VALUES
       ('${SERVED}', 'Sector 65', 'Gurgaon', 1, '2026-09-01', 'ops'), ('110017', 'Saket', 'Delhi', 0, NULL, 'ops')`,
  );
  await approve("calls_to_us", { books: "demo" });
  await run(
    `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version)
     SELECT 'calls_to_us', 'bolna', 'our-agent', 'live', MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us'`,
  );
});

/** Somebody calls us; what the provider hands back on that call. */
async function rings(from: string | null = MOBILE): Promise<string> {
  await lineToUs().rings("theirs", from);
  return `${(await env.DB.prepare("SELECT id FROM calls_to_us").first<string>("id")) ?? ""}.0`;
}
/** We call them, on the first try; what the provider hands back. */
async function calls(): Promise<string> {
  await approve("demo_booking", { books: "demo" });
  await aCallTo(PERSON, { state: "placed" }, NOW);
  await run(
    "UPDATE calls SET kind_id = 'demo_booking', kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'demo_booking')",
  );
  return "c-1.1";
}

interface By {
  readonly token?: string;
  readonly address?: string;
  readonly isOn?: boolean;
  readonly db?: D1Database;
}
const alerts: string[] = [];
async function asksWith(body: string, { token = TOKEN, address = ITS_ADDRESS, isOn = true, db }: By = {}) {
  const deps = fakeDependencies({
    now: () => NOW,
    calling: make().provider,
    alertOnce: ({ key }) => {
      alerts.push(key);
      return Promise.resolve();
    },
  });
  const settings = { apiKey: "k", fromNumber: null, webhookToken: isOn ? TOKEN : null, allowlist: [] };
  const response = await request(
    appFor("local", deps, { calling: settings }),
    "/api/hooks/calls/times",
    { method: "POST", body, headers: { Authorization: `Bearer ${token}`, "CF-Connecting-IP": address } },
    db === undefined ? {} : { DB: db },
  );
  return { status: response.status, body: await response.json<Answer>() };
}
const asks = async (reference: string, more: Readonly<Record<string, unknown>> = { pincode: SERVED }, by: By = {}) =>
  (await asksWith(JSON.stringify({ reference, ...more }), by)).body;
const CARE = { answer: "call_care" };

describe("who may ask", () => {
  it("is nobody until a token is set, and nobody by another token or from another address", async () => {
    alerts.splice(0);
    const body = JSON.stringify({ reference: await rings(), pincode: SERVED });
    expect((await asksWith(body, { isOn: false })).status).toBe(404);
    expect((await asksWith(body, { token: "another-token-of-thirty-two-characters" })).status).toBe(401);
    expect((await asksWith(body, { address: "203.0.113.9" })).status).toBe(401);
    expect(alerts).toEqual(["webhook_refused:calls", "call_lookup_address"]);
    expect((await asksWith(body)).body.answer).toBe("times");
  });

  it("is passed to Care past so many in an hour, or by what is no question", async () => {
    for (const body of ["", "[]", "{", '{"pincode":"122018"}', `{"reference":"${"a".repeat(20_000)}"}`])
      expect((await asksWith(body)).body).toEqual(CARE);
    const reference = await rings();
    await run(
      "INSERT INTO counters (scope, key, window_start, count) VALUES ('call_booking', 'all', '2026-10-05T11', 300)",
    );
    expect(await asks(reference)).toEqual(CARE);
  });
});

describe("whose call it is", () => {
  it("is answered of a call to us and of one we placed", async () => {
    expect((await asks(await rings())).answer).toBe("times");
    expect((await asks(await calls())).answer).toBe("times");
  });

  it.each([
    ["was settled", "UPDATE calls_to_us SET settled_at = '2026-10-05', mobile_e164 = NULL, ask_at = NULL"],
    ["began over half an hour ago", `UPDATE calls_to_us SET heard_at = '${after(-31).toISOString()}'`],
    ["is another provider's", "UPDATE calls_to_us SET provider = 'sparrow'"],
    ["was left to Care since", `UPDATE calls_to_us SET let_go_by = '${PERSON}'`],
    ["was nobody's to begin with", "UPDATE calls_to_us SET mobile_e164 = NULL"],
    ["is of a kind that books nothing", "UPDATE call_agents SET kind_version = 1"],
    ["is of a kind that only moves visits", "MOVES"],
  ])("is nobody's where a call to us %s", async (_, sql) => {
    const reference = await rings();
    if (sql === "MOVES") {
      await approve("calls_to_us", { books: "move" });
      await run("UPDATE calls_to_us SET kind_version = kind_version + 1");
    } else if (sql.startsWith("UPDATE call_agents")) await run("UPDATE calls_to_us SET kind_version = 1");
    else await run(sql);
    expect(await asks(reference)).toEqual(CARE);
  });

  it.each([
    ["is over", "UPDATE calls SET state = 'ended', result = 'done', ended_at = placed_at"],
    ["is another provider's", "UPDATE calls SET provider = 'sparrow'"],
    ["was placed over half an hour ago", `UPDATE calls SET placed_at = '${after(-31).toISOString()}'`],
    ["is on another try", "UPDATE calls SET tries = 2"],
    ["is to a number no longer theirs", "UPDATE calls SET number_left_at = '2026-10-05'"],
    ["is to somebody erased since", "UPDATE people SET erased_at = '2026-10-05'"],
    ["is of no kind", "UPDATE calls SET kind_id = NULL, kind_version = NULL"],
  ])("is nobody's where a call we placed %s", async (_, sql) => {
    const reference = await calls();
    await run(sql);
    expect(await asks(reference)).toEqual(CARE);
  });

  it("is nobody's by a reference of no call, or of one asked of as the other sort", async () => {
    const [toUs, placed] = [await rings(), await calls()];
    for (const reference of ["", "None", "%(reference)s", `${crypto.randomUUID()}.0`, toUs.replace(/0$/, "1"), "c-1.0"])
      expect(await asks(reference), reference).toEqual(CARE);
    expect(placed).toBe("c-1.1");
  });

  it("is Care's where the caller is on no record and may have been erased as they rang, or is one of the team", async () => {
    const reference = await rings(NEW);
    expect((await asks(reference)).answer).toBe("times");
    await run("UPDATE calls_to_us SET maybe_erased = 1");
    expect(await asks(reference)).toEqual(CARE);
    await run("UPDATE calls_to_us SET maybe_erased = 0");
    await run("UPDATE technicians SET mobile_e164 = ?1", NEW);
    expect(await asks(reference)).toEqual(CARE);
  });

  it("is of the record that stands where a caller's was merged into another, and Care's where the call was ours", async () => {
    const other = "55555555-5555-4555-8555-5555555555c9";
    await insertPerson(other, NEW, "Vikram Anand");
    const [toUs, placed] = [await rings(NEW), await calls()];
    await visit(PERSON, "service", "scheduled", "2026-10-09T06:00:00.000Z", IMRAN);
    expect((await asks(toUs)).answer).toBe("times");
    await run("UPDATE people SET merged_into = ?1 WHERE id = ?2", PERSON, other);
    expect((await asks(toUs)).answer).toBe("has_visit");
    expect((await asks(placed)).answer).toBe("has_visit");
    await run("UPDATE calls SET person_id = ?1", other);
    expect(await asks(placed)).toEqual(CARE);
  });
});

describe("who may have a demo", () => {
  it("offers none beside a visit to come of any kind, and says when that is", async () => {
    const reference = await rings();
    const its = { day: FRIDAY, time: "11:30", said: "Fri 9 Oct, 11:30 am" };
    const booked = await visit(PERSON, "service", "scheduled", "2026-10-09T06:00:00.000Z", IMRAN);
    expect(await asks(reference)).toEqual({ answer: "has_visit", visit: its });
    await run("UPDATE appointments SET status = 'cancelled' WHERE id = ?1", booked);
    const at = "2026-10-09T06:00:00.000Z";
    await aHold({
      person_id: PERSON,
      technician_id: IMRAN,
      type: "consultation",
      date: FRIDAY,
      starts_at: at,
      confirmed_at: at,
    });
    expect(await asks(reference)).toEqual({ answer: "has_visit", visit: its });
  });

  /** A visit of theirs that begun and was never closed. */
  const leftOpen = async (type: string, startsAt: string) => {
    const id = await visit(PERSON, type, "in_progress", startsAt, IMRAN);
    await anOutcome({ id, technicianId: IMRAN }, startsAt);
  };

  it("says the next visit's day, and never that of one left open from a day gone by", async () => {
    const reference = await rings();
    await leftOpen("service", "2026-09-28T06:00:00.000Z");
    expect((await asks(reference)).answer).toBe("times");
    await visit(PERSON, "service", "scheduled", "2026-10-09T06:00:00.000Z", IMRAN);
    expect((await asks(reference)).visit?.day).toBe(FRIDAY);
  });

  it("passes to Care somebody whose demo is left open, or paid for and not booked, from a day gone by", async () => {
    const reference = await rings();
    await leftOpen("consultation", "2026-10-04T06:00:00.000Z");
    expect(await asks(reference)).toEqual(CARE);
    await run("UPDATE appointments SET status = 'cancelled'");
    expect((await asks(reference)).answer).toBe("times");
    const at = "2026-09-20T06:00:00.000Z";
    await aHold({ person_id: PERSON, technician_id: IMRAN, type: "consultation", starts_at: at, confirmed_at: at });
    expect(await asks(reference)).toEqual(CARE);
  });

  it.each([
    ["later", "2026-10-07T06:00:00.000Z", "2026-10-09T06:00:00.000Z"],
    ["sooner", "2026-10-09T06:00:00.000Z", "2026-10-07T06:00:00.000Z"],
  ])("says where a visit moved %s goes, while the move is still to be booked", async (_, from, to) => {
    const moved = await visit(PERSON, "service", "scheduled", from, IMRAN);
    const hold = { person_id: PERSON, technician_id: IMRAN, moves_appointment_id: moved };
    await aHold({ ...hold, date: to.slice(0, 10), starts_at: to, confirmed_at: NOW.toISOString() });
    expect((await asks(await rings())).visit?.day).toBe(to.slice(0, 10));
  });

  it("passes to Care somebody who had a demo already", async () => {
    await technician(SANA, "Sana Mirza", "SM");
    await visit(PERSON, "consultation", "completed", "2026-09-01T06:30:00.000Z", SANA);
    expect(await asks(await rings())).toEqual(CARE);
  });
});

describe("where", () => {
  it("asks for a pincode where there is none, and takes nothing left unfilled for one", async () => {
    const reference = await rings(NEW);
    for (const pincode of [undefined, "", "None", "%(pincode)s", "12", null])
      expect(await asks(reference, { pincode }), String(pincode)).toEqual({ answer: "need_pincode" });
    for (const pincode of ["122 018", 122018, "122-018"])
      expect((await asks(reference, { pincode })).answer, String(pincode)).toBe("times");
  });

  it("says a place is not served, by its name where we have it, and one paused the same", async () => {
    const reference = await rings(NEW);
    expect(await asks(reference, { pincode: "110017" })).toEqual({ answer: "not_served", area: "Saket" });
    expect(await asks(reference, { pincode: "400050" })).toEqual({ answer: "not_served", area: null });
    await run("UPDATE serviceable_pincodes SET paused_until = '2026-11-01'");
    expect(await asks(reference)).toEqual({ answer: "not_served", area: "Sector 65" });
  });

  it("goes by their address before what they say, and by what they say before the pincode on their record", async () => {
    await run("UPDATE people SET pincode = '110017' WHERE id = ?1", PERSON);
    const reference = await rings();
    expect(await asks(reference, {})).toMatchObject({ answer: "not_served", area: "Saket" });
    expect((await asks(reference)).answer).toBe("times");
    await savedAddress(PERSON, SERVED);
    expect((await asks(reference, { pincode: "110017" })).answer).toBe("times");
  });
});

describe("which times", () => {
  const windowOf = (time: string) => (time < "12:00" ? "morning" : time < "16:00" ? "afternoon" : "evening");

  it("offers the next two, in different parts of a day, from tomorrow", async () => {
    const { answer, times = [] } = await asks(await rings());
    expect(answer).toBe("times");
    expect(times).toHaveLength(2);
    expect(times[0]?.day).toBe(TUESDAY);
    expect(times[0]?.said).toMatch(/^Tue 6 Oct, \d+(:\d\d)? (am|pm|noon)$/);
    expect(new Set(times.map(({ time }) => windowOf(time))).size).toBe(2);
  });

  it("offers a day asked for, eight times at most, its first and last among them", async () => {
    const { answer, times = [] } = await asks(await rings(), { pincode: SERVED, day: FRIDAY });
    expect(answer).toBe("times");
    expect(times).toHaveLength(8);
    expect(new Set(times.map(({ day }) => day))).toEqual(new Set([FRIDAY]));
    expect(times.map(({ time }) => time)).toEqual([...new Set(times.map(({ time }) => time))].sort());
    expect([windowOf(times[0]?.time ?? ""), windowOf(times[7]?.time ?? "")]).toEqual(["morning", "evening"]);
  });

  it("offers the next two after a day with none, or one gone by", async () => {
    const reference = await rings();
    await run(
      "INSERT INTO technician_leave (id, technician_id, from_date, to_date, actor, created_at) VALUES ('l', ?1, ?2, ?2, 'ops', ?3)",
      ...[IMRAN, FRIDAY, NOW.toISOString()],
    );
    for (const [day, next] of [
      [FRIDAY, "2026-10-10"],
      ["2026-10-05", TUESDAY],
      ["2026-09-01", TUESDAY],
    ] as const) {
      const { answer, times = [] } = await asks(reference, { pincode: SERVED, day });
      expect([answer, times.length, times[0]?.day], day).toEqual(["not_free", 2, next]);
    }
  });

  it("says there are none with nobody to go, and past the last day anybody may book", async () => {
    const reference = await rings();
    expect(await asks(reference, { pincode: SERVED, day: "2027-12-01" })).toEqual({ answer: "no_times" });
    await run("UPDATE technicians SET active = 0");
    expect(await asks(reference)).toEqual({ answer: "no_times" });
  });

  it("holds nothing and writes nothing of anybody", async () => {
    const counted = async () =>
      await env.DB.prepare(
        "SELECT (SELECT COUNT(*) FROM people) + (SELECT COUNT(*) FROM slot_holds) + (SELECT COUNT(*) FROM leads) AS n",
      ).first("n");
    const before = await counted();
    await asks(await rings(NEW));
    expect(await counted()).toBe(before);
  });
});

describe("where our side is slow or fails", () => {
  it("says it cannot tell yet, in time", async () => {
    const reference = await rings();
    const { db, letGo } = heldAt("FROM calls_to_us h");
    const answered = asks(reference, { pincode: SERVED }, { db });
    setTimeout(() => {
      letGo(undefined);
    }, 2200);
    expect(await answered).toEqual({ answer: "not_yet" });
    expect(JSON.stringify(logs.lines())).toContain("call_times_late");
  });

  it.each([
    ["the call", "FROM calls_to_us h", "call_care"],
    ["the place", "FROM serviceable_pincodes p", "call_care"],
    ["how often it was asked", "counters", "times"],
  ])("is answered where %s cannot be read", async (_, named, answer) => {
    const reference = await rings();
    expect((await asks(reference, { pincode: SERVED }, { db: heldAt(named, true).db })).answer).toBe(answer);
  });
});

it("leaves nothing of a person, or of their call, in the log", async () => {
  const reference = await rings();
  await asks(reference);
  await asks(`${crypto.randomUUID()}.0`);
  await asks(reference, { pincode: SERVED }, { db: heldAt("FROM serviceable_pincodes p", true).db });
  const lines = JSON.stringify(logs.lines());
  expect(lines).toContain("call_times_of_no_call");
  for (const part of [reference.slice(0, 36), "9810000062", "Karan", SERVED, TOKEN]) expect(lines).not.toContain(part);
});
