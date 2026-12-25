// How far back a promotional message for its day only is looked for (src/domain/flows/promotion-hours.ts): no further than
// one that waits for the morning can be, as a run taken on past its day is over. It is 9 am on 24 September 2026 in India.

import { describe, expect, it } from "vitest";
import { latestOf } from "../../../src/domain/flows/promotion-hours.ts";
import { openSpan } from "../../../src/policy/flow-times.ts";
import type { Action, Wait } from "../../../src/policy/flow-walk.ts";

const now = new Date("2026-09-24T09:00:00+05:30");
const promotion = (goes: "any_time" | "from_reminder_hour", promotional = true) =>
  ({
    ...{ id: "theirs", kind: "message", late: "same_day", goes, next: "end" },
    own: { copiedFrom: null, kind: promotional ? "promotional" : "service" },
  }) as unknown as Action;
const day = (at?: string): Wait["until"] => ({
  after: "visit",
  by: { days: 3 },
  ...(at === undefined ? {} : { at }),
});
const hours: Wait["until"] = { after: "visit", by: { hours: 48 } };

/** The day and time in India of the earliest moment looked for. */
function from(until: Wait["until"], step: Action, closes: number, hour = 18): string | undefined {
  const wait: Wait = { id: "eve", kind: "wait", until, next: "theirs" };
  const late = latestOf(step, wait, { hours: hour, now, promotionTimes: { opens: 540, closes } });
  const at = openSpan({ wait, late }, now, () => null)?.from;
  return typeof at !== "string" ? undefined : new Date(Date.parse(at) + 5.5 * 3_600_000).toISOString().slice(8, 16);
}

describe("the earliest visit a promotional message for its day only is looked for, three days on", () => {
  it.each([
    ["is of today's, the wait in whole days", day(), "any_time", 1260, "21T00:00"],
    ["is of today's, from the reminder hour", day(), "from_reminder_hour", 1260, "21T00:00"],
    ["is of today's, due in the hours", day("17:00"), "any_time", 1110, "21T00:00"],
    ["is of yesterday's, due as they are over", day("18:30"), "any_time", 1110, "20T00:00"],
    ["is of yesterday's, due after them", day("19:00"), "any_time", 1110, "20T00:00"],
    ["is of yesterday's, the reminder hour after them", day(), "from_reminder_hour", 1020, "20T00:00"],
    ["is of yesterday's close, by the hour", hours, "any_time", 1110, "21T18:29"],
  ] as const)("%s", (_which, until, goes, closes, earliest) => {
    expect(from(until, promotion(goes), closes)).toBe(earliest);
  });

  it("is of today's for a message that is not promotional, whenever it is due", () => {
    expect(from(day("19:00"), promotion("any_time", false), 1110)).toBe("21T00:00");
  });
});
