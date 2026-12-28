// The rules for the calls made to us over the console's routes (src/routes/ops/call-rules.ts): who may read and set them,
// and what each refusal answers. Every number and word is made up.

import { beforeEach, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import { markDatabase, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

const NEHA = "neha.kapoor@maneman.test";
const ARJUN = "arjun.rao@maneman.test";
const MEERA = "meera.iyer@maneman.test";
const CARE = "+919810000081";
const LINE = "+919810000082";

interface Rules {
  readonly rules: Readonly<Record<string, string | null>>;
  readonly care_hours: { readonly opens: number; readonly closes: number };
  readonly mine: boolean;
}
const read = async (app: App): Promise<Rules> => (await request(app, "/api/call-rules")).json<Rules>();
const set = (app: App, rule: string, value: string, was: string | null) =>
  request(app, `/api/call-rules/${rule}`, {
    method: "PATCH",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ value, was }),
  });
const cameTo = async (answered: Promise<Response>) => {
  const response = await answered;
  const { error } = await response.json<{ error?: { code: string; fields?: string[] } }>();
  return [response.status, ...(error === undefined ? [] : [error.code, ...(error.fields ?? [])])];
};

let growth: App;
let care: App;
let agent: App;
beforeEach(async () => {
  await markDatabase();
  for (const [email, role] of [
    [NEHA, "growth"],
    [ARJUN, "care_manager"],
    [MEERA, "care_agent"],
  ] as const) {
    await listStaff(email, []);
    await holdRole(email, role);
  }
  await enforce();
  [growth, care, agent] = [opsAs(person(NEHA)), opsAs(person(ARJUN)), opsAs(person(MEERA))];
});

it("are both teams' to read, and only the team's to set that answers our line", async () => {
  expect(await read(care)).toEqual({ rules: CALL_RULES, care_hours: { opens: 570, closes: 1140 }, mine: true });
  expect((await read(growth)).mine).toBe(false);
  expect(await cameTo(set(growth, "care_number", CARE, null))).toEqual([403, "not_permitted"]);
  expect((await request(agent, "/api/call-rules")).status).toBe(403);
  expect((await set(agent, "care_number", CARE, null)).status).toBe(403);
  expect((await read(care)).rules).toEqual(CALL_RULES);
});

it("hold each number apart from the other, and take one again as it is", async () => {
  expect(await cameTo(set(care, "line_number", "98100 00082", null))).toEqual([200]);
  expect(await cameTo(set(care, "care_number", LINE, null))).toEqual([400, "invalid_request", "value.our_number"]);
  expect(await cameTo(set(care, "care_number", CARE, null))).toEqual([200]);
  expect(await cameTo(set(care, "care_number", CARE, CARE))).toEqual([200]);
  expect(await cameTo(set(care, "line_number", CARE, LINE))).toEqual([400, "invalid_request", "value.our_number"]);
  expect((await read(care)).rules).toEqual({ ...CALL_RULES, care_number: CARE, line_number: LINE });
  expect(await cameTo(set(care, "care_number", "", CARE))).toEqual([200]);
  expect((await read(care)).rules.care_number).toBeNull();
});

it.each([
  ["care_number", "98100", null, [400, "invalid_request", "value.number"]],
  ["away_en", "", CALL_RULES.away_en, [400, "invalid_request", "value.empty"]],
  ["away_hi", "Care are away.", CALL_RULES.away_hi, [400, "invalid_request", "value.language"]],
  ["away_en", "Care are back at ten.", "Care are out.", [409, "superseded"]],
] as const)("say why %s is not set to %j", async (rule, value, was, why) => {
  expect(await cameTo(set(care, rule, value, was))).toEqual(why);
  expect((await read(care)).rules).toEqual(CALL_RULES);
});
