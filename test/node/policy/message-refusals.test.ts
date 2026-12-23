// Which refusals say WhatsApp no longer sends a template (src/policy/message-refusals.ts), by its code or by the
// sentence MSG91 gives, and which are the message's own fault or its number's.

import { describe, expect, it } from "vitest";
import { templateGoneBy, templateGoneIn } from "../../../src/policy/message-refusals.ts";

describe("a template WhatsApp no longer sends", () => {
  it.each([
    ["132001", "DELETED"],
    ["132015", "PAUSED"],
    ["132016", "DISABLED"],
    ["132000", null],
    ["132012", null],
    ["131049", null],
    [null, null],
  ])("is told by its code: %s", (code, gone) => {
    expect(templateGoneBy(code)).toBe(gone);
  });

  it.each([
    ["132001: Template name does not exist in the translation", "DELETED"],
    ["(#132015) Template is paused", "PAUSED"],
    ['{"code":132016,"title":"Template is disabled"}', "DISABLED"],
    ["Template not found", "DELETED"],
    ["The template does not exist", "DELETED"],
    ["template not approved for 919810000001", "DELETED"],
    ["Template demo is PAUSED", "PAUSED"],
    ["This template was disabled", "DISABLED"],
  ])("is told by what the refusal says: %s", (said, gone) => {
    expect(templateGoneIn(said)).toBe(gone);
  });

  it.each([
    ["another code, whatever its words", "132007: Template not found"],
    ["a param", "Template param not found"],
    ["a variable", "Template variable does not exist"],
    ["a component", "Template component not found"],
    ["a button", "Template button not found"],
    ["a header", "Template header not found"],
    ["a picture", "Template image not found"],
    ["the number", "Number not found for template"],
    ["the person", "Template recipient does not exist"],
    ["no template", "Session not found"],
    ["a template, but not that it is gone", "Template is too long"],
    ["nothing", ""],
  ])("is not told by a refusal for %s", (_about, said) => {
    expect(templateGoneIn(said)).toBeNull();
  });
});
