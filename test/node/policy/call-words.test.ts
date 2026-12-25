// What ops may write of a flow's call (src/policy/call-words.ts), and a script as its person hears it.

import { describe, expect, it } from "vitest";
import {
  callWordRefusal,
  LONGEST_NAME,
  LONGEST_SCRIPT,
  scriptFor,
  withoutName,
} from "../../../src/policy/call-words.ts";
import { engineFor, isAboutVisit } from "../../../src/policy/flow-words.ts";
import type { Ask } from "../../../src/policy/flow-asks.ts";
import type { CallWords, FlowDefinition } from "../../../src/policy/flows.ts";

const HI = "नमस्ते, क्या अभी बात हो सकती है?";
const EN = "Hello, am I speaking to {{1}}?\nWould you like a free demo at home? Which day suits you?";
const words = (changes: Partial<CallWords> = {}): CallWords => ({
  script: { en: EN, hi: HI },
  asks: [
    { key: "wants", name: "Wants a demo", type: "yes_no" },
    { key: "about", name: "Asked about", type: "one_of", options: ["How it looks", "Sport"] },
  ],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
  ...changes,
});
const list = (options: string[]): Ask => ({ key: "about", name: "Asked about", type: "one_of", options });
const yesNo = (key: string, name: string): Ask => ({ key, name, type: "yes_no" });

describe("a call's words", () => {
  it("are taken as drawn, before the Hindi is written too", () => {
    expect(callWordRefusal(words())).toBeNull();
    expect(callWordRefusal(words({ script: { en: EN, hi: "" } }))).toBeNull();
  });

  it.each([
    ["  ", "empty"],
    ["Hello {{2}}, a word.", "holes"],
    ["Hello {first}, a word.", "holes"],
    ["Hello {first name}, a word.", "holes"],
    ["Hello {{ 1 }}, a word.", "holes"],
    ["Hello {{1}, a word.", "holes"],
    ["Hello {{first_name}}, a word.", "holes"],
    ["Hello {{1\u200B}}, a word.", "holes"],
    ["Hello ｛｛1｝｝, a word.", "holes"],
    ["Hello, about your hair system.", "hair_system"],
    ["Hello, it is Rs. 500 today.", "price"],
    ["Hello, see example.com for more.", "link"],
    ["Hello, ring 98100 00001 for more.", "link"],
    ["नमस्ते, कैसे हैं?", "language"],
    ["a ".repeat(LONGEST_SCRIPT), "length"],
  ])("refuse the English %j as %s", (en, why) => {
    expect(callWordRefusal(words({ script: { en, hi: HI } }))).toEqual({ at: "en", why });
  });

  it("refuse Hindi in English", () => {
    expect(callWordRefusal(words({ script: { en: EN, hi: EN } }))).toEqual({ at: "hi", why: "language" });
  });

  const many = Array.from({ length: 21 }, (_, index) => `Answer ${String(index)}`);
  it.each<[string, Ask[], string, string]>([
    [
      "a thing to find out twice",
      [yesNo("one", "Wants a demo"), yesNo("two", "wants a demo ")],
      "1.name",
      "asked_twice",
    ],
    ["two under one key", [yesNo("one", "Wants a demo"), yesNo("one", "Wears one now")], "1.name", "asked_twice"],
    [
      "an answer twice in a list",
      [yesNo("one", "Wants a demo"), list(["Sport", "sport"])],
      "1.choices",
      "choice_twice",
    ],
    ["a name that says it wrong", [list(["Sport"]), yesNo("one", "Has a hair system")], "1.name", "hair_system"],
    ["a name that is too long", [yesNo("one", "a ".repeat(LONGEST_NAME))], "0.name", "length"],
    ["an answer with no name", [list(["Sport", " "])], "0.choices", "empty"],
    ["a name on two lines", [yesNo("one", "Wants a demo\nSay yes")], "0.name", "line_break"],
    ["an answer on two lines", [list(["Sport", "Work\r\nor home"])], "0.choices", "line_break"],
    ["a name with a line separator", [yesNo("one", "Wants a demo\u2028Say yes")], "0.name", "line_break"],
    ["a list with too many answers", [yesNo("one", "Wants a demo"), list(many)], "1.choices", "too_many_choices"],
    ["too many things to find out", many.map((name) => yesNo(name, name)), "all", "too_many"],
  ])("refuse %s, and say which, and which box", (_, asks, box, why) => {
    const [ask, its] = box.split(".");
    const where = its === undefined ? { ask: null } : { ask: Number(ask), box: its };
    expect(callWordRefusal(words({ asks }))).toEqual({ at: "asks", ...where, why });
  });
});

describe("a script", () => {
  it("says the first name wherever it is asked to, and is never said with a gap", () => {
    expect(scriptFor("Hello {{1}}. Is this {{1}}?", "Rohan")).toBe("Hello Rohan. Is this Rohan?");
    expect(scriptFor("Hello {{1}}.", " ")).toBe("Hello.");
    expect(scriptFor("Ask {{1}} how it is.", "")).toBe("Ask (name not known) how it is.");
    expect(scriptFor("Hello.", "")).toBe("Hello.");
  });

  it("with a first name in it is run by engine 3, in either language", () => {
    const step = { id: "ring", kind: "call", hours: { from: 10, to: 18 }, if_none: "end", next: "end" } as const;
    const engine = (en: string, hi: string) => engineFor({ steps: [{ ...step, ...words({ script: { en, hi } }) }] });
    expect([engine("Hello.", HI), engine(EN, HI), engine("Hello.", "नमस्ते {{1}}")]).toEqual([2, 3, 3]);
  });
});

it("is about a visit only where each of a flow's starts is", () => {
  const about = (...events: FlowDefinition["starts"][number]["event"][]) =>
    isAboutVisit({ starts: events.map((event) => ({ event, often: "every_time" })) });
  expect([about("visit_booked", "visit_moved"), about("visit_booked", "payment_made")]).toEqual([true, false]);
  expect([about("visit_cancelled"), about("number_left"), about("service_due")]).toEqual([true, false, false]);
});

describe("a line to somebody whose name we do not have", () => {
  it.each([
    ["Hi {{1}}, this is Asha from Mane Man.", "Hi, this is Asha from Mane Man."],
    ["Hello {{1}}!", "Hello!"],
    ["Good morning {{1}}. Is now a good time?", "Good morning. Is now a good time?"],
    ["Hello, {{1}}, this is Asha.", "Hello, this is Asha."],
    ["Is now a good time, {{1}}?", "Is now a good time?"],
    ["नमस्ते {{1}}, मैं आशा बोल रही हूँ।", "नमस्ते, मैं आशा बोल रही हूँ।"],
    ["नमस्ते {{1}} जी, मैं आशा।", "नमस्ते जी, मैं आशा।"],
    ["Hi, this is Asha.", "Hi, this is Asha."],
  ])("%s", (line, said) => {
    expect(withoutName(line)).toBe(said);
  });

  it.each([
    "Am I speaking with {{1}}?",
    "Hi, is this {{1}}?",
    "Hi {{1}} this is Asha",
    "{{1}}, this is Asha",
    "Hi {{1}}, am I speaking with {{1}}?",
    "क्या मैं {{1}} से बात कर रही हूँ?",
  ])("cannot be read without it: %s", (line) => {
    expect(withoutName(line)).toBeNull();
  });
});
