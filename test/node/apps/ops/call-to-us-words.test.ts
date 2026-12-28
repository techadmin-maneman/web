// What the console says a call made to us came to (apps/ops/src/content/timeline.ts).

import { expect, it } from "vitest";
import { timeline } from "../../../../apps/ops/src/content/timeline.ts";

it.each([
  ["told us of a problem", { told_problem: true }, "done", "Told us of a problem"],
  ["was passed to Care", { passed: "taken" }, "asked_for_person", "Passed to Care"],
  [
    "asked us to stop, whatever else they told us of",
    { told_problem: true },
    "asked_not_to_be_called",
    "Asked not to be called",
  ],
  ["spoke to Care, whatever it was read as", { passed: "taken" }, "done", "Passed to Care"],
  ["asked to be called back", {}, "call_later", "Asked to be called later"],
  ["asked for Care, who were away", {}, "asked_for_person", "Asked for a person"],
  ["became a lead", { new_lead: true }, "done", "New lead"],
  ["said what nobody can tell", {}, "failed", "Result not known"],
] as const)("says of one who %s", (_, beside, result, words) => {
  const call = { result, seconds: 40, passed: null, told_problem: false, new_lead: false, ...beside };
  expect(timeline.callToUs.cameTo(call)).toBe(words);
});

it.each([
  ["Wanted to go over a bill.", "taken", "Wanted to go over a bill. Passed to Care, who took the call."],
  ["Wanted to go over a bill", "taken", "Wanted to go over a bill. Passed to Care, who took the call."],
  [null, "taken", "Passed to Care, who took the call."],
  ["Wanted Care.", "missed", "Wanted Care."],
  [null, null, ""],
] as const)("says after the note that Care took the call: %s, %s", (text, passed, words) => {
  expect(timeline.callToUs.note({ result: "asked_for_person", text, passed, led_to: [] })).toBe(words);
});

it("says on the line what a call Care took was about", () => {
  const call = {
    result: "asked_for_person",
    seconds: 40,
    passed: "taken",
    told_problem: false,
    new_lead: false,
  } as const;
  expect(timeline.callToUs.what(call)).toBe("Called us, asked for a person");
});
