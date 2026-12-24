// A rule's refusal in the console's words (apps/ops/src/settings/rule-drafts.ts): one held against another rule says
// so in a sentence of its own (docs/decisions/0319-rules-that-hold-together.md); one within its own rule names its
// two boxes.

import { describe, expect, it } from "vitest";
import type { OpsSetting } from "../../../../../apps/ops/src/api.ts";
import { settings } from "../../../../../apps/ops/src/content/settings.ts";
import { MINUTE_OF_DAY } from "../../../../../src/config/setting-units.ts";
import { keyLabel, ruleRefusal } from "../../../../../apps/ops/src/settings/rule-drafts.ts";

const ruleNamed = (name: string, title: string) =>
  ({ name, title, kind: "number", unit: "hours", min: 0, max: 100, keys: null }) as unknown as OpsSetting;

describe("a rule refused against another", () => {
  it("says what the two rules must keep to, in a sentence of its own", () => {
    const booking = ruleNamed("booking_rules", "Booking rules");
    expect(ruleRefusal(booking, "figures_conflict", ["booking_rules.break_to", "working_hours.closes"])).toBe(
      settings.rules.crossConflicts["booking_rules|working_hours"],
    );
  });

  it("names a rule's own two boxes where they do not hold together", () => {
    const booking = ruleNamed("booking_rules", "Booking rules");
    const words = ruleRefusal(booking, "figures_conflict", ["booking_rules.break_to", "booking_rules.break_from"]);
    expect(words).toBe(settings.rules.figures_conflict(keyLabel(booking, "break_to"), keyLabel(booking, "break_from")));
  });

  it("says that one time must be after another, as the same time is refused too", () => {
    const calls = { ...ruleNamed("call_hours", "Call hours"), unit: MINUTE_OF_DAY } as OpsSetting;
    const words = ruleRefusal(calls, "figures_conflict", ["call_hours.closes", "call_hours.opens"]);
    expect(words?.replaceAll("\u00a0", " ")).toBe("“Calls until” must be after “Calls from”.");
  });

  it("says that one time can't be before another where the same time is let be", () => {
    const care = { ...ruleNamed("care_times", "Customer Care hours"), unit: MINUTE_OF_DAY } as OpsSetting;
    const said = (field: string, reached: string) =>
      ruleRefusal(care, "figures_conflict", [`care_times.${field}`, `care_times.${reached}`])?.replaceAll(
        "\u00a0",
        " ",
      );
    expect(said("answered_by", "opens")).toBe("“After-hours messages answered by” can’t be before “Care opens”.");
    expect(said("closes", "answered_by")).toBe("“Care closes” must be after “After-hours messages answered by”.");
  });
});
