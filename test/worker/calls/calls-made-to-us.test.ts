// What becomes of a call made to us (src/domain/calls/settling-calls.ts): whose it is, what is kept of it and what it
// leaves to do, whoever calls and however we hear of it.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { captureLogs, markDatabase } from "../basics.ts";
import { technician } from "../booking/client-booking-fixtures.ts";
import { merge } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { CALLS_NOT_KNOWN } from "../../../src/domain/calls/call-tasks.ts";
import { askedForPerson, lineToUs, named, OURS, over, SILENT } from "./line-to-us.ts";
import { after, MOBILE, PERSON, run } from "./someone-to-call.ts";

const SECOND = "+919810000064";
const NEW = "+919810000073";
const ABROAD = "+447700900123";

let line = lineToUs();
let logs = captureLogs();
beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await run(
    "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, '2026-10-01')",
    SECOND,
    PERSON,
  );
  line = lineToUs();
});

const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const calls = () =>
  all("SELECT person_id, made_to_us, state, result, seconds, passed, told_problem FROM calls ORDER BY rowid");
const leads = () =>
  all(`SELECT p.mobile_e164 AS mobile, p.name, p.name_unproved AS unproved, l.source, t.channel, a.attributed_channel AS came_by
       FROM leads l JOIN people p ON p.id = l.person_id JOIN touches t ON t.id = l.touch_id
         LEFT JOIN person_attribution a ON a.person_id = p.id`);
const intake = () => all("SELECT mobile_e164, ask_at, settled_at IS NOT NULL AS settled FROM calls_to_us");
const followUps = () => all("SELECT person_id, at FROM lead_follow_ups");
const stops = () => all("SELECT person_id FROM call_stops");
const SETTLED = [{ mobile_e164: null, ask_at: null, settled: 1 }];

/** One call from a number, over and settled. */
async function called(from: string | null, more: Parameters<typeof over>[0] = {}) {
  line.calls.set("theirs", over({ from, ...more }));
  await line.rings("theirs", from);
  return line.settles(3);
}

it.each([
  ["their own number", MOBILE],
  ["a second number of theirs", SECOND],
])("keeps a call from %s as theirs, and makes no lead of them", async (_, from) => {
  await called(from);
  expect(await calls()).toEqual([
    { person_id: PERSON, made_to_us: 1, state: "ended", result: "done", seconds: 40, passed: null, told_problem: 0 },
  ]);
  expect([await leads(), await intake()]).toEqual([[], SETTLED]);
});

it("makes a lead by phone of a new number that spoke, under the name they gave", async () => {
  const [settled] = await called(NEW, { transcript: named("Rohit"), saidName: "Rohit" });
  const lead = { mobile: NEW, name: "Rohit", unproved: 1, source: "phone", channel: "phone", came_by: "phone" };
  expect(await leads()).toEqual([lead]);
  expect(settled?.leadId).not.toBeNull();
  expect(await calls()).toMatchObject([{ made_to_us: 1, result: "done" }]);
});

it.each([
  ["who gave no name", NEW, {}],
  ["whose name somebody gave for them", NEW, { transcript: named("Rohit"), saidName: "Rohit", spoke: "somebody_else" }],
  ["from abroad", ABROAD, {}],
] as const)("makes a lead by their number of someone %s", async (_, from, more) => {
  await called(from, more);
  expect(await leads()).toMatchObject([{ mobile: from, name: "", source: "phone" }]);
});

describe("nothing is kept of", () => {
  it.each([
    ["a new number that hung up", NEW, { transcript: SILENT, seconds: 4, result: "failed" }],
    ["a new number that was wrong", NEW, { result: "wrong_number" }],
    ["a hidden number that gave none", null, {}],
    ["a hidden number that gave half of one", null, { told: { number: "98100" } }],
    ["a number of ours that gave none", OURS, {}],
    ["a number of ours that gave ours", OURS, { told: { number: OURS } }],
  ] as const)("%s", async (_, from, more) => {
    await called(from, more);
    expect([await calls(), await leads(), await intake()]).toEqual([[], [], SETTLED]);
  });

  it.each([
    ["technician", () => technician("t-1", "Dev Malhotra", "DM"), "UPDATE technicians SET mobile_e164 = ?1"],
    [
      "member of staff",
      () => Promise.resolve(),
      "INSERT INTO staff (email, active, added_by, added_at, mobile_e164) VALUES ('dev@example.com', 1, 'x', '2026-10-01', ?1)",
    ],
  ])("a %s", async (_, made, sql) => {
    await made();
    await run(sql, NEW);
    await called(NEW);
    expect([await calls(), await leads(), await intake()]).toEqual([[], [], SETTLED]);
  });
});

it("tells of a call that shows a number of ours, and of no other", async () => {
  expect(await called(OURS)).toEqual([{ leadId: null, isOurNumber: true }]);
  line.calls.set("next", over({ from: MOBILE }));
  await line.rings("next", MOBILE, 4);
  expect(await line.settles(5)).toEqual([{ leadId: null, isOurNumber: false }]);
});

it.each([
  ["hidden", null],
  ["one of ours", OURS],
])("takes the number given on it where the one shown is %s", async (_, from) => {
  await called(from, { told: { number: "98100 00073" } });
  expect(await leads()).toMatchObject([{ mobile: NEW }]);
});

it("keeps one line of somebody we know who hung up unheard, with nothing said or asked for", async () => {
  await called(MOBILE, {
    transcript: SILENT,
    seconds: 4,
    result: "failed",
    told: { problem: true, day: "2026-10-06" },
  });
  expect(await calls()).toMatchObject([{ result: "hung_up", seconds: 4, told_problem: 0 }]);
  expect(await all("SELECT transcript, note FROM calls")).toEqual([{ transcript: null, note: null }]);
  expect(await followUps()).toEqual([]);
});

it.each([
  ["a day and a time", { day: "2026-10-06", time: "16:30" }, "2026-10-06T11:00:00.000Z"],
  ["a time still to come", { time: "16:30" }, "2026-10-05T11:00:00.000Z"],
  ["a time that is past", { time: "09:00" }, "2026-10-06T03:30:00.000Z"],
  ["a day alone, as Care open", { day: "2026-10-07" }, "2026-10-07T04:00:00.000Z"],
])("follows a lead up when they asked: %s", async (_, told, at) => {
  await called(NEW, { result: "call_later", told });
  expect(await followUps()).toMatchObject([{ at }]);
  expect(await calls()).toMatchObject([{ result: "call_later" }]);
});

/** Four hours after a call that ended 40 seconds into its minute. */
const SAME_DAY = new Date(after(4 * 60).getTime() + 40_000).toISOString();

it.each([
  ["at no time", {}],
  ["on a day that is past", { day: "2026-10-01" }],
  ["on a day too far off", { day: "2027-10-06" }],
])("leaves Care to call back a lead who asked for it %s", async (_, told) => {
  await called(NEW, { result: "call_later", told });
  expect([await followUps(), await calls()]).toMatchObject([[], [{ result: "call_later" }]]);
  expect(await askedForPerson()).toMatchObject([{ due_by: SAME_DAY }]);
});

// They called at 11:30, after Care opened.
it.each([
  ["today, at no time", { day: "2026-10-05" }],
  ["on a day that is past", { day: "2026-10-01" }],
  ["on a day too far off", { day: "2027-10-06" }],
  ["on a day that is none", { day: "2026-02-30" }],
  ["at a time that is none", { time: "half past" }],
])("leaves Care to call back whoever asked for it %s, whatever else the call came to", async (_, told) => {
  await called(NEW, { result: "done", told });
  expect(await followUps()).toEqual([]);
  expect(await askedForPerson()).toMatchObject([{ due_by: SAME_DAY }]);
});

it("leaves Care nothing of a call that asked for no time", async () => {
  await called(NEW, { result: "done", told: { day: "", time: " " } });
  expect([await calls(), await askedForPerson()]).toMatchObject([[{ result: "done" }], []]);
});

describe("a call read after what came later", () => {
  type Said = Parameters<typeof over>[0];
  /** Two calls from one number, a quarter of an hour apart, the later read first. */
  const readBackwards = async (from: string, earlier: Said, later: Said) => {
    line.calls.set("earlier", over({ from, ...earlier }));
    line.calls.set("later", over({ from, ...later }));
    await line.rings("later", from, 15);
    await line.settles(17);
    await line.rings("earlier", from, 0);
    await line.settles(20);
  };
  const stop = { result: "asked_not_to_be_called" } as const;
  const FRIDAY = { day: "2026-10-09", time: "16:30" };
  const ended = (minute: number) => new Date(after(minute).getTime() + 40_000).toISOString();

  it("does not take away the person they asked for since, by a stop", async () => {
    await readBackwards(MOBILE, stop, { result: "asked_for_person" });
    expect(await askedForPerson()).toHaveLength(1);
    expect(await all("SELECT at FROM call_stops")).toEqual([{ at: ended(0) }]);
  });

  it("does not take away the follow-up they asked for since, nor write over it", async () => {
    await readBackwards(MOBILE, stop, { result: "call_later", told: FRIDAY });
    expect(await followUps()).toMatchObject([{ at: "2026-10-09T11:00:00.000Z" }]);
  });

  it("does not bring back a follow-up they have since asked us to drop", async () => {
    await readBackwards(MOBILE, { result: "call_later", told: FRIDAY }, stop);
    expect(await followUps()).toEqual([]);
  });

  it("leaves a follow-up staff set since, and takes one set before", async () => {
    const set = (minute: number) =>
      run(
        `INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at) VALUES (?1, '2026-10-12T05:00:00.000Z', 'contact', 'neha', ?2)
         ON CONFLICT (person_id) DO UPDATE SET set_at = excluded.set_at, at = excluded.at, set_by = excluded.set_by`,
        ...[PERSON, after(minute).toISOString()],
      );
    await set(5);
    await called(MOBILE, { result: "call_later", told: FRIDAY });
    expect(await followUps()).toMatchObject([{ at: "2026-10-12T05:00:00.000Z" }]);
    await set(-5);
    line.calls.set("stop", over({ from: MOBILE, ...stop }));
    await line.rings("stop", MOBILE, 0);
    await line.settles(6);
    expect(await followUps()).toEqual([]);
  });

  it("leaves lost a lead staff marked so since", async () => {
    await run(
      "INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'price', ?2, ?2)",
      ...[PERSON, after(2).toISOString()],
    );
    await called(MOBILE, { result: "call_later", told: FRIDAY });
    expect(await followUps()).toEqual([]);
    expect(await all("SELECT lost_reason FROM person_attribution")).toEqual([{ lost_reason: "price" }]);
  });

  it("leaves what they agreed to since, by a form that proved their number", async () => {
    const agreed = (purpose: string, minute: number) =>
      run(
        `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
         VALUES (?1, ?2, ?3, 'v1', 1, ?4, 'whatsapp_booking')`,
        ...[`${purpose}-${String(minute)}`, PERSON, purpose, after(minute).toISOString()],
      );
    await run("UPDATE people SET contactable = 1 WHERE id = ?1", PERSON);
    await agreed("whatsapp_launches", -5);
    await agreed("whatsapp_launches", 2);
    await agreed("contact", 2);
    await called(MOBILE, stop);
    expect(await all("SELECT contactable FROM people")).toEqual([{ contactable: 1 }]);
    expect(
      await all(
        "SELECT granted, created_at AS at FROM consents WHERE purpose = 'whatsapp_launches' ORDER BY created_at",
      ),
    ).toEqual([
      { granted: 1, at: after(-5).toISOString() },
      { granted: 0, at: ended(0) },
      { granted: 1, at: after(2).toISOString() },
    ]);
  });

  it("is how they became a lead, by the name they gave first", async () => {
    await readBackwards(
      NEW,
      { transcript: named("Rohit"), saidName: "Rohit" },
      { transcript: named("Rahul"), saidName: "Rahul" },
    );
    expect(await leads()).toMatchObject([{ mobile: NEW, name: "Rohit", source: "phone" }]);
    expect(
      await all(`SELECT l.created_at AS lead, p.created_at AS known, t.at AS touch FROM leads l
        JOIN people p ON p.id = l.person_id JOIN touches t ON t.id = l.touch_id`),
    ).toEqual([{ lead: ended(0), known: ended(0), touch: ended(0) }]);
  });

  it("is where whoever came to be on record since came from, once", async () => {
    await insertPerson("66666666-6666-4666-8666-6666666666c6", NEW, "Rohit Sethi");
    await run("UPDATE people SET created_at = ?2 WHERE mobile_e164 = ?1", NEW, after(2).toISOString());
    const [settled] = await called(NEW);
    expect(settled?.leadId).not.toBeNull();
    expect(await leads()).toMatchObject([{ name: "Rohit Sethi", source: "phone", came_by: "phone" }]);
    line.calls.set("again", over({ from: NEW }));
    await line.rings("again", NEW, 1);
    await line.settles(5);
    expect(await leads()).toHaveLength(1);
  });
});

it.each(["call_later", "done"] as const)(
  "leaves Care to call back somebody we know who is no lead, as only a lead has a follow-up: %s",
  async (result) => {
    await run("UPDATE people SET not_client_at = '2026-10-01', not_client_by = 'x' WHERE id = ?1", PERSON);
    await called(MOBILE, { result, told: { day: "2026-10-06" } });
    expect([await followUps(), await calls(), await leads()]).toMatchObject([[], [{ result: "call_later" }], []]);
    expect(await askedForPerson()).toMatchObject([{ person_id: PERSON, due_by: "2026-10-06T04:00:00.000Z" }]);
  },
);

// after(0) is 06:00 in the morning's calls, 11:30 in India.
describe("a time to call back read only after it", () => {
  const readLate = async (more: Parameters<typeof over>[0], at: number) => {
    line.calls.set("theirs", over({ from: NEW, ...more }));
    await line.rings("theirs", NEW);
    await line.settles(at);
  };
  const minutes = (count: number) => {
    const at = new Date(after(count).getTime() + 5.5 * 60 * 60_000).toISOString();
    return { told: { time: at.slice(11, 16) }, at: after(count).toISOString() };
  };

  it.each(["call_later", "done", "asked_for_person"] as const)(
    "is Care's to make at once, and never the next day's follow-up: %s",
    async (result) => {
      const { told, at } = minutes(2);
      await readLate({ result, told }, 3);
      expect(await followUps()).toEqual([]);
      expect(await askedForPerson()).toMatchObject([{ due_by: at }]);
    },
  );

  it("is still a follow-up where it is read in time", async () => {
    const { told, at } = minutes(10);
    await readLate({ result: "call_later", told }, 3);
    expect([await followUps(), await askedForPerson()]).toMatchObject([[{ at }], []]);
  });

  it("counts from when the provider says the call began, where it was found only later", async () => {
    const { told, at } = minutes(5);
    line.calls.set("theirs", over({ from: NEW, at: after(0), seconds: 240, result: "call_later", told }));
    await line.rings("theirs", null, 6);
    await line.settles(6);
    expect([await followUps(), await askedForPerson()]).toMatchObject([[], [{ due_by: at }]]);
  });
});

it("does not lose who asked again for a person before Care closed the first task, and was read after it", async () => {
  await called(MOBILE, { result: "asked_for_person" });
  const [first] = await all("SELECT id FROM calls");
  line.calls.set("again", over({ from: MOBILE, result: "asked_for_person", told: { problem: true } }));
  await line.rings("again", MOBILE, 10);
  await run(
    "INSERT INTO task_closures (id, task_group, subject_id, closed_by, closed_at) VALUES ('t', 'asked_for_person', ?1, 'neha', ?2)",
    ...[String(first?.id), after(12).toISOString()],
  );
  expect(await askedForPerson()).toEqual([]);
  await line.settles(13);
  expect(await askedForPerson()).toHaveLength(1);
});

describe("somebody erased as their call was still to be read", () => {
  const erased = async (at: number) => {
    await run(
      "UPDATE people SET erased_at = ?2, mobile_e164 = 'erased-1' WHERE id = ?1",
      PERSON,
      after(at).toISOString(),
    );
    await run("DELETE FROM second_numbers");
    await run("UPDATE calls_to_us SET maybe_erased = 1 WHERE settled_at IS NULL AND mobile_e164 IS NULL");
  };
  const nobody = [
    { person_id: null, person_name: null, detail: null, facts: '{"to_us":true}', since: after(3).toISOString() },
  ];
  const said = { from: MOBILE, transcript: named("Karan"), saidName: "Karan", result: "asked_for_person" } as const;
  const nothingKept = async () => {
    expect([await calls(), await leads(), await all("SELECT mobile_e164 FROM people WHERE erased_at IS NULL")]).toEqual(
      [[], [], []],
    );
  };

  it("is nobody new, and leaves Care that a call is not confirmed, with nothing of whose or what was said", async () => {
    line.calls.set("theirs", over(said));
    await line.rings("theirs", null);
    await erased(1);
    await line.settles(3);
    await nothingKept();
    expect(await all(CALLS_NOT_KNOWN)).toMatchObject(nobody);
    expect(await intake()).toEqual(SETTLED);
  });

  it("is nobody new where the call is found, or its number, only after they are erased", async () => {
    await erased(1);
    line.calls.set("theirs", over({ ...said, at: after(0) }));
    line.calls.set("listed", over({ ...said, at: after(0) }));
    await line.rings("theirs", null, 2);
    await line.rings("listed", MOBILE, 0);
    await line.settles(3);
    await nothingKept();
    expect(await all(CALLS_NOT_KNOWN)).toHaveLength(2);
  });

  const SINCE = "66666666-6666-4666-8666-6666666666c6";
  const newlyKnown = async (id: string, from: string, minute: number) => {
    await insertPerson(id, from, "");
    await run("UPDATE people SET created_at = ?2 WHERE id = ?1", id, after(minute).toISOString());
  };
  const OLDER = "66666666-6666-4666-8666-6666666666c7";
  const mergedSince = async (kept: string, merged: string) => {
    await newlyKnown(SINCE, MOBILE, 2);
    await newlyKnown(OLDER, NEW, -60);
    expect(await merge(kept, merged, after(2))).toBe("merged");
  };

  it.each([
    ["a record made since of that number", () => newlyKnown(SINCE, MOBILE, 2)],
    [
      "somebody whose second number it became since",
      async () => {
        await newlyKnown(SINCE, NEW, -60);
        const added = after(2).toISOString();
        await run(
          "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, ?3)",
          MOBILE,
          SINCE,
          added,
        );
      },
    ],
    [
      "somebody who changed to it since",
      async () => {
        await newlyKnown(SINCE, MOBILE, -60);
        await run(
          `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, decided_at)
           VALUES ('n-1', ?1, ?2, ?3, 'confirmed', ?2)`,
          ...[SINCE, after(2).toISOString(), MOBILE],
        );
      },
    ],
    ["a record made since, an older one merged into it", () => mergedSince(SINCE, OLDER)],
    ["an older record, one made since merged into it", () => mergedSince(OLDER, SINCE)],
  ])("leaves nothing of what was said on %s, and Care that a call is not confirmed", async (_, becomesTheirs) => {
    line.calls.set("theirs", over({ ...said, told: { problem: true, day: "2026-10-09" } }));
    await line.rings("theirs", null);
    await erased(1);
    await becomesTheirs();
    await line.settles(3);
    expect([await calls(), await leads(), await followUps()]).toEqual([[], [], []]);
    expect(await all("SELECT name FROM people WHERE erased_at IS NULL")).toEqual([{ name: "" }]);
    expect(await all(CALLS_NOT_KNOWN)).toMatchObject(nobody);
  });

  it.each([
    ["first", ["theirs", "again"]],
    ["last", ["again", "theirs"]],
  ] as const)("keeps only the call they made since, where the one before is read %s", async (_, order) => {
    line.calls.set("theirs", over({ ...said, at: after(0) }));
    line.calls.set("again", over({ from: MOBILE, at: after(5), transcript: named("Rohit"), saidName: "Rohit" }));
    await erased(1);
    for (const [read, id] of order.entries()) {
      await line.rings(id, null, id === "theirs" ? 0 : 5);
      await line.settles(8 + read);
    }
    expect(await leads()).toMatchObject([{ mobile: MOBILE, name: "Rohit" }]);
    expect(await calls()).toMatchObject([{ result: "done" }]);
    expect(await all(CALLS_NOT_KNOWN)).toHaveLength(1);
  });

  it("still keeps the call of somebody whose number it was already, as another was erased", async () => {
    await newlyKnown(SINCE, NEW, -60);
    line.calls.set("another", over({ from: NEW }));
    await line.rings("another", null);
    await erased(1);
    await line.settles(3);
    expect(await calls()).toMatchObject([{ person_id: SINCE }]);
    expect(await all(CALLS_NOT_KNOWN)).toEqual([]);
  });

  it("dates by their first call the lead of a number we had, read after their second and another's erasure", async () => {
    line.calls.set("first", over({ from: NEW }));
    line.calls.set("second", over({ from: NEW }));
    await line.rings("first", NEW, 0);
    await erased(1);
    await run("UPDATE calls_to_us SET ask_at = ?1", after(9).toISOString());
    await line.rings("second", NEW, 5);
    await line.settles(7);
    await line.settles(9);
    const ended = new Date(after(0).getTime() + 40_000).toISOString();
    expect(await all("SELECT created_at AS at FROM leads")).toEqual([{ at: ended }]);
  });

  it("holds back nobody else whose number was known as they were erased, nor who rings since", async () => {
    line.calls.set("another", over({ from: NEW }));
    line.calls.set("since", over({ from: ABROAD, at: after(2) }));
    await line.rings("another", NEW);
    await erased(1);
    await line.rings("since", null, 2);
    await line.settles(3);
    expect(await leads()).toHaveLength(2);
    expect(await all(CALLS_NOT_KNOWN)).toEqual([]);
  });

  it("leaves nothing where they hung up, and goes once Care close it", async () => {
    line.calls.set("quiet", over({ from: MOBILE, transcript: SILENT, seconds: 3, result: "failed" }));
    line.calls.set("theirs", over(said));
    await line.rings("quiet", null);
    await line.rings("theirs", null);
    await erased(1);
    await line.settles(3);
    const [task] = await all(CALLS_NOT_KNOWN);
    expect(await all(CALLS_NOT_KNOWN)).toHaveLength(1);
    await run(
      "INSERT INTO task_closures (id, task_group, subject_id, closed_by, closed_at) VALUES ('t', 'call_not_known', ?1, 'neha', ?2)",
      ...[String(task?.id), after(5).toISOString()],
    );
    expect(await all(CALLS_NOT_KNOWN)).toEqual([]);
  });
});

it.each([
  ["somebody we know", MOBILE],
  ["a new number", NEW],
])("stops our calls to %s who asks us to on theirs", async (_, from) => {
  await called(from, { result: "asked_not_to_be_called", told: { day: "2026-10-06" } });
  const [call] = await calls();
  expect(await stops()).toEqual([{ person_id: call?.person_id }]);
  expect(await followUps()).toEqual([]);
  expect(await all("SELECT calls_stopped_at IS NOT NULL AS stopped FROM person_attribution")).toEqual([{ stopped: 1 }]);
});

it("keeps a call from somebody who asked us not to call, whose stop stands whatever they say on it", async () => {
  await run(
    "INSERT INTO call_stops (id, person_id, source, at) VALUES ('s-1', ?1, 'told_staff', '2026-10-01')",
    PERSON,
  );
  await called(MOBILE, { result: "asked_for_person" });
  expect(await calls()).toMatchObject([{ person_id: PERSON, result: "asked_for_person" }]);
  expect(await all("SELECT id, source FROM call_stops")).toEqual([{ id: "s-1", source: "told_staff" }]);
  expect(await askedForPerson()).toHaveLength(1);
});

it("keeps whether Care took it, and a problem they told of", async () => {
  await called(MOBILE, { passed: "missed", result: "asked_for_person", told: { problem: true } });
  expect(await calls()).toMatchObject([{ passed: "missed", told_problem: 1, result: "asked_for_person" }]);
});

it.each([
  ["and was not passed on", null, 1],
  ["and Care did not pick up", "missed", 1],
  ["and spoke to Care on that call", "taken", 0],
] as const)("leaves Care a task for somebody who asked for a person %s", async (_, passed, tasks) => {
  await called(MOBILE, { result: "asked_for_person", passed });
  expect(await askedForPerson()).toHaveLength(tasks);
});

it.each(["call_later", "done", "asked_for_person"] as const)(
  "leaves nothing to do of a day or a time they gave on a call Care took: %s",
  async (result) => {
    await called(NEW, { result, passed: "taken", told: { day: "2026-10-09", time: "16:30" } });
    expect([await askedForPerson(), await followUps()]).toEqual([[], []]);
    expect(await calls()).toMatchObject([{ result, passed: "taken" }]);
  },
);

it.each(["a time that cannot be used", "no time"])(
  "leaves nothing to do of a call Care took with %s",
  async (which) => {
    const told = which === "no time" ? {} : { day: "2026-10-01" };
    await called(MOBILE, { result: "call_later", passed: "taken", told });
    expect([await askedForPerson(), await followUps()]).toEqual([[], []]);
  },
);

describe("two calls of theirs that ended together come to the same, whichever is read first", () => {
  const FRIDAY = { result: "call_later", told: { day: "2026-10-09", time: "16:30" } } as const;
  const both = async (
    from: string,
    order: readonly string[],
    said: Readonly<Record<string, Parameters<typeof over>[0]>>,
  ) => {
    for (const [read, id] of order.entries()) {
      line.calls.set(id, over({ from, ...said[id] }));
      await line.rings(id, from, 0);
      await run("UPDATE calls_to_us SET id = 'call-' || provider_call_id WHERE settled_at IS NULL");
      await line.settles(3 + read);
    }
  };
  const orders = [[["a", "b"]], [["b", "a"]]] as const;

  it.each(orders)("the name on the one with the lower ID: %s", async (order) => {
    const saying = (name: string) => ({ transcript: named(name), saidName: name });
    await both(NEW, order, { a: saying("Rohit"), b: saying("Rahul") });
    expect(await leads()).toMatchObject([{ name: "Rohit" }]);
  });

  it.each(orders)("the sooner of two days: %s", async (order) => {
    await both(NEW, order, { a: { ...FRIDAY, told: { day: "2026-10-12" } }, b: FRIDAY });
    expect(await followUps()).toMatchObject([{ at: "2026-10-09T11:00:00.000Z" }]);
  });

  it.each(orders)("the stop, over a day: %s", async (order) => {
    await both(NEW, order, { a: { result: "asked_not_to_be_called" }, b: FRIDAY });
    expect([await followUps(), (await stops()).length]).toEqual([[], 1]);
  });
});

describe("however we hear of it", () => {
  it("keeps one call, found again before and after it is settled", async () => {
    line.listed = [{ id: "theirs", mobileE164: MOBILE, at: after(0) }];
    line.calls.set("theirs", over({ from: MOBILE }));
    await line.rings("theirs", null);
    await line.rings("theirs", MOBILE, 1);
    await line.settles(3);
    await line.rings("theirs", MOBILE, 4);
    await line.looks(15);
    await line.settles(16);
    expect([(await calls()).length, line.reads, await intake()]).toEqual([1, 1, SETTLED]);
  });

  it("keeps one call where two jobs read it at once", async () => {
    line.calls.set("theirs", over({ from: NEW }));
    await line.rings("theirs", NEW);
    await Promise.all([line.settles(3), line.settles(3)]);
    expect([(await calls()).length, (await leads()).length]).toEqual([1, 1]);
  });

  it("finds one in the provider's list, once the list can be read", async () => {
    line.listed = [{ id: "theirs", mobileE164: NEW, at: after(0) }];
    line.calls.set("theirs", over({ from: NEW }));
    await run(
      "INSERT OR IGNORE INTO call_agents (kind_id, provider, agent_id) VALUES ('calls_to_us', 'bolna', 'agent-1')",
    );
    line.isListDown = true;
    await line.looks(15);
    expect(await intake()).toEqual([]);
    line.isListDown = false;
    await line.looks(120);
    await line.settles(121);
    expect(await leads()).toMatchObject([{ mobile: NEW }]);
    await line.looks(135);
    expect(await all("SELECT heard_to FROM call_agents")).toEqual([{ heard_to: after(135).toISOString() }]);
  });

  it("reads one still going on again, and settles it once it is over", async () => {
    line.calls.set("theirs", { state: "under_way" });
    await line.rings("theirs", MOBILE);
    await line.settles(3);
    expect(await calls()).toEqual([]);
    line.calls.set("theirs", over({ from: MOBILE }));
    await line.settles(4);
    expect(await calls()).toEqual([]);
    await line.settles(5);
    expect(await calls()).toHaveLength(1);
  });

  it("reads one again as soon as it is found again, and not only in its turn", async () => {
    line.calls.set("theirs", { state: "under_way" });
    await line.rings("theirs", MOBILE);
    await line.settles(1);
    line.calls.set("theirs", over({ from: MOBILE }));
    await line.settles(2);
    expect(await calls()).toEqual([]);
    await line.rings("theirs", MOBILE, 2);
    await line.settles(2);
    expect(await calls()).toHaveLength(1);
  });

  it("leaves Care one nobody could read for a day, and does not lose who rang", async () => {
    await line.rings("theirs", NEW);
    await line.settles(3);
    expect(await calls()).toEqual([]);
    await line.settles(24 * 60 + 5);
    expect(await calls()).toMatchObject([{ result: "failed", seconds: 1 }]);
    expect(await leads()).toMatchObject([{ mobile: NEW }]);
  });

  it("leaves Care one with no number that nobody could read for a day, as somebody called", async () => {
    await line.rings("theirs", null);
    await line.settles(24 * 60 + 5);
    expect([await calls(), await leads(), await intake()]).toEqual([[], [], SETTLED]);
    expect(await all(CALLS_NOT_KNOWN)).toMatchObject([{ person_id: null, facts: '{"to_us":true}' }]);
  });

  it("keeps all of it or nothing where a write fails, and all of it the next time", async () => {
    line.calls.set("theirs", over({ from: NEW, result: "asked_not_to_be_called" }));
    await line.rings("theirs", NEW);
    await run("CREATE TRIGGER fails BEFORE UPDATE OF settled_at ON calls_to_us BEGIN SELECT RAISE(ABORT, 'lost'); END");
    expect(await line.settles(3)).toEqual([{ leadId: null, isOurNumber: false }]);
    expect([await calls(), await leads(), await stops()]).toEqual([[], [], []]);
    await run("DROP TRIGGER fails");
    await line.settles(5);
    expect([(await calls()).length, (await leads()).length, (await stops()).length]).toEqual([1, 1, 1]);
  });

  it("holds up none of the others by ones that cannot be written, and leaves them to Care after a week", async () => {
    await run(
      "CREATE TRIGGER fails BEFORE INSERT ON calls WHEN NEW.provider_call_id LIKE 'bad%' BEGIN SELECT RAISE(ABORT, 'lost'); END",
    );
    for (let at = 0; at < 10; at += 1) {
      line.calls.set(`bad-${String(at)}`, over({ from: MOBILE }));
      await line.rings(`bad-${String(at)}`, MOBILE);
    }
    line.calls.set("theirs", over({ from: MOBILE }));
    await line.rings("theirs", MOBILE, 1);
    await line.settles(2);
    expect(await calls()).toEqual([]);
    await line.settles(3);
    expect(await calls()).toHaveLength(1);
    expect(await all("SELECT id FROM calls_to_us WHERE settled_at IS NULL")).toHaveLength(10);
    await line.settles(8 * 24 * 60);
    expect(await all("SELECT id FROM calls_to_us WHERE mobile_e164 IS NOT NULL")).toEqual([]);
    expect(await all(CALLS_NOT_KNOWN)).toHaveLength(10);
  });

  it("holds no number for ever once calls are off, and does not lose who rang", async () => {
    await line.rings("theirs", NEW);
    await line.settles(60, null);
    expect(await intake()).toMatchObject([{ mobile_e164: NEW, settled: 0 }]);
    await line.settles(24 * 60 + 5, null);
    expect([await intake(), await calls()]).toMatchObject([SETTLED, [{ result: "failed" }]]);
    expect(await leads()).toMatchObject([{ mobile: NEW }]);
    expect(line.reads).toBe(0);
  });

  it("is settled where its record does not say who it is from, by the number it was asked of", async () => {
    line.calls.set("theirs", over({ from: null }));
    await line.rings("theirs", NEW);
    await line.settles(3);
    expect(await leads()).toMatchObject([{ mobile: NEW }]);
  });

  it("makes no second lead where the number became somebody's as it was read", async () => {
    line.calls.set("theirs", over({ from: NEW }));
    await line.rings("theirs", NEW);
    line.asRead = async () => {
      line.asRead = () => Promise.resolve();
      await insertPerson("66666666-6666-4666-8666-6666666666c6", NEW, "Rohit Sethi");
    };
    await line.settles(3);
    expect([(await calls()).length, await leads()]).toEqual([1, []]);
  });

  it("keeps nothing of somebody erased as it was read", async () => {
    line.calls.set("theirs", over({ from: MOBILE }));
    await line.rings("theirs", MOBILE);
    line.asRead = async () => {
      await run("UPDATE calls_to_us SET settled_at = heard_at, mobile_e164 = NULL, ask_at = NULL");
    };
    await line.settles(3);
    expect(await calls()).toEqual([]);
  });

  it("is of no call we placed", async () => {
    line.calls.set("theirs", { ...over({}), heardFrom: null });
    await line.rings("theirs", MOBILE);
    await line.settles(3);
    expect([await calls(), await intake()]).toEqual([[], SETTLED]);
  });
});

it("writes no number, name or word of theirs in a log", async () => {
  await called(NEW, { transcript: named("Rohit"), saidName: "Rohit", note: "A private note" });
  expect(JSON.stringify(logs.lines())).not.toMatch(/9810000073|Rohit|private/);
});
