// A new call's drawer: what it is sent as and where a refusal is said (apps/ops/src/flows/new-call.ts).

import { describe, expect, it } from "vitest";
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
  kind: "demo",
  name: "First call",
  text: { en: "Hello, am I speaking to {first name}? ", hi: "" },
  tries: { most: "3", apart: "2" },
};

describe("a new call", () => {
  it("is sent in words the server takes, of its kind, whose answers are not its own to send", () => {
    const words = wordsOf(TYPED, LONGEST);
    expect(words).toEqual({
      call_kind: "demo",
      script: { en: "Hello, am I speaking to {{1}}?", hi: "" },
      asks: [],
      ...{ tries: 3, hours_apart: 2, longest: LONGEST },
    });
    expect(callWordRefusal(CallWords.parse(words))).toBeNull();
  });

  it("asks for all that is missing at once, and for its words once nothing else is", () => {
    expect(missingOf(NEW_CALL)).toEqual(["call_kind", "called"]);
    expect(missingOf({ ...NEW_CALL, kind: "demo", name: "First call" })).toEqual(["text_en"]);
    expect(missingOf(TYPED)).toEqual([]);
  });

  it("is tried from 1 to 10 times, from 1 to 72 hours apart", () => {
    for (const most of ["", "0", "11", "2.5"]) expect(wrongTries({ most, apart: "2" })).toBe("most");
    for (const apart of ["", "0", "73"]) expect(wrongTries({ most: "3", apart })).toBe("apart");
    expect(wrongTries({ most: "10", apart: "72" })).toBeNull();
    expect(missingOf({ ...TYPED, tries: { most: "0", apart: "2" } })).toEqual(["tries"]);
  });

  it("says a refusal of its words in their box, and in their language", () => {
    const refused = (field: string) => inItsBoxes({ code: "invalid_request", fields: [field] });
    expect(refused("hi.price")).toMatchObject({ refused: { fields: ["text_hi.price"] }, language: "hi" });
    expect(refused("en.holes")).toMatchObject({ refused: { fields: ["text_en.holes"] }, language: "en" });
    expect(refused("call_kind.gone")).toMatchObject({ refused: { fields: ["call_kind.gone"] }, language: null });
  });
});
