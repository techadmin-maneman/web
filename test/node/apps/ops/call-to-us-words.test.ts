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

const PLAIN = { result: "done", seconds: 40, passed: null, told_problem: false, new_lead: false } as const;
const TOLD_BOOKED = { led_to: [{ group: "told_booked" }] };
const BOOKED = { visit: { did: "booked" } } as const;
const MOVED = { visit: { did: "moved" } } as const;

it.each([
  ["booked a demo", BOOKED, "booked a demo", "Booked a demo"],
  ["moved a visit", MOVED, "moved a visit", "Moved a visit"],
  ["was told late of a demo", TOLD_BOOKED, "told a demo is booked, and it isn’t", "Demo not booked"],
  [
    "was told late of a move",
    { led_to: [{ group: "told_moved" }] },
    "told a visit is moved, and it isn’t",
    "Visit not moved",
  ],
  [
    "booked, and was told late of a second",
    { ...BOOKED, ...TOLD_BOOKED },
    "told a demo is booked, and it isn’t",
    "Demo not booked",
  ],
  [
    "was told late, and told of a problem",
    { ...TOLD_BOOKED, told_problem: true },
    "told a demo is booked, and it isn’t",
    "Demo not booked",
  ],
  ["moved, and told of a problem", { ...MOVED, told_problem: true }, "told us of a problem", "Told us of a problem"],
  [
    "was told late, and asked us to stop",
    { ...TOLD_BOOKED, result: "asked_not_to_be_called" },
    "asked not to be called",
    "Asked not to be called",
  ],
  [
    "booked, and asked us to stop",
    { ...BOOKED, result: "asked_not_to_be_called" },
    "asked not to be called",
    "Asked not to be called",
  ],
  [
    "booked, and spoke to Care",
    { ...BOOKED, passed: "taken", result: "asked_for_person" },
    "booked a demo",
    "Booked a demo",
  ],
  ["booked, and became a lead", { ...BOOKED, new_lead: true }, "booked a demo", "Booked a demo"],
  ["moved, and was cut off", { ...MOVED, result: "failed" }, "moved a visit", "Moved a visit"],
] as const)("says of a visit asked for by one who %s", (_, beside, line, badge) => {
  const call = { ...PLAIN, ...beside };
  expect(timeline.callToUs.what(call)).toBe(`Called us, ${line}`);
  expect(timeline.callToUs.cameTo(call)).toBe(badge);
});
