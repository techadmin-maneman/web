// A new call's drawer: what it is sent as and where a refusal is said (apps/ops/src/flows/new-call.ts).

import { boxError } from "@maneman/web-kit/refusal";
import { describe, expect, it } from "vitest";
import { callSaid } from "../../../../apps/ops/src/content/call-said.ts";
import { NEW_ASK } from "../../../../apps/ops/src/flows/finds.ts";
import {
  inItsBoxes,
  missingOf,
  NEW_CALL,
  wordsOf,
  wrongTries,
  type CallTyped,
} from "../../../../apps/ops/src/flows/new-call.ts";
import { callWordRefusal } from "../../../../src/policy/call-words.ts";
import { CallWords } from "../../../../src/policy/flows.ts";

const LONGEST = { hours: 24 };
const TYPED: CallTyped = {
  name: "First call",
  text: { en: "Hello, am I speaking to {first name}? ", hi: "" },
  asks: [
    { name: "Wants a demo", type: "yes_no", choices: "" },
    NEW_ASK,
    { name: "Asked about", type: "one_of", choices: "How it looks, Sport" },
  ],
  tries: { most: "3", apart: "2" },
};

describe("a new call", () => {
  it("is sent in words the server takes, without the answers nobody typed", () => {
    const words = wordsOf(TYPED, LONGEST);
    expect(words).toEqual({
      script: { en: "Hello, am I speaking to {{1}}?", hi: "" },
      asks: [
        { key: "wants_a_demo", name: "Wants a demo", type: "yes_no" },
        { key: "asked_about", name: "Asked about", type: "one_of", options: ["How it looks", "Sport"] },
      ],
      ...{ tries: 3, hours_apart: 2, longest: LONGEST },
    });
    expect(callWordRefusal(CallWords.parse(words))).toBeNull();
  });

  it("gives two answers whose names make one key a key each", () => {
    const asks = ["Day?", "Day!"].map((name) => ({ name, type: "words", choices: "" }) as const);
    expect(wordsOf({ ...TYPED, asks }, LONGEST)?.asks.map(({ key }) => key)).toEqual(["day", "day_2"]);
  });

  it("asks for what is missing, one box at a time, and for no answer where none is typed", () => {
    expect(missingOf(NEW_CALL)).toBe("called");
    expect(missingOf({ ...NEW_CALL, name: "First call" })).toBe("text_en");
    expect(missingOf({ ...TYPED, asks: [NEW_ASK] })).toBeNull();
    const listed = { name: "Asked about", type: "one_of", choices: "Sport" } as const;
    expect(missingOf({ ...TYPED, asks: [NEW_ASK, listed] })).toBe("ask1.choices");
    expect(missingOf({ ...TYPED, asks: [{ ...listed, name: "" }] })).toBe("ask0.name");
    expect(missingOf(TYPED)).toBeNull();
  });

  it("is tried from 1 to 10 times, from 1 to 72 hours apart", () => {
    for (const most of ["", "0", "11", "2.5"]) expect(wrongTries({ most, apart: "2" })).toBe("most");
    for (const apart of ["", "0", "73"]) expect(wrongTries({ most: "3", apart })).toBe("apart");
    expect(wrongTries({ most: "10", apart: "72" })).toBeNull();
    expect(missingOf({ ...TYPED, tries: { most: "0", apart: "2" } })).toBe("tries");
  });

  it("says a refusal by its box: the words' in their language, an answer's by where it stands on the screen", () => {
    const refused = (field: string) => inItsBoxes({ code: "invalid_request", fields: [field] }, TYPED.asks);
    expect(refused("hi.price")).toMatchObject({ refused: { fields: ["text_hi.price"] }, language: "hi" });
    expect(refused("en.holes")).toMatchObject({ refused: { fields: ["text_en.holes"] }, language: "en" });
    // The second sent stands third.
    expect(refused("asks.1.choices.price")).toMatchObject({
      refused: { fields: ["ask2.choices.price"] },
      language: null,
    });
    expect(refused("asks.too_many")).toMatchObject({ refused: { fields: ["asks.too_many"] }, language: null });
    const { refused: twice } = refused("asks.1.name.asked_twice");
    expect(boxError(callSaid.errors, twice, "ask2")).toBe(callSaid.errors.asked_twice);
    expect(boxError(callSaid.errors, twice, "called")).toBeNull();
  });
});
