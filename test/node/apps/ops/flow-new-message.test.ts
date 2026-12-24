// A new message's drawer: what it fills in, what it is sent as and where a refusal is said (apps/ops/src/flows/new-message.ts).

import { describe, expect, it } from "vitest";
import {
  detailsOf,
  inItsLanguage,
  missingOf,
  NEW_MESSAGE,
  sentOf,
  type MessageTyped,
} from "../../../../apps/ops/src/flows/new-message.ts";
import { said } from "../../../../apps/ops/src/content/said.ts";
import { boxError } from "@maneman/web-kit/refusal";
import { ownWordRefusal } from "../../../../src/policy/own-messages.ts";
import { flowRead } from "./flow-reads.ts";

const VISIT = detailsOf(flowRead("day").definition);
const TYPED: MessageTyped = {
  name: " Two days to go ",
  kind: "visit",
  hasButton: true,
  text: { en: "Hi {first name}, your visit is on {visit day}.", hi: "" },
  label: { en: "Pick a day", hi: "" },
};

describe("a new message", () => {
  it("offers the visit's day only in a flow about a visit", () => {
    expect(VISIT.map(({ name }) => name)).toEqual(["first name", "visit day", "booking link"]);
    const lead = detailsOf({ starts: [{ event: "number_left", often: "once_a_person" }] });
    expect(lead.map(({ name }) => name)).toEqual(["first name", "booking link"]);
  });

  it("is sent with its details by their marks, in words the server takes, and no Hindi until it is typed", () => {
    const sent = sentOf("day", TYPED, VISIT);
    const text = "Hi {{1}}, your visit is on {{2}}.";
    expect(sent).toEqual({
      ...{ flow: "day", name: "Two days to go", kind: "visit" },
      words: { en: { text, button: "Pick a day" }, hi: null },
    });
    expect(ownWordRefusal(text, { language: "en", aboutVisit: true, longest: 550 })).toBeNull();
    const both = sentOf("day", { ...TYPED, hasButton: false, text: { en: "Hello", hi: "नमस्ते" } }, VISIT);
    expect(both?.words).toEqual({ en: { text: "Hello", button: null }, hi: { text: "नमस्ते", button: null } });
  });

  it("asks for what is missing, one box at a time", () => {
    expect(missingOf(NEW_MESSAGE)).toBe("name");
    expect(missingOf({ ...TYPED, kind: "" })).toBe("kind");
    expect(missingOf({ ...TYPED, text: NEW_MESSAGE.text })).toBe("text_en");
    expect(missingOf({ ...TYPED, label: NEW_MESSAGE.label })).toBe("labels_en");
    expect(missingOf({ ...TYPED, name: "Two days\u202Eog ot" })).toBe("name");
    expect(missingOf(TYPED)).toBeNull();
  });

  it("says a refusal by its box, in the language it is of", () => {
    const refused = { code: "invalid_request", fields: ["hi.text.price"] };
    expect(inItsLanguage(refused)).toEqual({ refused: { ...refused, fields: ["text_hi.price"] }, language: "hi" });
    const both = { code: "invalid_request", fields: ["hi.labels.length", "en.text.price"] };
    expect(inItsLanguage(both)).toMatchObject({
      ...{ refused: { fields: ["labels_hi.length", "text_en.price"] }, language: "en" },
    });
    expect(inItsLanguage({ code: "offline" })).toEqual({ refused: { code: "offline" }, language: null });
  });

  it("says what is wrong in a box, and asks for words only where there are none", () => {
    const errors = { ...said.errors, text_en: said.errors.empty, labels_hi: said.errors.empty };
    const saysOf = (field: string, box: string) => boxError(errors, { code: "invalid_request", fields: [field] }, box);
    expect(saysOf("text_hi.price", "text_hi")).toBe(said.errors.price);
    expect(saysOf("labels_hi.length", "labels_hi")).toBe(said.errors.length);
    expect(saysOf("text_en", "text_en")).toBe(said.errors.empty);
    expect(saysOf("text_hi.price", "text_en")).toBeNull();
  });
});
