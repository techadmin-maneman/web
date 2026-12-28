// What ops set for the calls made to us (src/domain/calls/call-rules.ts): empty or as it comes until it is set, once,
// and never to a number that would lead a caller back to the assistant.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { callRules } from "../../../src/domain/calls/call-rules.ts";
import { setCallRule } from "../../../src/domain/calls/setting-call-rules.ts";
import { ourNumbers } from "../../../src/domain/calls/our-numbers.ts";
import { CALL_RULES, callRuleKept, type CallRuleKey } from "../../../src/policy/call-rules.ts";
import { markDatabase } from "../basics.ts";
import { NOW, run } from "./someone-to-call.ts";

const CARE = "+919810000081";
const LINE = "+919810000082";
const isOurs = (number: string) => number === LINE;

beforeEach(() => markDatabase());

const set = (key: CallRuleKey, value: string | null, was: string | null) =>
  setCallRule(
    env.DB,
    { key, value, was },
    { actor: { kind: "staff", id: "neha@example.com" }, requestId: "rules", now: NOW },
  );
const audited = () => env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'call_rule.set'").first("n");

it("comes with no number and our own words, which are ones we would take", async () => {
  expect(await callRules(env.DB)).toEqual(CALL_RULES);
  expect([CALL_RULES.care_number, CALL_RULES.line_number]).toEqual([null, null]);
  for (const key of ["away_en", "away_hi"] as const)
    expect(callRuleKept(key, CALL_RULES[key], isOurs)).toEqual({ value: CALL_RULES[key], why: null });
});

it("is set once however often it is sent, and emptied again, each kept on record", async () => {
  expect(await set("care_number", CARE, null)).toEqual({ outcome: "done" });
  expect(await set("care_number", CARE, null)).toEqual({ outcome: "done" });
  expect([(await callRules(env.DB)).care_number, await audited()]).toEqual([CARE, 1]);
  expect(await set("care_number", null, CARE)).toEqual({ outcome: "done" });
  expect([(await callRules(env.DB)).care_number, await audited()]).toEqual([null, 2]);
});

it("is nothing set and nothing on record where it is set again to what it is", async () => {
  await set("care_number", CARE, null);
  expect(await set("care_number", CARE, CARE)).toEqual({ outcome: "done" });
  expect(await set("away_en", CALL_RULES.away_en, CALL_RULES.away_en)).toEqual({ outcome: "done" });
  expect(await audited()).toBe(1);
});

it("goes by our own words again once they are set back, with nothing kept of its own", async () => {
  await set("away_en", "Care are back at ten.", CALL_RULES.away_en);
  expect(await set("away_en", CALL_RULES.away_en, "Care are back at ten.")).toEqual({ outcome: "done" });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM call_rules").first("n")).toBe(0);
  expect(await audited()).toBe(2);
});

it("is not written over what somebody else set since it was read", async () => {
  await set("away_en", "Care are back at ten.", CALL_RULES.away_en);
  expect(await set("away_en", "Care are away.", CALL_RULES.away_en)).toEqual({ outcome: "conflict" });
  expect(await set("away_en", null, CALL_RULES.away_en)).toEqual({ outcome: "conflict" });
  expect((await callRules(env.DB)).away_en).toBe("Care are back at ten.");
});

it("never gives one number to both rules, though each was looked at before the other was written", async () => {
  const came = await Promise.all([set("care_number", CARE, null), set("line_number", CARE, null)]);
  expect(came.map(({ outcome }) => outcome).toSorted()).toEqual(["conflict", "done"]);
  expect(await audited()).toBe(1);
});

it("keeps nothing of a change whose record cannot be written", async () => {
  await run("CREATE TRIGGER fails BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'lost'); END");
  await expect(set("care_number", CARE, null)).rejects.toThrow();
  expect((await callRules(env.DB)).care_number).toBeNull();
});

it.each([
  ["care_number", " 98100 00081 ", CARE, null],
  ["care_number", "", null, null],
  ["care_number", "98100", null, "number"],
  ["care_number", "+91 98100 00082", null, "our_number"],
  ["line_number", "+91 11 4000 0000", "+911140000000", null],
  ["care_number", "+91 11 4000 0000", "+911140000000", null],
  ["away_en", " ", null, "empty"],
  ["away_en", "Hi {{1}}, Care are away.", null, "says_name"],
  ["away_hi", "Care are away now.", null, "language"],
] as const)("takes %s as %j for %j, or says why not: %j", (key, given, value, why) => {
  expect(callRuleKept(key, given, isOurs)).toEqual({ value, why });
});

it("counts what ops set among the numbers of ours", () => {
  const ours = ourNumbers({ calling: null, messaging: { msg91: null } } as never, {
    care_number: CARE,
    line_number: LINE,
  });
  expect([ours(CARE), ours(LINE), ours("+919810000083")]).toEqual([true, true, false]);
});
