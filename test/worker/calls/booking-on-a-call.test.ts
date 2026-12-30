// A demo booked during a call (src/domain/calls/booking-on-a-call.ts): once, only for whoever the call is with, and said to be
// booked only where it is. NOW is Monday 5 October 2026. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { IMRAN, SANDEEP, technician, visit } from "../booking/client-booking-fixtures.ts";
import { aConsent, aHold, anOutcome, aPerson } from "../fixtures/index.ts";
import { savedAddress } from "../helpers.ts";
import { type Answer, asksWith, type By, CARE, calls, FRIDAY, NEW, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { heldAt, heldFor } from "./slow-database.ts";
import { NOW, PERSON, run } from "./someone-to-call.ts";

const AT = { day: FRIDAY, time: "11:30", pincode: SERVED };
const FRIDAY_AT = "2026-10-09T06:00:00.000Z";
const ITS = { day: FRIDAY, time: "11:30", said: "Fri 9 Oct, 11:30 am" };

let logs: Awaited<ReturnType<typeof setUp>>;
beforeEach(async () => {
  logs = await setUp();
});

const books = async (reference: string, more: object = {}, by: By = {}): Promise<Answer> =>
  (await asksWith("demo", JSON.stringify({ reference, ...AT, ...more }), by)).body;
const all = async <Row>(sql: string): Promise<Row[]> => (await env.DB.prepare(sql).all<Row>()).results;
const count = async (from: string) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${from}`).first<number>("n")) ?? 0;
const visits = () => count("appointments WHERE status = 'scheduled' AND type = 'consultation'");
const agreed = () => all("SELECT granted, notice_version, source FROM consents ORDER BY created_at, rowid");
const YES = { granted: 1, notice_version: "whatsapp-visits-call-v1", source: "on_call" };
const agreedElsewhere = () =>
  run(
    `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
     VALUES ('before', '${PERSON}', 'whatsapp_visits', 'site-consultation-v2', 1, '2026-09-01', 'site_booking')`,
  );

describe("a demo booked", () => {
  it.each([
    ["a call to us", rings],
    ["one we placed", calls],
  ])("on %s is a visit, held by that call, with its confirmation and its entry", async (_what, on) => {
    const reference = await on();
    expect(await books(reference, { messages: true })).toEqual({ answer: "booked", visit: ITS, messages: "yes" });
    const [call = ""] = reference.split(".");
    expect(await all("SELECT person_id, state, booked_from, call_id, pincode FROM slot_holds")).toEqual([
      { person_id: PERSON, state: "booked", booked_from: "ops", call_id: call, pincode: SERVED },
    ]);
    expect(await all("SELECT person_id, window_start, type FROM appointments")).toEqual([
      { person_id: PERSON, window_start: FRIDAY_AT, type: "consultation" },
    ]);
    expect(await all("SELECT kind FROM outbound_messages")).toEqual([{ kind: "consultation_confirmation" }]);
    expect(await agreed()).toEqual([YES]);
    const [entry] = await all<{ actor: string; detail: string }>(
      "SELECT actor, detail FROM audit_log WHERE action = 'visit.book'",
    );
    expect(JSON.parse(entry?.detail ?? "{}")).toMatchObject({ call, kind: "consultation", pays: "nothing" });
  });

  it("goes to the address on record, whatever pincode is said", async () => {
    await savedAddress(PERSON, SERVED);
    expect((await books(await rings(), { pincode: "110017" })).answer).toBe("booked");
  });

  it("says nothing of who it is in what is logged", async () => {
    const reference = await rings(NEW);
    await books(reference, { name: "Vikram", messages: "yes" });
    const said = JSON.stringify(logs);
    for (const each of [NEW, "9810000073", "Vikram", SERVED, reference]) expect(said).not.toContain(each);
  });
});

describe("who it is booked for", () => {
  it("makes somebody new a lead by the call, once, and tells the CRM", async () => {
    const reference = await rings(NEW);
    expect(await books(reference)).toEqual({ answer: "need_name" });
    for (const name of ["none", "None", "%(name)s", ""])
      expect(await books(reference, { name })).toEqual({ answer: "need_name" });
    expect(await count("leads")).toBe(0);
    expect((await books(reference, { name: "Vikram" })).answer).toBe("booked");
    expect((await books(reference, { name: "Vikram" })).answer).toBe("booked");
    const [call = ""] = reference.split(".");
    expect(await all("SELECT id, source FROM leads")).toEqual([{ id: call, source: "phone" }]);
    expect(await all(`SELECT name, name_unproved, pincode FROM people WHERE mobile_e164 = '${NEW}'`)).toEqual([
      { name: "Vikram", name_unproved: 1, pincode: SERVED },
    ]);
    expect(await count(`people p JOIN calls_to_us h ON h.began_at = p.created_at WHERE p.mobile_e164 = '${NEW}'`)).toBe(
      1,
    );
  });

  it("keeps them a lead where the time was refused", async () => {
    expect((await books(await rings(NEW), { name: "Vikram", time: "11:07" })).answer).toBe("not_free");
    expect([await count("leads"), await count("slot_holds")]).toEqual([1, 0]);
  });

  it("never changes a name we hold, and asks for one where there is none", async () => {
    const reference = await rings();
    await run("UPDATE people SET name = ''");
    expect(await books(reference)).toEqual({ answer: "need_name" });
    expect((await books(reference, { name: "Kabir" })).answer).toBe("booked");
    expect(await all("SELECT name FROM people")).toEqual([{ name: "Kabir" }]);
    await run("UPDATE appointments SET status = 'cancelled'");
    await books(reference, { name: "Somebody" });
    expect(await all("SELECT name FROM people")).toEqual([{ name: "Kabir" }]);
  });

  it("is Care's for one consulted, one whose demo was never closed, and where a demo is not free", async () => {
    const reference = await rings();
    const done = await visit(PERSON, "consultation", "completed", "2026-09-01T06:30:00.000Z", IMRAN);
    expect(await books(reference)).toEqual(CARE);
    await run("DELETE FROM appointments WHERE id = ?1", done);
    const open = await visit(PERSON, "consultation", "in_progress", "2026-09-28T06:00:00.000Z", IMRAN);
    await anOutcome({ id: open, technicianId: IMRAN }, "2026-09-28T06:00:00.000Z");
    expect(await books(reference)).toEqual(CARE);
    expect(await count("slot_holds")).toBe(0);
  });

  it("asks for a pincode where there is none, and goes nowhere we do not", async () => {
    const reference = await rings();
    expect(await books(reference, { pincode: "" })).toEqual({ answer: "need_pincode" });
    expect(await books(reference, { pincode: "110017" })).toEqual({ answer: "not_served", area: "Saket" });
    expect(await count("slot_holds")).toBe(0);
  });
});

describe("a time that cannot be booked", () => {
  it.each([
    ["not a start", { time: "11:07" }],
    ["out of hours", { time: "23:30" }],
    ["today", { day: "2026-10-05" }],
    ["gone by", { day: "2026-09-30" }],
    ["too far off", { day: "2027-10-09" }],
    ["not given", { time: null }],
    ["not to be read", { day: "Friday" }],
  ])("is refused with the next two where it is %s", async (_what, more) => {
    const answer = await books(await rings(), more);
    expect(answer.answer).toBe("not_free");
    expect(answer.times).toHaveLength(2);
    expect(await count("slot_holds")).toBe(0);
  });

  it("is not free on a day too far off, though we may offer none by then", async () => {
    await run("UPDATE services SET retired_date = '2027-01-01' WHERE kind = 'consultation'");
    expect((await books(await rings(), { day: "2027-10-09" })).answer).toBe("not_free");
  });

  it("is refused where somebody else has it, and is not offered again", async () => {
    await visit(null, "consultation", "scheduled", FRIDAY_AT, IMRAN);
    const answer = await books(await rings());
    expect(answer.answer).toBe("not_free");
    expect(answer.times).not.toContainEqual(ITS);
  });
});

describe("asked again, or beside another", () => {
  it("is the same booking, one visit and one message, together or after", async () => {
    await technician(SANDEEP, "Sandeep Rawat", "SR");
    const reference = await rings();
    const both = await Promise.all([books(reference), books(reference)]);
    for (const each of [...both, await books(reference)]) expect(each).toMatchObject({ answer: "booked", visit: ITS });
    expect([await visits(), await count("outbound_messages")]).toEqual([1, 1]);
  });

  it("is one lead and one visit for somebody new asked for twice together", async () => {
    const reference = await rings(NEW);
    const both = await Promise.all([1, 2].map(() => books(reference, { name: "Vikram" })));
    expect(both.map((each) => each.answer)).toEqual(["booked", "booked"]);
    expect([await visits(), await count("leads")]).toEqual([1, 1]);
  });

  it("is a visit they have already at another time, or on another call", async () => {
    await technician(SANDEEP, "Sandeep Rawat", "SR");
    const [toUs, placed] = [await rings(), await calls()];
    expect((await books(toUs)).answer).toBe("booked");
    expect(await books(toUs, { time: "15:00" })).toEqual({ answer: "has_visit", visit: ITS });
    expect(await books(placed)).toEqual({ answer: "has_visit", visit: ITS });
    expect(await visits()).toBe(1);
  });

  it("is no longer said to be booked once the visit is moved, and is booked anew once it is gone", async () => {
    const reference = await rings();
    await books(reference);
    await run("UPDATE appointments SET window_start = '2026-10-10T06:00:00.000Z'");
    expect((await books(reference)).answer).toBe("has_visit");
    await run("UPDATE appointments SET window_start = ?1, deleted_at = '2026-10-05'", FRIDAY_AT);
    expect((await books(reference)).answer).toBe("booked");
    expect(await count("appointments WHERE deleted_at IS NULL")).toBe(1);
  });

  it("is the time it is being moved to, once that waits to be booked", async () => {
    const reference = await rings();
    await books(reference);
    const [demo] = await all<{ id: string }>("SELECT id FROM appointments");
    await aHold({
      ...{ person_id: PERSON, technician_id: IMRAN, type: "consultation", confirmed_at: "2026-10-05T06:00:00.000Z" },
      ...{
        date: "2026-10-10",
        starts_at: "2026-10-10T06:00:00.000Z",
        moves_appointment_id: demo?.id ?? "",
        move_kind: "move",
      },
    });
    expect(await books(reference)).toMatchObject({ answer: "has_visit", visit: { day: "2026-10-10" } });
  });
});

describe("messages about the visit", () => {
  it("go where they were not asked, and no yes is written for them", async () => {
    const reference = await rings();
    expect(await books(reference)).toMatchObject({ answer: "booked", messages: "yes" });
    expect(await agreed()).toEqual([]);
    expect(await books(reference, { messages: "Yes" })).toMatchObject({ answer: "booked", messages: "yes" });
    expect(await agreed()).toEqual([YES]);
  });

  it("go by a yes given before where they were not asked, and not where they say no", async () => {
    await agreedElsewhere();
    const reference = await rings();
    expect(await books(reference, { messages: "None" })).toMatchObject({ answer: "booked", messages: "yes" });
    expect(await books(reference, { messages: false })).toMatchObject({ answer: "booked", messages: "no" });
    expect((await agreed()).at(-1)).toEqual({ granted: 0, notice_version: "withdrawal", source: "on_call" });
  });
});

describe("a no to messages", () => {
  const NO = { granted: 0, notice_version: "withdrawal", source: "on_call" };

  it.each([
    ["somebody new", NEW],
    ["somebody who never said", undefined],
  ])("is kept each time it is said, with its entry, for %s", async (_what, from) => {
    const reference = await rings(from);
    const no = { name: "Vikram", messages: false };
    expect(await books(reference, no)).toMatchObject({ answer: "booked", messages: "no" });
    await books(reference, no, { now: new Date(NOW.getTime() + 1000) });
    expect(await agreed()).toEqual([NO, NO]);
    expect(await count("audit_log WHERE action = 'consent.switch'")).toBe(2);
  });

  it.each([
    ["the time is not free", { time: "11:07" }, "not_free"],
    ["there is no pincode", { pincode: "" }, "need_pincode"],
  ])("stands where %s, and for the visit booked after it", async (_what, more, answer) => {
    await agreedElsewhere();
    const reference = await rings();
    expect((await books(reference, { ...more, messages: false })).answer).toBe(answer);
    expect(await books(reference)).toMatchObject({ answer: "booked", messages: "no" });
    expect((await agreed()).at(-1)).toEqual(NO);
  });

  it("stands where they have a visit already", async () => {
    await agreedElsewhere();
    await visit(PERSON, "consultation", "scheduled", FRIDAY_AT, IMRAN);
    expect((await books(await rings(), { messages: false })).answer).toBe("has_visit");
    expect((await agreed()).at(-1)).toEqual(NO);
  });

  it.each([
    ["had never answered", null],
    ["had refused before", 0],
    ["had agreed before", 1],
  ])("stands over a yes said before it that lands after it, where they %s", async (_what, before) => {
    if (before !== null) await aConsent(PERSON, { granted: before, created_at: "2026-09-01T06:00:00.000Z" });
    const reference = await rings();
    const slow = heldAt("trim(name)");
    const yes = books(reference, { messages: true }, { db: slow.db });
    const no = await books(reference, { messages: false }, { now: new Date(NOW.getTime() + 1000) });
    expect(no).toMatchObject({ answer: "booked", messages: "no" });
    slow.letGo(undefined);
    expect(await yes).toMatchObject({ answer: "booked", messages: "no" });
  });
});

describe("in time, whatever happens", () => {
  it("says not yet, and books it all the same", async () => {
    const reference = await rings();
    const slow = heldAt("trim(name)");
    const asked = () => books(reference, {}, { db: slow.db });
    expect(await heldFor(slow, asked)).toEqual({ answer: "not_yet", messages: "yes" });
    expect(await visits()).toBe(1);
  });

  it("books it though they hang up, and the request ends, before it is answered", async () => {
    const [slow, after] = [heldAt("trim(name)"), [] as Promise<unknown>[]];
    void books(await rings(), {}, { db: slow.db, after });
    await slow.reached;
    expect(after).toHaveLength(1);
    slow.letGo(undefined);
    await Promise.all(after);
    expect(await visits()).toBe(1);
  });

  it("is Care's where the look fails, and nothing is booked", async () => {
    const reference = await rings();
    expect(await books(reference, {}, { db: heldAt("trim(name)", true).db })).toEqual(CARE);
    expect(await count("slot_holds")).toBe(0);
  });
});

it("is booked for them though the call was settled as they were made a record", async () => {
  const reference = await rings(NEW);
  const [call = ""] = reference.split(".");
  let isSettled = false;
  const db = new Proxy(env.DB, {
    get: (own, key) => {
      if (key !== "batch") return (Reflect.get(own, key) as (...given: unknown[]) => unknown).bind(own);
      return async (statements: D1PreparedStatement[]) => {
        if (!isSettled) {
          isSettled = true;
          await aPerson({ id: "made-by-settling", mobile_e164: NEW, name: "Vikram" });
          await run(
            `INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES ('${call}', 'made-by-settling', '2026-10-05', 'phone', 'r')`,
          );
          await run("UPDATE calls_to_us SET settled_at = '2026-10-05', mobile_e164 = NULL, ask_at = NULL");
        }
        return own.batch(statements);
      };
    },
  });
  expect((await books(reference, { name: "Vikram" }, { db })).answer).toBe("booked");
  expect(await all("SELECT person_id FROM slot_holds")).toEqual([{ person_id: "made-by-settling" }]);
  expect([await count("leads"), await count("calls_to_us WHERE settled_at IS NOT NULL")]).toEqual([1, 1]);
});
