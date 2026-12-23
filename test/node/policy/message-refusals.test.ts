// Which refusals say WhatsApp no longer sends a template (src/policy/message-refusals.ts), by its code alone, and which
// are about our account, or the message's own fault or its number's.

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
    ["132016", "DISABLED"],
    ["Message failed: (#132016) Template is disabled", "DISABLED"],
  ])("is told by the code its refusal gives: %s", (said, gone) => {
    expect(templateGoneIn(said)).toBe(gone);
  });

  it.each([
    ["another code, whatever its words", "132007: Template not found"],
    ["another code, one of these further in", "131026: Undeliverable at #132001"],
    ["our account", "Template messaging is disabled for your account"],
    ["our balance", "WhatsApp templates are paused as your wallet balance is low"],
    ["a pincode", "Undeliverable to House 4, Sector 7, 132001"],
    ["a longer number", "Failed for #1320015"],
    ["a sentence with no code", "Template not found"],
    ["nothing", ""],
  ])("is not told by a refusal for %s", (_about, said) => {
    expect(templateGoneIn(said)).toBeNull();
  });
});
