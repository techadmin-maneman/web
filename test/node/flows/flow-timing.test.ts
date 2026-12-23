// A message whose words name a time a draft would no longer send it at (src/policy/flow-timing.ts), and the words that
// name one (src/policy/time-words.ts).

import { describe, expect, it } from "vitest";
import { TEMPLATES } from "../../../src/config/message-templates.ts";
import { TIMED_KINDS } from "../../../src/domain/flows/step-kinds.ts";
import { untrueIn } from "../../../src/policy/flow-timing.ts";
import type { FlowDefinition, FlowStep } from "../../../src/policy/flows.ts";
import { timesNamed } from "../../../src/policy/time-words.ts";

type Message = Extract<FlowStep, { kind: "message" }>;
const reminder: Message = {
  id: "reminder",
  kind: "message",
  template: "visit_reminder_v1",
  goes: "from_reminder_hour",
  late: "same_day",
  next: "end",
};
const before = (days: number, next = "reminder", id = "evening"): FlowStep => ({
  id,
  kind: "wait",
  until: { before: "visit", by: { days } },
  next,
});
const end: FlowStep = { id: "end", kind: "end", outcome: "done" };
const flow = (...steps: FlowStep[]): FlowDefinition => ({
  starts: [{ event: "visit_booked", often: "once_a_subject" }],
  only_for: [],
  leaves: [],
  falls: [],
  steps: [...steps, end],
});
const saying = (text: string) => new Map([["visit_reminder_v1", timesNamed(text)]]);
const live = flow(before(1), reminder);
const untrue = (now: FlowDefinition, text = "See you tomorrow.", was = live) => untrueIn(was, now, saying(text));

describe("a message whose words name a time", () => {
  it("is untrue once its wait, its hour or how late it goes changes, switched off too", () => {
    const moved = [{ step: "reminder", word: "tomorrow", wait: "evening" }];
    expect(untrue(flow(before(3), reminder))).toEqual(moved);
    expect(untrue(flow(before(3), { ...reminder, off: true }))).toEqual(moved);
    expect(untrue(flow(before(1), { ...reminder, late: "any" }))).toEqual([{ ...moved[0], wait: null }]);
    const since: FlowStep = {
      id: "since",
      kind: "wait",
      until: { after: "trigger", by: { days: 3 } },
      next: "evening",
    };
    expect(untrue(flow(since, before(1), reminder))).toEqual([{ ...moved[0], wait: "since" }]);
  });

  it("is let be where its words name none, or it goes as it did", () => {
    expect(untrue(flow(before(3), reminder), "Your demo is on {{3}}.")).toEqual([]);
    expect(untrue(flow(before(5, "evening", "sooner"), before(1), reminder))).toEqual([]);
    expect(untrue(live)).toEqual([]);
  });

  it("may go back to the day its words name", () => {
    const was = flow(before(3), reminder);
    expect(untrue(live, "See you tomorrow.", was)).toEqual([]);
    expect(untrue(flow(before(0), reminder), "See you today.", was)).toEqual([]);
    expect(untrue(flow(before(0), reminder), "See you tomorrow.", was)).toHaveLength(1);
  });
});

describe("the times a text names", () => {
  const named = (text: string) => timesNamed(text).map(({ time }) => time);

  it("are read in both languages, whole words alone", () => {
    expect(named("See you Tomorrow, and TODAY.")).toEqual(["tomorrow", "today"]);
    expect(named("कल मिलते हैं।")).toEqual(["tomorrow"]);
    expect(named("थोड़ी देर में मिलते हैं। आज 4 बजे।")).toEqual(["today", "soon"]);
    expect(named("How is it a few weeks on?")).toEqual(["since"]);
    for (const none of ["As soon as we start there.", "आजकल सब ठीक है?", "जल्द से जल्द", "On {{3}}, {{4}}."])
      expect(named(none)).toEqual([]);
  });

  it("are in the six timed messages the app came with that name one", () => {
    const says = Object.keys(TIMED_KINDS).filter(
      (name) => named(TEMPLATES[name as keyof typeof TIMED_KINDS]).length > 0,
    );
    expect(says.toSorted()).toEqual([
      "consultation_soon_v1",
      "own_patch_care_v1",
      "own_patch_reminder_v1",
      "second_check_in_v3",
      "visit_reminder_questions_v1",
      "visit_reminder_v1",
    ]);
  });
});
