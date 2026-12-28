// Someone in a flow whose first step is a call, for the tests of its calls.

import { env } from "cloudflare:workers";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { CALL_TIMES } from "../../../src/policy/calls.ts";
import { ENGINE, FlowDefinition } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { insertPerson } from "../tryon-fixtures.ts";

export const PERSON = "55555555-5555-4555-8555-5555555555c2";
export const MOBILE = "+919810000062";
/** Half past eleven in the morning in India. */
export const NOW = new Date("2026-10-05T06:00:00Z");
export const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

/** Care log a call to somebody, by them or by `outcome` not reached, so many minutes on. */
export const logged = (id: string, outcome: string, at: number, person = PERSON) =>
  run(
    `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
     VALUES (?1, ?2, 'call', ?3, 'ops@maneman.in', ?4)`,
    ...[id, person, outcome, after(at).toISOString()],
  );

/** What became of a call, as far as we know. */
export interface Rung {
  readonly state: "due" | "placing" | "placed" | "ended";
  readonly result?: string;
  readonly seconds?: number;
}
/** Every way a call may hold a wish that nobody has read. */
export const MAY_HOLD_A_WISH: readonly (readonly [string, Rung])[] = [
  ["its placing was never answered", { state: "placing" }],
  ["it was placed and is not read", { state: "placed" }],
  ["they answered and nobody can tell what they said", { state: "ended", result: "failed", seconds: 40 }],
];
/** A call to somebody, begun `at`, of no run. */
export const aCallTo = (person: string, { state, result, seconds }: Rung, at: Date) =>
  env.DB.prepare(
    `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
       placed_at, provider_call_id, ended_at, result, seconds, created_at)
     VALUES ('c-1', ?1, 'waitlist', 'first', 1, ?2, IIF(?2 = 'due', 0, 1), 2, ?3, IIF(?2 = 'due', NULL, 'bolna'),
       IIF(?2 = 'due', NULL, ?3), IIF(?2 IN ('due', 'placing'), NULL, 'p-1'), IIF(?2 = 'ended', ?3, NULL), ?4, ?5, ?3)`,
  )
    .bind(person, state, at.toISOString(), result ?? null, seconds ?? null)
    .run();

/** What ops set for the calls, as it is before anybody sets it. */
export const LIMITS = { ...CALL_TIMES, talks: 1, unanswered: 3 };
export const limits = () => Promise.resolve(LIMITS);

/** How the runs of their flow are read: every one, whatever became of what started it. */
export const SOURCE: Source = {
  flow: "credits",
  waits: [],
  starts: () => ({ sql: "", values: [] }),
  reads: () => ({ stands: "1 = 1", city: "NULL", moment: { name: "trigger" }, facts: {} }),
  gone: "never",
  closesBefore: () => null,
};

export const FLOW = FlowDefinition.parse({
  starts: [{ event: "number_left", often: "once_a_person" }],
  only_for: [],
  leaves: [],
  falls: [{ id: "lost", happens: "demo_lost", next: "end" }],
  steps: [
    {
      id: "first",
      kind: "call",
      script: { en: "Hello from Mane Man", hi: "" },
      asks: [{ key: "bald", name: "Whether they wear a patch", type: "yes_no" }],
      tries: 2,
      hours_apart: 2,
      hours: { from: 10, to: 19 },
      longest: { days: 1 },
      if_none: "quiet",
      next: "wears",
    },
    {
      id: "wears",
      kind: "branch",
      paths: [{ when: [{ step: "first", answer: "bald", is: true }], next: "thanks" }],
      otherwise: "end",
    },
    ...(["thanks", "quiet"] as const).map((id) => ({
      id,
      kind: "message",
      template: id === "thanks" ? "first_check_in_v1" : "second_check_in_v3",
      goes: "any_time",
      late: "any",
      next: "end",
    })),
    { id: "end", kind: "end", outcome: "done" },
  ],
});

export const run = (sql: string, ...values: (string | number | null)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
export const theCall = () => env.DB.prepare("SELECT state, tries, result, seconds, note, answers FROM calls").first();
export const theStep = () => env.DB.prepare("SELECT state, result FROM flow_steps_done WHERE step = 'first'").first();
export const idOfCall = async () => (await env.DB.prepare("SELECT id FROM calls").first<string>("id")) ?? "";
export const ended = async () => env.DB.prepare("SELECT outcome FROM flow_runs").first("outcome");

/** A code they entered proves their number, as signing in does. */
export const proves = () =>
  run(
    `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id, number_proved_at)
     VALUES ('lead-proved', ?1, ?2, 'form', 'crown', 'proved', ?2)`,
    PERSON,
    after(-200).toISOString(),
  );

/** Them with their number proved, the flow in force, and their run of it three hours old. */
export async function someoneToCall(): Promise<void> {
  await someoneNotProved();
  await proves();
}

/** The same, their number typed by who knows whom. */
export async function someoneNotProved(): Promise<void> {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('credits', 3, ?1, ?2, ?3)`,
    NOW.toISOString(),
    ENGINE,
    JSON.stringify(FLOW),
  );
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
       moment_at, started_at) VALUES ('run-1', 'credits', 2, 3, ?1, 'person', ?1, 'number_left', ?2, ?2, ?2)`,
    PERSON,
    after(-180).toISOString(),
  );
}

/** The same, whether to call them asked as `a-1`, for a day from now. */
export async function someoneAskedAbout(): Promise<void> {
  await someoneNotProved();
  await run("UPDATE flow_runs SET on_step = 'first'");
  await run(
    `INSERT INTO flow_steps_done (run_id, step, kind, state, made_id, at, due_at)
     VALUES ('run-1', 'first', 'call', 'waiting', 'c-1', ?1, ?2)`,
    NOW.toISOString(),
    after(24 * 60).toISOString(),
  );
  await run(
    `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
     VALUES ('c-1', ?1, 'run-1', 'credits', 'first', 3, 'due', 2, ?2, ?2)`,
    PERSON,
    NOW.toISOString(),
  );
  await run(
    `INSERT INTO call_asks (id, call_id, person_id, flow_id, flow_step, asked_at)
     VALUES ('a-1', 'c-1', ?1, 'credits', 'first', ?2)`,
    PERSON,
    NOW.toISOString(),
  );
}

/** Another flow's call to them, or to somebody else, asked about as `a-2` for the same day. */
export async function anotherFlowAsks(personId = PERSON): Promise<void> {
  const [at, until] = [NOW.toISOString(), after(24 * 60).toISOString()];
  const told = { ...FLOW, steps: [{ ...FLOW.steps[0], id: "told", next: "end" }] };
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('waitlist', 9, ?1, ?2, ?3)`,
    at,
    ENGINE,
    JSON.stringify(told),
  );
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
       moment_at, started_at, on_step) VALUES ('run-2', 'waitlist', 1, 9, ?1, 'person', ?1, 'number_left', ?2, ?2, ?2, 'told')`,
    personId,
    at,
  );
  await run(
    `INSERT INTO flow_steps_done (run_id, step, kind, state, made_id, at, due_at)
     VALUES ('run-2', 'told', 'call', 'waiting', 'c-2', ?1, ?2)`,
    at,
    until,
  );
  await run(
    `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
     VALUES ('c-2', ?1, 'run-2', 'waitlist', 'told', 9, 'due', 2, ?2, ?2)`,
    personId,
    at,
  );
  await run(
    `INSERT INTO call_asks (id, call_id, person_id, flow_id, flow_step, asked_at)
     VALUES ('a-2', 'c-2', ?1, 'waitlist', 'told', ?2)`,
    personId,
    at,
  );
}
