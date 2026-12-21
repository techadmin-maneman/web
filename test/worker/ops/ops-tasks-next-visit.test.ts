// What ops still have to do, on the ops surface (src/routes/ops/tasks.ts), Ops
// Console D2. NOW is Monday 21 September 2026, 12 noon in India. Nothing here
// is a real person, number or piece.
//
// There is no tasks table: each group is a queue read at the moment ops look,
// so a task appears when its row starts waiting and is gone once the row is
// decided. The tests put rows in those queues and read the board back.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import {
  PERSON,
  REFERRED,
  VISIT,
  REQUEST,
  CONSULTATION,
  person,
  consultationRequest,
  kitIssuedTo,
} from "./ops-tasks-fixtures.ts";
import { keepUpVisits } from "../fixtures/index.ts";

let ops: App;

interface Body {
  overdue: number;
  truncated: boolean;
  staff: string[];
  groups: {
    group: string;
    count: number;
    closable: boolean;
    tasks: { id: string; person: unknown; detail: string | null; owner: string | null }[];
  }[];
}

const tasks = async (): Promise<Body> => {
  await keepUpVisits();
  return (await request(ops, "/api/tasks")).json<Body>();
};

// A visit these fixtures leave with no technician, or open from a day past, is on the board too; each has its own test
// (test/worker/ops/tasks-open-visits.test.ts). So is a client consulted and not asked how they heard of us
// (test/worker/attribution/chats-calls-links.test.ts).
const UNLOOKED_AFTER = new Set(["unassigned_visit", "visit_left_open", "heard_from_missing"]);
const groupNames = (body: Body) => body.groups.map((each) => each.group).filter((group) => !UNLOOKED_AFTER.has(group));

const tasksIn = (body: Body, group: string) => body.groups.find((each) => each.group === group)?.tasks ?? [];

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await person(PERSON, "Rohit Malhotra", "+919810000001");
  await person(REFERRED, "Vikram Sethi", "+919810000002");
});

// The next visit, offered to the client and booked by them (docs/decisions/0086-the-next-visit-is-offered.md): ops
// step in when a fitted client is days past their next service with nothing booked, and when a client consulted and
// not fitted has nothing booked days after the consultation. Both are counted from the figures ops set.
describe("GET /api/tasks, the next visit", () => {
  /** A visit of Rohit's; 04:30 UTC is 10 am in India. */
  async function visitOf(id: string, type: string, start: string, status: string) {
    await env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, status, fsm_status,
         fsm_modified_at, synced_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?6, ?7, ?7)`,
    )
      .bind(id, `fsm-${id}`, PERSON, type, start, status, NOW.toISOString())
      .run();
  }

  async function firstFitAsked(window: string | null) {
    await env.DB.prepare(
      "INSERT INTO first_fit_requests (id, person_id, preferred_window, created_at) VALUES (?1, ?2, ?3, ?4)",
    )
      .bind(REQUEST, PERSON, window, "2026-09-01T06:00:00.000Z")
      .run();
  }

  /** The figures ops set in Settings · Rules, read by a fresh console, whose settings no earlier look has cached. */
  async function opsSet(days: Record<string, number>): Promise<Body> {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('booking_days', ?1, 'ops@localhost', ?2)",
    )
      .bind(JSON.stringify({ ...NEXT_VISIT_DAYS, ...days }), NOW.toISOString())
      .run();
    await keepUpVisits();
    return (await request(appFor("local", fakeDependencies(), {}, "ops"), "/api/tasks")).json<Body>();
  }

  it("lists an At-risk client a week past their next service with nothing booked, naming the visit and the day", async () => {
    // Done 1 August, due 31 August, at risk from 7 September.
    await visitOf(VISIT, "service", "2026-08-01T04:30:00.000Z", "completed");
    expect(tasksIn(await tasks(), "at_risk_client")).toEqual([
      {
        id: VISIT,
        person: { id: PERSON, name: "Rohit Malhotra" },
        facts: { group: "at_risk_client", last_visit_at: "2026-08-01T04:30:00.000Z", due_on: "2026-08-31" },
        detail: "2026-08-01T04:30:00.000Z 2026-08-31",
        since: "2026-09-06T18:30:00.000Z",
        due: "2026-09-08T18:30:00.000Z",
        owner: null,
      },
    ]);
  });

  // A client long gone stayed an overdue task for ever, and the overdue count only grew.
  it("leaves the board once the client counts as lost, after the days lapsed ops set", async () => {
    // Done 17 May: due 16 June, lapsed from 24 June, lost after 90 days lapsed, on 22 September. Read with the tasks
    // past the board's own lapse days, which this is not about.
    const tasks = async (): Promise<Body> => {
      await keepUpVisits();
      return (await request(ops, "/api/tasks?lapsed=include")).json<Body>();
    };
    await visitOf(VISIT, "service", "2026-05-17T04:30:00.000Z", "completed");
    expect(groupNames(await tasks())).toEqual(["at_risk_client"]);
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-05-16T04:30:00.000Z'").run();
    expect(groupNames(await tasks())).toEqual([]);
    // Done 15 July, lost after 30 days lapsed, on 21 September.
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-07-15T04:30:00.000Z'").run();
    expect(groupNames(await tasks())).toEqual(["at_risk_client"]);
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('lost_after_days', '30', 'ops@localhost', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    expect((await opsSet({})).groups).toEqual([]);
  });

  it("lists one on the day they fall at risk, and none the day before", async () => {
    await visitOf(VISIT, "service", "2026-08-16T04:30:00.000Z", "completed"); // at risk from 22 September
    expect(groupNames(await tasks())).toEqual([]);
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-08-15T04:30:00.000Z'").run();
    expect(groupNames(await tasks())).toEqual(["at_risk_client"]);
  });

  it("lists a client at risk a week past their own days, before their package's would", async () => {
    await visitOf(VISIT, "service", "2026-08-30T04:30:00.000Z", "completed"); // 15 days on: at risk from 21 September
    expect(groupNames(await tasks())).toEqual([]);
    await env.DB.prepare("UPDATE people SET service_every_days = 15 WHERE id = ?1").bind(PERSON).run();
    expect(groupNames(await tasks())).toEqual(["at_risk_client"]);
  });

  it("drops an At-risk client as soon as a visit is booked, or paid for and on its way to FSM", async () => {
    await visitOf(VISIT, "service", "2026-08-01T04:30:00.000Z", "completed");
    await visitOf("later-visit", "service", "2026-09-25T04:30:00.000Z", "scheduled");
    // The visit booked has no address to go to, which is a task of its own.
    expect(groupNames(await tasks())).toEqual(["address_to_confirm"]);
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = 'later-visit'").run();
    expect(groupNames(await tasks())).toEqual(["at_risk_client"]);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('t1', 'fsm-t1', 'Imran Qureshi', 'IQ', 1, ?1)",
      ).bind(NOW.toISOString()),
      kitIssuedTo("t1"),
      env.DB.prepare(
        `INSERT INTO slot_holds (id, person_id, type, date, window_label, technician_id, start_unit, amount,
           amount_ex_gst, gst_percent, state, expires_at, created_at, updated_at, confirmed_at)
         VALUES ('paid-hold', ?1, 'service', '2026-09-30', 'morning', 't1', 0, 200000, 200000, 0, 'held', ?2, ?2, ?2,
           ?2)`,
      ).bind(PERSON, NOW.toISOString()),
    ]);
    expect(groupNames(await tasks())).toEqual([]);
  });

  it("counts from the cadence of the client's package, and never lists a client who has not been fitted as at risk", async () => {
    await visitOf(VISIT, "service", "2026-08-01T04:30:00.000Z", "completed");
    await env.DB.prepare("UPDATE packages SET service_every_days = 45 WHERE code = 'standard'").run();
    expect((await opsSet({})).groups).toEqual([]);
    await env.DB.prepare("UPDATE packages SET service_every_days = 30 WHERE code = 'standard'").run();
    await env.DB.prepare("DELETE FROM ops_settings").run();
    // Only consulted, they are a First fit to book instead.
    await env.DB.prepare("UPDATE appointments SET type = 'consultation'").run();
    expect(groupNames(await tasks())).toEqual(["first_fit_to_book"]);
  });

  // The site's form asks for no first fit, so a consultation done is enough.
  it("lists a client consulted a week ago and not fitted, in the consultation's window, until the fit is booked", async () => {
    await visitOf(CONSULTATION, "consultation", "2026-09-10T04:30:00.000Z", "completed");
    expect(tasksIn(await tasks(), "first_fit_to_book")).toEqual([
      {
        id: PERSON,
        person: { id: PERSON, name: "Rohit Malhotra" },
        facts: {
          group: "first_fit_to_book",
          consulted_at: "2026-09-10T04:30:00.000Z",
          fit_window: "morning",
          picked: null,
        },
        detail: "2026-09-10T04:30:00.000Z morning",
        since: "2026-09-16T18:30:00.000Z",
        due: "2026-09-18T18:30:00.000Z",
        owner: null,
      },
    ]);
    await visitOf("the-fit", "first_fit", "2026-09-29T03:30:00.000Z", "scheduled");
    // Booked with no hair profile of ours, its details are Care's to fill in (ADR 0408).
    expect(groupNames(await tasks())).toEqual(["fit_details_missing", "address_to_confirm"]);
  });

  it("waits the days ops set after the consultation, and lists nobody before it is done", async () => {
    await visitOf(CONSULTATION, "consultation", "2026-09-10T04:30:00.000Z", "scheduled");
    expect(groupNames(await tasks())).toEqual([]);
    await env.DB.prepare("UPDATE appointments SET status = 'completed'").run();
    expect(groupNames(await tasks())).toEqual(["first_fit_to_book"]);
    expect(groupNames(await opsSet({ first_fit_to_book: 14 }))).toEqual([]);
  });

  // A client who said yes at the consultation waited a week for anyone to book their fit, though only ops could.
  it("lists a client consulted today at once while only ops book first fits", async () => {
    await visitOf(CONSULTATION, "consultation", "2026-09-21T04:30:00.000Z", "completed");
    expect(groupNames(await tasks())).toEqual([]);
    const opsBook = appFor(
      "local",
      fakeDependencies(),
      { selfServeBooking: false, selfServeConsultations: true },
      "ops",
    );
    const board = await (await request(opsBook, "/api/tasks")).json<Body>();
    expect(groupNames(board)).toEqual(["first_fit_to_book"]);
  });

  // Five months on the board held 168 tasks, every one overdue, the oldest from months before.
  it("leaves a task waiting past the lapse days off the board, counting it, and shows it when asked", async () => {
    await visitOf(CONSULTATION, "consultation", "2026-06-01T04:30:00.000Z", "completed");
    const board = await tasks();
    expect(groupNames(board)).toEqual([]);
    expect(board).toMatchObject({ lapsed: 1 });
    const all = await (await request(ops, "/api/tasks?lapsed=include")).json<Body>();
    expect(groupNames(all)).toEqual(["first_fit_to_book"]);
    expect(all).toMatchObject({ lapsed: 0 });
  });

  it("names no window after a consultation in the evening, which a first fit cannot start in", async () => {
    // 6 pm in India.
    await visitOf(CONSULTATION, "consultation", "2026-09-10T12:30:00.000Z", "completed");
    expect(tasksIn(await tasks(), "first_fit_to_book")[0]?.detail).toBe("2026-09-10T12:30:00.000Z any");
  });

  it("lists a client who declined the fit at a one visit, which ends as a consultation", async () => {
    await visitOf(CONSULTATION, "first_fit", "2026-09-10T04:30:00.000Z", "in_progress");
    await env.DB.prepare(
      "UPDATE appointments SET one_visit = 'declined', type = 'consultation', status = 'completed'",
    ).run();
    expect(tasksIn(await tasks(), "first_fit_to_book")).toMatchObject([{ id: PERSON }]);
  });

  it("lists a fitted client consulted again and not fitted since, and not as at risk", async () => {
    await visitOf(VISIT, "first_fit", "2026-07-01T04:30:00.000Z", "completed");
    expect(groupNames(await tasks())).toEqual(["at_risk_client"]);
    await visitOf(CONSULTATION, "consultation", "2026-09-10T04:30:00.000Z", "completed");
    expect(groupNames(await tasks())).toEqual(["first_fit_to_book"]);
  });

  it("says a consultation asked for came with a first fit asked for, and its window", async () => {
    await consultationRequest();
    await firstFitAsked("afternoon");
    expect(tasksIn(await tasks(), "consultation_request")[0]?.detail).toBe("2026-09-23 morning first_fit afternoon");
    await env.DB.prepare("UPDATE first_fit_requests SET preferred_window = NULL").run();
    expect(tasksIn(await tasks(), "consultation_request")[0]?.detail).toBe("2026-09-23 morning first_fit any");
  });
});
