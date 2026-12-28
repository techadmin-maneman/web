// What a call made to us comes to, and who has next what was asked for on it (src/policy/calls-to-us.ts).

import { expect, it } from "vitest";
import { callBackAt, nextOf, numberGiven, resultToUs } from "../../../src/policy/calls-to-us.ts";

const ENDED = new Date("2026-10-05T06:01:00.000Z");
const inDays = (days: number) => new Date(ENDED.getTime() + days * 24 * 60 * 60_000);
const THEY_SPOKE = [{ who: "assistant" }, { who: "person" }] as const;
const SILENT = [{ who: "assistant" }] as const;

it.each([
  ["they spoke", { result: "done", seconds: 40, transcript: THEY_SPOKE, passed: null }, "done"],
  ["they said nothing", { result: "done", seconds: 4, transcript: SILENT, passed: null }, "hung_up"],
  ["nothing is known of it", { result: "no_answer", seconds: 0, transcript: [], passed: null }, "hung_up"],
  ["no words of a talk are held", { result: "done", seconds: 40, transcript: [], passed: null }, "done"],
  ["nobody can read it", { result: "failed", seconds: 40, transcript: THEY_SPOKE, passed: "missed" }, "failed"],
  ["nobody took it", { result: "wrong_number", seconds: 9, transcript: SILENT, passed: "missed" }, "asked_for_person"],
  ["Care were busy", { result: "busy", seconds: 9, transcript: THEY_SPOKE, passed: "missed" }, "asked_for_person"],
  ["it went to voicemail", { result: "voicemail", seconds: 9, transcript: [], passed: "missed" }, "asked_for_person"],
  ["nobody answered", { result: "no_answer", seconds: 9, transcript: THEY_SPOKE, passed: null }, "failed"],
  [
    "they asked us to stop, and nobody took it",
    { result: "asked_not_to_be_called", seconds: 9, transcript: THEY_SPOKE, passed: "missed" },
    "asked_not_to_be_called",
  ],
] as const)("comes to one result where %s", (_, call, result) => {
  expect(resultToUs(call)).toBe(result);
});

const next = (call: Partial<Parameters<typeof nextOf>[0]>) => {
  const { followUp, careAt } = nextOf({
    ...{ result: "done", passed: null, back: null, problem: false, isSaid: false, isFollowedUp: true },
    ...{ ended: ENDED, now: inDays(0.01), ...call },
  });
  return { followUp, careAt };
};
const nobody = { followUp: null, careAt: null };

it.each([
  ["a time to come", { result: "call_later", back: inDays(4) }, { followUp: inDays(4), careAt: null }],
  ["the same, where no follow-up is seen", { back: inDays(4), isFollowedUp: false }, { ...nobody, careAt: inDays(4) }],
  ["a time that has come since", { back: inDays(0.005) }, { ...nobody, careAt: inDays(0.005) }],
  ["a time over 14 days off, for Care", { back: inDays(20), isFollowedUp: false }, { ...nobody, careAt: ENDED }],
  ["a time that cannot be used", { back: "unusable" }, { ...nobody, careAt: ENDED }],
  ["a person, at a time", { result: "asked_for_person", back: inDays(4) }, { ...nobody, careAt: inDays(4) }],
  ["anything, by a number only said", { isSaid: true }, { ...nobody, careAt: ENDED }],
  ["a stop, by a number only said", { result: "asked_not_to_be_called", isSaid: true }, { ...nobody, careAt: ENDED }],
  [
    "a stop, by one only said, that Care took",
    { result: "asked_not_to_be_called", isSaid: true, passed: "taken" },
    nobody,
  ],
  ["a time, on a call Care took", { back: inDays(4), passed: "taken" }, nobody],
  ["nothing", {}, nobody],
] as const)("leaves to whoever sees it: %s", (_, call, left) => {
  expect(next(call)).toEqual(left);
});

it.each([
  ["a day and a time", { day: "2026-10-06", time: "16:30" }, new Date("2026-10-06T11:00:00.000Z")],
  ["a time that was past, the next day", { day: null, time: "09:00" }, new Date("2026-10-06T03:30:00.000Z")],
  ["a day alone, as Care open", { day: "2026-10-07", time: null }, new Date("2026-10-07T04:00:00.000Z")],
  ["a day that is past", { day: "2026-10-01", time: null }, "unusable"],
  ["a day that is none", { day: "2026-02-30", time: null }, "unusable"],
  ["neither", { day: "", time: null }, null],
] as const)("calls back at %s", (_, asked, at) => {
  expect(callBackAt(asked, { ended: ENDED, opens: 570 })).toEqual(at);
});

it.each([
  ["98100 00073", "+919810000073"],
  ["+44 7700 900123", "+447700900123"],
  ["98100", null],
  [null, null],
])("takes only a whole number: %s", (said, number) => {
  expect(numberGiven(said)).toBe(number);
});
