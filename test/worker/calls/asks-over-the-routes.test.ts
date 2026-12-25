// An ask as the minute's own work makes it, taken through the console: opened, given to someone, snoozed and decided
// (src/domain/calls/call-asks.ts, src/routes/ops/call-asks.ts, src/routes/ops/tasks.ts).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { callStep, messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { limits, MOBILE, NOW, PERSON, run, someoneNotProved, SOURCE } from "./someone-to-call.ts";
import { LINES } from "./two-providers.ts";

const NEHA = "neha@maneman.test";
const DELHI = "delhi@maneman.test";
const GURGAON = "gurgaon@maneman.test";
const VIEWER = "viewer@maneman.test";

let id: string;
beforeEach(async () => {
  await someoneNotProved();
  await run("UPDATE people SET said_city = 'Delhi' WHERE id = ?1", PERSON);
  await serveCalls(
    env.DB,
    () =>
      Promise.resolve({
        db: env.DB,
        now: NOW,
        log: createLogger(),
        hours: 18,
        valueOf: () => null,
        promotionTimes: PROMOTION_TIMES,
        kinds: { message: messageStep(env.DB, { awaiting: new Set() }), call: callStep },
      }),
    [SOURCE],
    {
      provider: LINES[0][1]().provider,
      settings: { allowlist: [] },
      requestId: "calls",
      limits,
      budget: createCallBudget(40),
    },
  );
  id = (await env.DB.prepare("SELECT id FROM call_asks").first<string>("id")) ?? "";
  await listStaff(NEHA, ["growth:manage:national"]);
  await listStaff(DELHI, ["growth:manage:city:Delhi"]);
  await listStaff(GURGAON, ["growth:manage:city:Gurgaon"]);
  await listStaff(VIEWER, ["growth:view:national"]);
  await enforce();
});

const as = (email: string, path: string, method = "GET", body?: unknown) =>
  request(opsAs(person(email)), path, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

it("is logged by its own id as it is opened", async () => {
  expect((await as(NEHA, `/api/call-asks/${id}`)).status).toBe(200);
  const { results } = await env.DB.prepare(
    "SELECT detail ->> '$.path' AS path FROM audit_log WHERE detail ->> '$.route' LIKE '/api/call-asks/%'",
  ).all();
  expect(results).toEqual([{ path: `/api/call-asks/${id}` }]);
});

it("is taken by someone, and snoozed", async () => {
  expect((await as(NEHA, "/api/tasks")).status).toBe(200);
  const taken = await as(NEHA, `/api/tasks/call_this_number/${id}/owner`, "PUT", { owner: NEHA });
  expect(await taken.json()).toEqual({ owner: NEHA });
  expect((await as(NEHA, `/api/tasks/call_this_number/${id}/snooze`, "POST", {})).status).toBe(200);
});

it("is opened and decided in its person's city alone", async () => {
  expect((await as(GURGAON, `/api/call-asks/${id}`)).status).toBe(404);
  expect((await as(GURGAON, `/api/call-asks/${id}/decision`, "POST", { decision: "call" })).status).toBe(404);
  expect(await env.DB.prepare("SELECT outcome FROM call_asks").first("outcome")).toBeNull();
  expect((await as(DELHI, `/api/call-asks/${id}`)).status).toBe(200);
  const decided = await as(DELHI, `/api/call-asks/${id}/decision`, "POST", { decision: "dont_call" });
  expect(await decided.json()).toEqual({ outcome: "dont_call", decided_by: DELHI });
});

it("shows one who only sees it the number Leads shows them, and takes no answer of theirs", async () => {
  await run(
    `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id) VALUES ('lead-1', ?1, ?2, 'form', 'crown', 'r')`,
    PERSON,
    NOW.toISOString(),
  );
  const { leads } = await (
    await as(VIEWER, "/api/leads/find", "POST", {})
  ).json<{ leads: { id: string; mobile: string }[] }>();
  const inLeads = leads.map(({ mobile }) => mobile);
  expect(inLeads).toEqual([MOBILE]);
  expect(await (await as(VIEWER, `/api/call-asks/${id}`)).json()).toMatchObject({ mobile: inLeads[0] });
  expect((await as(VIEWER, `/api/call-asks/${id}/decision`, "POST", { decision: "call" })).status).toBe(403);
});
