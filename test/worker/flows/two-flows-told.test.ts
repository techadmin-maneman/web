// The Visit day beside a flow of ops' own that held a visit as the Visit day went on again: whatever becomes of the other's
// message, of the visit or of the other flow, one reminder reaches the client of the day that stands
// (docs/decisions/0445, point 9). Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { putInForce } from "../../../src/domain/flows/publishing.ts";
import type { Others } from "../../../src/domain/flows/sharing.ts";
import { settingValues } from "../../../src/domain/flows/flows.ts";
import { enterIfAble, switchFlow } from "../../../src/domain/flows/switching.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createLogger } from "../../../src/log.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { aConsent, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { aboutTheirVisit, added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { passOf as serve } from "./timed-pass.ts";
import { begin, brought, later, looks, personAt, run } from "./two-flows.ts";

const WHO = personAt(0);
const HOUR = 60;
const DAY = 24 * HOUR;
/** The visit's first time, 2 pm three days on, and the reminder's hour the evening before that. NOW is noon. */
const START = 3 * DAY + 2 * HOUR;
const EVENING = 6 * HOUR;

const wait = (id: string, until: object, next: string) => ({ id, kind: "wait", until, next });
const tell = (id: string, template: string, next: string, goes = "from_reminder_hour") => ({
  ...{ id, kind: "message", template, next, goes, late: "any" },
});
const END = { id: "end", kind: "end", outcome: "done" };
const before = (days: number, template: string, next = "end") => [
  wait("eve", { before: "visit", by: { days } }, "tell"),
  tell("tell", template, next),
];
/** Where a message ops wrote is named, once it is there to be. */
const OWN = "own_message";
const STEPS = {
  "a day before": [...before(1, OWN), END],
  "a day before, in words that promote": [...before(1, OWN), END],
  "a day before, in our reminder's words": [...before(1, "visit_reminder_v1"), END],
  "a day before, asking for a review": [...before(1, "review_request_v1"), END],
  "a day before, asking them to refer": [...before(1, "referral_nudge_v1"), END],
  "a day before, asking how it goes": [...before(1, "first_check_in_v1"), END],
  "a day before, and once after it": [
    ...before(1, OWN, "after"),
    wait("after", { after: "visit", by: { days: 1 } }, "thanks"),
    tell("thanks", "second_check_in_v3", "end"),
    END,
  ],
  "a day before, and two hours before": [
    ...before(1, OWN, "hours"),
    wait("hours", { before: "visit", by: { hours: 2 } }, "soon"),
    tell("soon", "second_check_in_v3", "end", "any_time"),
    END,
  ],
  "twenty hours before, in our reminder's words": [
    wait("hours", { before: "visit", by: { hours: 20 } }, "tell"),
    tell("tell", "visit_reminder_v1", "end", "any_time"),
    END,
  ],
  "three days before": [...before(3, OWN), END],
  "three hours after it was booked or moved": [
    wait("hours", { after: "trigger", by: { hours: 3 } }, "tell"),
    tell("tell", "first_check_in_v1", "end", "any_time"),
    END,
  ],
};
type Told = keyof typeof STEPS;

const by = (minute: number) => ({
  ...{ actor: { kind: "staff" as const, id: "growth@maneman.in" }, requestId: `told-${String(minute)}` },
  now: later(minute),
});

const switched = async (id: string, on: boolean, minute: number, others: Others = {}, stop_them = false) => {
  expect(await switchFlow(env.DB, { id, on, stop_them, others, ...by(minute) }, createLogger())).toEqual({
    kind: "done",
  });
};

const booked = (minute: number) =>
  aVisit({
    ...{ id: "v", person_id: WHO, technician_id: "t1", type: "consultation" },
    ...{ window_start: later(START).toISOString(), first_seen_at: later(minute).toISOString() },
  });

/** Ops' own flow takes over from the Visit day. */
async function takesOver(steps: Told): Promise<void> {
  const starts = ["visit_booked", "visit_moved"].map((event) => ({ event, often: "anew" }));
  const own = await added(steps === "a day before, in words that promote" ? promotional() : aboutTheirVisit());
  await passAll(own);
  const text = JSON.stringify({ starts, only_for: [], leaves: [], steps: STEPS[steps], falls: [] }).replace(OWN, own);
  const definition = FlowDefinition.parse(JSON.parse(text));
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at) VALUES ('two', 'two', 90, 0, 0, '{}', ?1)`,
    later(-600).toISOString(),
  );
  await run("INSERT INTO flow_versions (flow_id, version, definition) VALUES ('two', 1, ?1)", text);
  const draft = { version: 1, text, definition };
  const others = { booking: "on", moves: "on", day: "off" } as const;
  const before = async () => {
    await enterIfAble(
      { db: env.DB, now: later(-400), log: createLogger(), valueOf: await settingValues(env.DB) },
      "day",
    );
    return [];
  };
  const put = { ...by(-400), id: "two", draft, live: null, others, changes: null, before };
  expect(await putInForce(env.DB, put)).toEqual({ kind: "done" });
}

/** The visit is booked while ops' own is the one on, and the Visit day goes on again. */
async function handedBack(steps: Told, other: "on" | "off"): Promise<void> {
  await takesOver(steps);
  await booked(-300);
  await looks(later(-299));
  await switched("day", true, -200, { two: other });
  // Three hours after it was booked.
  await looks(later(-119));
}

async function move(from: number, to: number, minute: number): Promise<void> {
  const [was_start, now_start] = [later(from).toISOString(), later(to).toISOString()];
  const moved = {
    kind: "moved",
    notice: "free",
    was_start,
    now_start,
    created_at: later(minute).toISOString(),
  } as const;
  await writeRow("visit_changes", { id: `c-${String(minute)}`, appointment_id: "v", person_id: WHO, ...moved }, {});
  await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", now_start);
}

/** Ops' own took the visit as it was moved, and the Visit day, off by then, has it still as it is moved back. */
async function bothHold(steps: Told): Promise<void> {
  await booked(-500);
  await takesOver(steps);
  await move(START, START + 3 * DAY, 5);
  await looks(later(6));
  await move(START + 3 * DAY, START, 10);
  await looks(later(11));
}

/** What becomes of a message of ops' own flow,and how many minutes after it was written. */
type Fate = readonly ["sent" | "failed" | "skipped" | "refused once sent", number];

/** Each minute from `minute` on, for a while: ops' own flow looks, its messages come to their fate, the Visit day looks. */
async function evening(minute: number, [state, after]: Fate, order: "two first" | "day first"): Promise<void> {
  for (let at = minute; at < minute + 6; at += 1) {
    const OF_TWO = "flow_run_id IN (SELECT id FROM flow_runs WHERE flow_id = 'two')";
    if (state === "refused once sent")
      await run(
        `UPDATE outbound_messages SET state = 'failed'
         WHERE state = 'sent' AND delivered_at IS NULL AND sent_at <= ?1 AND ${OF_TWO}`,
        later(at - 2).toISOString(),
      );
    await run(
      `UPDATE outbound_messages SET state = ?1, sent_at = IIF(?1 = 'sent', ?3, NULL), delivered_at = IIF(?4, ?3, NULL)
       WHERE state = 'queued' AND created_at <= ?2 AND ${OF_TWO}`,
      state === "refused once sent" ? "sent" : state,
      ...[later(at - after).toISOString(), later(at).toISOString(), state === "sent" ? 1 : 0],
    );
    if (order === "two first") await looks(later(at));
    await serve([EVENING_BEFORE], later(at));
    if (order === "day first") await looks(later(at));
  }
}

/** The messages that reach the client from `minute` on, by flow. */
async function reached(minute: number): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT r.flow_id AS flow FROM outbound_messages m JOIN flow_runs r ON r.id = m.flow_run_id
     WHERE m.state IN ('queued', 'sent') AND m.created_at >= ?1 ORDER BY m.created_at`,
  )
    .bind(later(minute).toISOString())
    .all<{ flow: string }>();
  return results.map(({ flow }) => flow);
}

beforeEach(async () => {
  await begin();
  await aTechnician({ id: "t1" });
  await brought("day");
  await brought("booking");
  await brought("moves");
});

const FATES: readonly Fate[] = [
  ["sent", 1],
  ["sent", 3],
  ["failed", 1],
  ["skipped", 3],
  ["refused once sent", 1],
];
const ORDERS = ["two first", "day first"] as const;
/** The evening before the visit's first day, or that of three days before it, which is today. */
const reminds = (told: Told) => (told === "three days before" ? EVENING : START - DAY + 4 * HOUR);

/** The visit is moved before the other's reminder, or half an hour after it; to some days on, or to tomorrow. */
const MOVES: readonly (readonly [string, readonly Told[], (told: Told) => { at: number; to: number }])[] = [
  [
    "moved before the other tells of it",
    [
      "a day before",
      "a day before, and once after it",
      "three days before",
      "three hours after it was booked or moved",
      "twenty hours before, in our reminder's words",
    ],
    () => ({ at: 5, to: START + 7 * DAY }),
  ],
  [
    "moved on, once told of",
    [
      "a day before",
      "a day before, and once after it",
      "a day before, and two hours before",
      "a day before, in our reminder's words",
      "twenty hours before, in our reminder's words",
    ],
    (told) => ({ at: reminds(told) + 30, to: START + 4 * DAY }),
  ],
  ["brought nearer, once told of", ["three days before"], (told) => ({ at: reminds(told) + 30, to: DAY + 2 * HOUR })],
];
const CASES = MOVES.flatMap(([moved, tolds, moves]) =>
  tolds.flatMap((told) =>
    (["off", "on"] as const).flatMap((other) =>
      FATES.flatMap((fate) => ORDERS.map((order) => [told, moved, other, fate, order, moves(told)] as const)),
    ),
  ),
);

describe("a visit another flow held as the Visit day went on again", () => {
  it.each(CASES)("is told of once by one: %s, %s, the other %s, its message %s, %s", async (...given) => {
    const [told, , other, fate, order, moved] = given;
    await handedBack(told, other);
    if (moved.at > reminds(told)) await evening(reminds(told), fate, order);
    await move(START, moved.to, moved.at);
    await looks(later(moved.at + 1));
    for (const days of told === "three days before" ? [3, 1] : [1]) {
      const at = moved.to - days * DAY + 4 * HOUR;
      if (at > moved.at - HOUR) await evening(Math.max(moved.at + 2, at), fate, order);
    }
    const has = await reached(moved.at);
    // Ops who keep both on have each say its own, but for the reminder itself.
    if (other === "on" && !told.endsWith("in our reminder's words")) expect(has.length).toBeGreaterThan(0);
    else expect(has).toHaveLength(1);
  });

  it.each(
    (["a day before", "a day before, in our reminder's words"] as const).flatMap((told) =>
      FATES.flatMap((fate) => ORDERS.map((order) => [told, fate, order] as const)),
    ),
  )("is told of once where both hold it: %s, its message %s, %s", async (told, fate, order) => {
    await bothHold(told);
    await evening(START - DAY + 4 * HOUR, fate, order);
    expect(await reached(0)).toHaveLength(1);
    // The next evening either still has what may go however late, though the first one's is queued yet.
    await evening(START + 4 * HOUR, fate, order);
    expect(await reached(0)).toHaveLength(1);
  });

  it("holds the Visit day's back for a phone that is off for some minutes, and no longer", async () => {
    await bothHold("a day before");
    const reminder = START - DAY + 4 * HOUR;
    await looks(later(reminder));
    await run("UPDATE outbound_messages SET state = 'sent', sent_at = ?1", later(reminder).toISOString());
    const dropped = async (minute: number) => {
      await serve([EVENING_BEFORE], later(reminder + minute));
      const { results } = await env.DB.prepare(
        `SELECT d.result FROM flow_steps_done d JOIN flow_runs r ON r.id = d.run_id WHERE r.flow_id = 'day'`,
      ).all<{ result: string }>();
      return results.map(({ result }) => result);
    };
    expect(await dropped(4)).toEqual([]);
    expect(await dropped(6)).toEqual(["not_sent"]);
  });

  describe.each([
    "a day before, in words that promote",
    "a day before, asking for a review",
    "a day before, asking them to refer",
    "a day before, asking how it goes",
  ] as const)("is told of by the Visit day though the other has another message that evening: %s", (told) => {
    beforeEach(() => aConsent(WHO, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" }));

    it.each(ORDERS)("where both hold it, %s", async (order) => {
      await bothHold(told);
      await evening(START - DAY + 4 * HOUR, ["sent", 1], order);
      expect((await reached(0)).toSorted()).toEqual(["day", "two"]);
    });

    it.each(ORDERS)("where the other held it as it was moved, %s", async (order) => {
      await handedBack(told, "off");
      await move(START, START + DAY, 5);
      await looks(later(6));
      await evening(START + 4 * HOUR, ["sent", 1], order);
      expect((await reached(5)).toSorted()).toEqual(["day", "two"]);
    });
  });

  // One no other flow would take: a message refused is Care's to see, as it is of any flow.
  it.each(["a day before", "a day before, in our reminder's words"] as const)(
    "is told of once by the other where it was never moved: %s",
    async (told) => {
      await handedBack(told, "off");
      await evening(START - DAY + 4 * HOUR, ["sent", 1], "two first");
      expect(await reached(0)).toEqual(["two"]);
    },
  );

  it("is told of by the Visit day once a reply has ended the other's before its reminder", async () => {
    await handedBack("a day before", "off");
    await move(START, START + DAY, 5);
    // As a fall-off that leads to an end leaves it.
    await run(
      "UPDATE flow_runs SET ended_at = ?1, outcome = 'done', step = NULL, on_step = NULL WHERE flow_id = 'two'",
      later(10).toISOString(),
    );
    await evening(START + 4 * HOUR, ["sent", 1], "two first");
    expect(await reached(5)).toEqual(["day"]);
  });

  it.each(["a day before", "a day before, and once after it"] as const)(
    "is told of by the Visit day once whoever the other held is stopped: %s",
    async (told) => {
      await handedBack(told, "on");
      await move(START, START + DAY, 5);
      await looks(later(6));
      await switched("two", false, 10, {}, true);
      await evening(START + 4 * HOUR, ["sent", 1], "two first");
      expect(await reached(5)).toEqual(["day"]);
    },
  );
});
