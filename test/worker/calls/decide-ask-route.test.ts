// Who may say whether a number is called, and what they are told (src/routes/ops/call-asks.ts).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { someoneAskedAbout } from "./someone-to-call.ts";

const MANAGES = "growth.lead@maneman.test";
const ACTS = "growth@maneman.test";
const CARE = "care@maneman.test";

beforeEach(async () => {
  await someoneAskedAbout();
  await listStaff(MANAGES, ["growth:manage:national"]);
  await listStaff(ACTS, ["growth:act:national"]);
  await listStaff(CARE, ["customer_care:manage:national"]);
  await enforce();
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
