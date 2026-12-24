// A message whose words name a time a draft would no longer send it at (src/policy/flow-timing.ts), and the words that
// name one (src/policy/time-words.ts).

import { describe, expect, it } from "vitest";
import { approvedTemplate } from "../../../src/config/approved-templates.ts";
import { TEMPLATES } from "../../../src/config/message-templates.ts";
import { deniedIn, untrueIn } from "../../../src/policy/flow-timing.ts";
import type { FlowDefinition, FlowStep } from "../../../src/policy/flows.ts";
import { timesNamed } from "../../../src/policy/time-words.ts";
import { TIMED_KINDS, type TimedTemplate } from "../../../src/policy/timed-messages.ts";
import { FLOW_READS, flowRead } from "../apps/ops/flow-reads.ts";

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

  it("is untrue where it is new and a wait before it denies them, in a flow never published too", () => {
    const denied = [{ step: "reminder", word: "today", wait: "evening" }];
    expect(untrueIn(null, live, saying("See you today."))).toEqual(denied);
    expect(untrue(live, "See you today.", flow())).toEqual(denied);
    expect(untrueIn(null, live, saying("See you tomorrow."))).toEqual([]);
    // Nothing says when one with no wait before it goes.
    expect(untrueIn(null, flow(reminder), saying("See you today."))).toEqual([]);
  });

  it("is untrue of our own reminder hours before the visit, as it says tomorrow", () => {
    const hours: FlowStep = {
      id: "hours",
      kind: "wait",
      until: { before: "visit", by: { hours: 3 } },
      next: "reminder",
    };
    const said = new Map([["visit_reminder_v1", timesNamed(TEMPLATES.visit_reminder_v1)]]);
    expect(untrueIn(null, flow(hours, reminder), said)).toEqual([
      { step: "reminder", word: "tomorrow", wait: "hours" },
    ]);
  });
});

/** Every time a message the app came with names, in either language. */
const timesOf = (name: TimedTemplate) => [
  ...timesNamed(TEMPLATES[name]),
  ...timesNamed(approvedTemplate(name, "hi")?.body ?? ""),
];
const RELEASED = new Map((Object.keys(TIMED_KINDS) as TimedTemplate[]).map((name) => [name as string, timesOf(name)]));

describe("the released flows, with the words the app came with", () => {
  /** What is untrue once a wait of a released flow is another length. */
  const withWait = (id: string, wait: string, by: { hours: number } | { minutes: number } | { days: number }) => {
    const { definition } = flowRead(id);
    const steps = definition.steps.map((step) =>
      step.id === wait && step.kind === "wait" && "by" in step.until ? { ...step, until: { ...step.until, by } } : step,
    );
    return untrueIn(definition, { ...definition, steps }, RELEASED).map(({ step, word }) => `${step}: ${word}`);
  };

  it("say nothing untrue as they stand", () => {
    for (const { definition } of FLOW_READS)
      for (const [name, said] of RELEASED) expect(deniedIn(definition, name, said)).toBeNull();
  });

  it("keep words that are still true once a wait changes", () => {
    for (const minutes of [30, 60, 90]) {
      expect(withWait("day", "two_hours_before", { minutes })).toEqual([]);
      expect(withWait("day", "told_wait", { minutes })).toEqual([]);
    }
    expect(withWait("day", "told_wait", { hours: 5 })).toEqual([]);
    expect(withWait("own", "few_hours", { minutes: 30 })).toEqual([]);
    expect(withWait("own", "few_hours", { hours: 5 })).toEqual([]);
  });

  it("are held once a wait makes them untrue", () => {
    expect(withWait("day", "two_hours_before", { hours: 4 })).toEqual(["soon: soon"]);
    expect(withWait("own", "few_hours", { hours: 7 })).toEqual(["care: today"]);
    expect(withWait("own", "few_hours", { days: 1 })).toEqual(["care: today"]);
    expect(withWait("day", "evening_before", { days: 3 })).toEqual([
      "own_patch_reminder: tomorrow",
      "reminder_questions: tomorrow",
      "reminder: tomorrow",
    ]);
  });
});

describe("words about to be approved", () => {
  const denied = (now: FlowDefinition, text: string) => deniedIn(now, "visit_reminder_v1", timesNamed(text));
  const after = (by: { hours: number } | { days: number }): FlowDefinition =>
    flow({ id: "since", kind: "wait", until: { after: "visit", by }, next: "reminder" }, reminder);
  const hoursBefore = (hours: number): FlowDefinition =>
    flow({ id: "hours", kind: "wait", until: { before: "visit", by: { hours } }, next: "reminder" }, reminder);

  it("are denied by a wait in force they were never true of", () => {
    expect(denied(flow(before(3), reminder), "See you tomorrow.")).toEqual({
      step: "reminder",
      word: "tomorrow",
      wait: "evening",
    });
    expect(denied(flow(before(3), { ...reminder, off: true }), "कल मिलते हैं।")).toMatchObject({ word: "कल" });
    expect(denied(live, "See you today.")).toMatchObject({ word: "today" });
    expect(denied(live, "See you in two hours.")).toMatchObject({ word: "in two hours" });
    expect(denied(hoursBefore(4), "See you in two hours.")).toMatchObject({ word: "in two hours" });
    expect(denied(hoursBefore(4), "See you shortly.")).toMatchObject({ word: "shortly" });
    expect(denied(hoursBefore(2), "See you tomorrow.")).toMatchObject({ word: "tomorrow" });
    expect(denied(after({ days: 2 }), "Thank you for having us today.")).toMatchObject({ word: "today" });
    expect(denied(after({ hours: 3 }), "How is it a few weeks on?")).toMatchObject({ word: "weeks on" });
    expect(denied(after({ hours: 3 }), "एक महीना पहले")).toMatchObject({ word: "महीना पहले" });
    expect(denied(after({ hours: 17 }), "How has it been since yesterday?")).toMatchObject({ word: "yesterday" });
    expect(denied(after({ days: 2 }), "We have just serviced your patch.")).toMatchObject({ word: "just serviced" });
    expect(denied(hoursBefore(48), "See you tomorrow.")).toMatchObject({ word: "tomorrow" });
    expect(denied(hoursBefore(24), "See you today.")).toMatchObject({ word: "today" });
    expect(denied(after({ hours: 18 }), "Thank you for having us today.")).toMatchObject({ word: "today" });
  });

  it.each([
    "in about two hours",
    "in around 2 hrs",
    "within the next two hours",
    "in 90 mins",
    "within 1 hr",
    "in about 45 min",
    "two hours to go",
    "2 hours from now",
    "दो घंटे के भीतर",
    "डेढ़ घंटे में",
    "डेढ घंटे में",
    "ढाई घंटे में",
    "ढ़ाई घंटे में",
  ])("are denied four hours before a visit where they count two or so, and let be two hours before: %s", (word) => {
    expect(denied(hoursBefore(4), `${word}, see you.`)).toMatchObject({ word: word.normalize("NFC") });
    expect(denied(hoursBefore(2), `${word}, see you.`)).toBeNull();
  });

  it("are let be where they are true, or nothing says", () => {
    expect(denied(live, "See you tomorrow.")).toBeNull();
    expect(denied(live, "Please answer soon.")).toBeNull();
    expect(denied(hoursBefore(2), "See you soon, today, in two hours.")).toBeNull();
    expect(denied(after({ hours: 3 }), "We just finished today.")).toBeNull();
    expect(denied(after({ days: 21 }), "How is it a few weeks on?")).toBeNull();
    expect(denied(after({ hours: 24 }), "How has it been since yesterday?")).toBeNull();
    expect(denied(after({ hours: 72 }), "How is it a few days on?")).toBeNull();
    // The day turns on the visit's own hour, which no wait says.
    expect(denied(hoursBefore(24), "See you tomorrow.")).toBeNull();
    expect(denied(hoursBefore(8), "See you today.")).toBeNull();
    expect(denied(after({ hours: 9 }), "Thank you for having us today.")).toBeNull();
    expect(denied(after({ days: 0 }), "Thank you for having us today.")).toBeNull();
    // What is still to come is as true hours after a visit as days after.
    for (const ahead of [
      "We will call next week.",
      "Wash it two days later.",
      "परसों हम फ़ोन करेंगे।",
      "एक हफ़्ते बाद धोएँ।",
    ])
      expect(denied(after({ hours: 3 }), ahead)).toBeNull();
    expect(denied(flow(reminder), "See you tomorrow.")).toBeNull();
    expect(deniedIn(flow(before(3), reminder), "visit_booked_v1", timesNamed("See you tomorrow."))).toBeNull();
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

  it("are read however hours, minutes and weeks are said", () => {
    const said = {
      soon: ["See you shortly.", "जल्दी मिलते हैं।", "कुछ ही देर में मिलते हैं।"],
      counted: ["See you in two hours.", "Within 30 minutes.", "in an hour", "दो घंटे में मिलते हैं।", "30 मिनट में"],
      today: ["finished", "fitted", "refitted", "serviced", "replaced", "cleaned", "washed", "trimmed"].map(
        (done) => `We have just ${done} it.`,
      ),
      since: ["a week ago", "a week on", "last week", "पिछले हफ़्ते", "एक महीना पहले"],
      either: [
        "next week",
        "two days later",
        "परसों मिलते हैं।",
        "एक हफ़्ता हुआ",
        "हफ़्तों बाद",
        "हफ्तों बाद",
        "दिनों बाद",
      ],
    };
    for (const [time, texts] of Object.entries(said)) for (const text of texts) expect(named(text)).toEqual([time]);
    const nothing = [
      "Just reply here.",
      "You just need to rinse it.",
      "We just wanted to ask.",
      "We just added a time.",
      "We have just changed our prices.",
      "If you have just washed your hair patch, let it dry first.",
      "Let a just washed patch dry.",
    ];
    for (const none of [...nothing, "जल्दी से जल्दी", "Open 9 to 6, one visit."]) expect(named(none)).toEqual([]);
  });

  it("leave out a day something is asked of the reader on, and no other day in the same words", () => {
    const asked = [
      "Call us today.",
      "Hi {{1}}, book your free demo today!",
      "Your credits are ready. Please reply today",
      "To change it, message us today.",
      "आज ही कॉल करें।",
      "अपनी विज़िट आज ही बुक करें।",
      "नमस्ते {{1}}, अपना मुफ़्त डेमो आज ही बुक करें!",
      "हमें आज ही मैसेज करें",
      "कृपया आज ही जवाब दें।",
    ];
    for (const text of asked) expect(named(text), text).toEqual([]);
    const told = [
      "Your visit is today.",
      "Call us today. Your visit is today.",
      "Book your visit today at 4 pm.",
      "Reply today’s code.",
      "We call us today.",
      "You are booked today.",
      "The visit you book today.",
      "If you can’t come today, call us.",
      "Someone will call today.",
      "We will call you today.",
      "We will book your visit today.",
      "Shall we call you today?",
      "Shall we book your visit today?",
      "आज ही मिलते हैं।",
      "आज 4 बजे।",
      "आज ही कॉल करेंगे।",
      "हम आपको आज ही कॉल करेंगे।",
      "नेहा आपकी विज़िट के बारे में आज ही मैसेज करेंगी।",
      "हम आपकी विज़िट आज ही बुक करेंगे।",
      "क्या हम आज ही कॉल करें?",
      "क्या हम आपकी विज़िट आज ही बुक करें",
      "आज ही कॉल करें?",
    ];
    for (const text of told) expect(named(text), text).toEqual(["today"]);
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
