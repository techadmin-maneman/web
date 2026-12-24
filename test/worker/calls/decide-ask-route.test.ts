// Who may say whether a number is called, and what they are told (src/routes/ops/call-asks.ts).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { idOfCall, NOW, PERSON, run, someoneNotProved } from "./someone-to-call.ts";

const MANAGES = "growth.lead@maneman.test";
const ACTS = "growth@maneman.test";
const CARE = "care@maneman.test";

beforeEach(async () => {
  await someoneNotProved();
  await listStaff(MANAGES, ["growth:manage:national"]);
  await listStaff(ACTS, ["growth:act:national"]);
  await listStaff(CARE, ["customer_care:manage:national"]);
  await enforce();
  await run(
    `INSERT INTO flow_steps_done (run_id, step, kind, state, made_id, at, due_at) VALUES ('run-1', 'first', 'call', 'waiting', 'c-1', ?1, ?2)`,
    NOW.toISOString(),
    "2026-10-06T06:00:00.000Z",
  );
  await run("UPDATE flow_runs SET on_step = 'first'");
  await run(
    `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
     VALUES ('c-1', ?1, 'run-1', 'credits', 'first', 3, 'due', 2, ?2, ?2)`,
    PERSON,
    NOW.toISOString(),
  );
  await run(
    `INSERT INTO call_asks (id, call_id, person_id, flow_id, flow_step, asked_at) VALUES ('a-1', ?1, ?2, 'credits', 'first', ?3)`,
    await idOfCall(),
    PERSON,
    NOW.toISOString(),
  );
});

const decides = (email: string, decision: string, id = "a-1") =>
  request(opsAs(person(email)), `/api/call-asks/${id}/decision`, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ decision }),
  });

it("is Growth's to manage, and nobody else's", async () => {
  for (const email of [ACTS, CARE]) expect((await decides(email, "call")).status, email).toBe(403);
  expect(await env.DB.prepare("SELECT outcome FROM call_asks").first("outcome")).toBeNull();
  const answered = await decides(MANAGES, "dont_call");
  expect(await answered.json()).toEqual({ outcome: "dont_call", decided_by: MANAGES });
});

it("tells whoever comes second what was decided, and by whom", async () => {
  await decides(MANAGES, "call");
  await listStaff("second@maneman.test", ["growth:manage:national"]);
  const late = await decides("second@maneman.test", "dont_call");
  expect(await late.json()).toEqual({ outcome: "call", decided_by: MANAGES });
});

it("knows no ask it was not given, and no other answer", async () => {
  expect((await decides(MANAGES, "call", "a-2")).status).toBe(404);
  expect((await decides(MANAGES, "maybe")).status).toBe(400);
});
