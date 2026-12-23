// The messages and calls ops write themselves (src/policy/own-messages.ts, src/policy/flow-words.ts): the consent a kind
// brings, what the words are held to, and what publishing a flow asks of them.

import { describe, expect, it } from "vitest";
import {
  engineFor,
  wordProblems,
  type CallStep,
  type FlowEvent,
  type FlowWords,
  type OwnMessage,
} from "../../../src/policy/flow-words.ts";
import type { FlowStep } from "../../../src/policy/flows.ts";
import {
  categoryOfOwn,
  consentOfOwn,
  isOwnMessage,
  mayGoAs,
  newOwnMessageId,
  ownWordRefusal,
  withBookingLink,
  withoutBookingLink,
} from "../../../src/policy/own-messages.ts";

const ID = "own_0123456789abcdef01234567";
const message = (template: string, off?: true): FlowStep => ({
  id: "note",
  kind: "message",
  template,
  goes: "any_time",
  late: "any",
  next: "end",
  ...(off === undefined ? {} : { off }),
});
const call: CallStep = {
  id: "ring",
  kind: "call",
  script: { en: "Hello, is now a good time?", hi: "नमस्ते, क्या अभी बात हो सकती है?" },
  asks: [{ key: "wants", name: "Wants a demo", type: "yes_no" }],
  tries: 2,
  hours_apart: 3,
  hours: { from: 10, to: 18 },
  longest: { days: 2 },
  if_none: "end",
  next: "end",
};

describe("a kind of message", () => {
  it("brings its consent and WhatsApp's category with it", () => {
    expect([consentOfOwn("visit"), categoryOfOwn("visit")]).toEqual(["whatsapp_visits", "utility"]);
    expect([consentOfOwn("promotional"), categoryOfOwn("promotional")]).toEqual(["whatsapp_launches", "marketing"]);
  });

  it("never takes words filed as promotional under a visit's consent", () => {
    expect(mayGoAs("visit", "marketing")).toBe(false);
    expect(mayGoAs("visit", "utility")).toBe(true);
  });

  it("has an ID no template of the code's can have", () => {
    expect(isOwnMessage(newOwnMessageId())).toBe(true);
    expect(isOwnMessage("visit_reminder_v1")).toBe(false);
  });
});

describe("the words of one", () => {
  const refusal = (text: string, more: { language?: "en" | "hi"; aboutVisit?: boolean } = {}) =>
    ownWordRefusal(text, { language: "en", aboutVisit: true, longest: 550, ...more });

  it("takes the drawn ones, the last line ending on the booking link", () => {
    expect(
      refusal("Hi {{1}}, sorry this day didn’t work out.\nPick another for your free demo at home: {{3}}"),
    ).toBeNull();
    expect(refusal("Hi {{1}}, your visit is on {{2}}.\nNeed another day? Change it here: {{3}}")).toBeNull();
    expect(refusal("नमस्ते {{1}}, आपकी विज़िट {{2}} को है।", { language: "hi" })).toBeNull();
  });

  it.each(["Pick a day (on {{3}}).", "Is it {{3}}?", "{{3}}\nSee you soon.", "“{{3}}”, any day."])(
    "takes the booking link beside a space, a line's end or a sentence's punctuation, as in %j",
    (line) => {
      expect(refusal(`Hi {{1}}.\n${line}`)).toBeNull();
    },
  );

  it.each([
    ["  ", "empty"],
    ["Hi {{1}}, it is {{4}} today.", "holes"],
    ["Hi {first}, a word.", "holes"],
    ["Hi {first name}, a word.", "holes"],
    ["Hi {{ 1 }}, a word.", "holes"],
    ["Hi {{1}, a word.", "holes"],
    ["Hi {{1}}}, a word.", "holes"],
    ["Hi {{first_name}}, a word.", "holes"],
    ["Hi {{1\u200B}}, a word.", "holes"],
    ["Hi {{1}}.\nMore on ｛｛3｝｝ today.", "holes"],
    ["Hi {{1}}.\nMore on ｛first name｝ today.", "holes"],
    ["Hi {{1}}.\nMore on {{3}}ing.", "link_space"],
    ["Hi {{1}}.\nMore on {{3}}/free-now today.", "link_space"],
    ["Hi {{1}}.\nMore on {{3}}.html today.", "link_space"],
    ["Hi {{1}}.\nMore on x{{3}} today.", "link_space"],
    ["Hi {{1}}.\nMore on {{3}}{{3}} today.", "link_space"],
    ["{{1}}, a word for you.", "starts_on_detail"],
    ["Hi, we come on {{2}}", "ends_on_detail"],
    ["Hi {{1}}, about your hair.", "first_line"],
    ["Hi {{1}}.\nYour hair system is here.", "hair_system"],
    ["Hi {{1}}.\nIt is Rs. 500 today.", "price"],
    ["Hi {{1}}.\nSee example.com for more.", "link"],
    ["नमस्ते {{1}}, कैसे हैं?", "language"],
    [`Hi {{1}}. ${"a ".repeat(300)}`, "length"],
  ])("refuses %j as %s", (text, why) => {
    expect(refusal(text)).toBe(why);
  });

  it("refuses the visit's day in a flow about none", () => {
    expect(refusal("Hi, we come on {{2}}, at home.", { aboutVisit: false })).toBe("visit_day");
  });

  it("keeps the booking page's address, and gives the detail back", () => {
    const kept = withBookingLink("Book: {{3}}", "https://maneman.in/book");
    expect(kept).toBe("Book: https://maneman.in/book");
    expect(withoutBookingLink(kept, "https://maneman.in/book")).toBe("Book: {{3}}");
  });
});

describe("publishing a flow that holds one", () => {
  const passed = { category: "marketing", hasStop: true, saysVisitDay: false };
  const startedBy = (events: FlowEvent[]) => events.map((event) => ({ event, often: "every_time" as const }));
  const problems = (
    steps: FlowStep[],
    own: Partial<OwnMessage> | null,
    { calls = new Map(), events = ["visit_booked"] }: Partial<FlowWords> & { events?: FlowEvent[] } = {},
  ) => {
    const whole: OwnMessage = { kind: "promotional", needsVisit: false, words: passed, ...own };
    const messages = new Map(own === null ? [] : [[ID, whole]]);
    return wordProblems({ steps, starts: startedBy(events) }, { messages, calls }).map(({ problem }) => problem);
  };

  it("takes one whose words are passed under its consent", () => {
    expect(problems([message(ID)], {})).toEqual([]);
    expect(problems([message("visit_reminder_v1")], null)).toEqual([]);
  });

  it.each<[string, Partial<OwnMessage> | null, string]>([
    ["is not there", null, "is not there"],
    ["has no words passed", { words: null }, "has not passed"],
    ["has promotional words under a visit's consent", { kind: "visit" }, "too low a consent"],
    ["is promotional with no stop button", { words: { ...passed, hasStop: false } }, "no button"],
  ])("refuses one that %s", (_, own, why) => {
    expect(problems([message(ID)], own)).toEqual([expect.stringContaining(why)]);
  });

  it("refuses the visit's day where any of the flow's starts is about none", () => {
    const own = { kind: "visit", words: { category: "utility", hasStop: false, saysVisitDay: true } } as const;
    expect(problems([message(ID)], own)).toEqual([]);
    expect(problems([message(ID)], own, { events: ["visit_booked", "number_left"] })).toEqual([
      expect.stringContaining("about none"),
    ]);
  });

  it("refuses a copy written from its visit only where none of the flow's starts is about one", () => {
    const copy = { needsVisit: true };
    expect(problems([message(ID)], copy, { events: ["own_patch_marked", "own_patch_service_done"] })).toEqual([]);
    const refused = [expect.stringContaining("is written from a visit, and the flow starts from none")];
    expect(problems([message(ID)], copy, { events: ["own_patch_marked"] })).toEqual(refused);
    expect(problems([message(ID)], copy, { events: ["visit_cancelled", "number_left"] })).toEqual([
      expect.stringContaining("starts from cancelled ones alone"),
    ]);
  });

  it("asks nothing of a step switched off", () => {
    expect(problems([message(ID, true)], null)).toEqual([]);
  });

  it("refuses a call that is not the one approved, word for word", () => {
    const approved = (words: CallStep) => ({ calls: new Map([[call.id, [words]]]) });
    expect(problems([call], null)).toEqual([expect.stringContaining("no one has approved")]);
    expect(problems([call], null, approved({ ...call, tries: 3 }))).toHaveLength(1);
    expect(problems([call], null, approved({ ...call, asks: [] }))).toHaveLength(1);
    expect(problems([call], null, approved({ ...call, script: { hi: call.script.hi, en: call.script.en } }))).toEqual(
      [],
    );
    const unwritten = { ...call, script: { ...call.script, hi: "" } };
    expect(problems([unwritten], null, approved(unwritten))).toEqual([expect.stringContaining("no words")]);
  });

  it("says which engine runs it", () => {
    expect(engineFor({ steps: [message("visit_reminder_v1")] })).toBe(1);
    expect(engineFor({ steps: [call] })).toBe(2);
    expect(engineFor({ steps: [call, message(ID)] })).toBe(3);
  });
});
