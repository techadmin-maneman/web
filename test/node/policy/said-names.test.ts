// The first name somebody gave on a call (src/policy/said-names.ts). Every one is made up.

import { describe, expect, it } from "vitest";
import { firstNameSaid } from "../../../src/policy/said-names.ts";

describe("what is no name", () => {
  it.each([
    ...[
      "Don't want to",
      "Won't tell",
      "Didn’t give",
      "I'll say later",
      "Refuses",
      "Declines",
      "Unavailable",
      "Unclear",
    ],
    ...["Inaudible", "Withheld", "Empty", "Blank", "Sharma Electricals", "Wife", "Papa", "Driver", "Bhaiya", "Brother"],
    ...["Security guard", "Their wife", "पत्नी", "पापा", "ड्राइवर", "Voicemail"],
  ])("%s", (said) => {
    expect(firstNameSaid(said)).toBeNull();
  });
});

describe("what was heard as a name", () => {
  it.each([
    ["Kabir", "Kabir"],
    [" kabir ", "Kabir"],
    ["KABIR", "Kabir"],
    ["Kabir Sen", "Kabir"],
    ["कबीर", "कबीर"],
    ["कबीर सेन", "कबीर"],
    ["K", "K"],
    ["k.", "K"],
    ["R. Pillai", "R"],
    ["O'Neil", "O'Neil"],
    ["Jean-Luc", "Jean-Luc"],
    ["DeVraj", "DeVraj"],
    ["José", "José"],
  ])("%s is recorded as %s", (said, name) => {
    expect(firstNameSaid(said)).toBe(name);
  });

  it.each([
    null,
    "",
    "  ",
    "No",
    "नहीं",
    "nahi",
    "Not telling",
    "I would rather not say it",
    "98100 00062",
    "Kabir2",
    "Asha Traders Pvt Ltd",
    "Sparrow Enterprises",
    "my name is Kabir",
    "Call me later please",
    "unknown",
    "N/A",
    "{{1}}",
    "kabir@example.com",
    "Kabirкабир",
    "😀",
    "K".repeat(60),
  ])("%s is no name", (said) => {
    expect(firstNameSaid(said)).toBeNull();
  });
});
