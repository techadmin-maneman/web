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

export const run = (sql: string, ...values: (string | number)[]) =>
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
