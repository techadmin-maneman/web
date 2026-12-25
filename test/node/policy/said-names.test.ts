// The first name somebody gave on a call (src/policy/said-names.ts): what was read of it, held to what they are heard to say.
// Every one is made up.

import { describe, expect, it } from "vitest";
import { EVERYDAY } from "../../../src/policy/everyday-words.ts";
import { firstNameSaid, NOT_NAMES } from "../../../src/policy/said-names.ts";

const person = (said: string) => ({ who: "person" as const, said });
const assistant = (said: string) => ({ who: "assistant" as const, said });
/** What is kept of a name where they were asked for theirs and said just that. */
const answered = (given: string | null, said = given ?? "") =>
  firstNameSaid(given, [assistant("May I know your name?"), person(said)]);

describe("what is no name, though they were asked for theirs and it is what they said", () => {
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
    ...["Unspecified", "Undisclosed", "Unidentified", "Unintelligible", "Redacted", "Omitted", "Hidden", "Hmm"],
    ...["Dont want to", "Wont", "Its Kabir", "Myself Kabir", "Speaking", "Hanji", "Haanji", "Hold on", "In meeting"],
    ...[
      "Sorry",
      "Thanks",
      "Hindi",
      "हेलो",
      "नमस्ते",
      "बोलिए",
      "Good morning",
      "Boliye",
      "Tomorrow",
      "Doctor",
      "Madamji",
    ],
    ...["", "  ", "No", "नहीं", "nahi", "Not telling", "I would rather not say it", "98100 00062", "Kabir2"],
    ...["Asha Traders Pvt Ltd", "Sparrow Enterprises", "my name is Kabir", "Call me later please", "unknown", "N/A"],
    ...["{{1}}", "kabir@example.com", "Kabirкабир", "😀", "K".repeat(60)],
    ...["K", "k.", "क", "R. Pillai"],
  ])("%s", (said) => {
    expect(answered(said)).toBeNull();
  });

  it("nor is any everyday word, or any other on our lists, in small letters or with a capital", () => {
    const words = [...EVERYDAY, ...NOT_NAMES];
    expect(words.length).toBeGreaterThan(1400);
    const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
    expect(words.filter((word) => answered(word) ?? answered(capital(word), word))).toEqual([]);
  });

  it("nor is none at all", () => {
    expect(answered(null, "Kabir")).toBeNull();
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
    ["O'Neil", "O'Neil"],
    ["Jean-Luc", "Jean-Luc"],
    ["DeVraj", "DeVraj"],
    ["José", "José"],
  ])("%s is recorded as %s", (said, name) => {
    expect(answered(said)).toBe(name);
  });
});

describe("a name they are heard giving as their own", () => {
  it.each([
    ["My name is Kabir"],
    ["Yes, my name's Kabir."],
    ["I am Kabir"],
    ["I’m Kabir, tell me"],
    ["This is Kabir"],
    ["Haan, mera naam Kabir hai"],
    ["Main Kabir bol raha hoon"],
    ["मेरा नाम कबीर है"],
    ["मैं कबीर बोल रहा हूँ"],
  ])("is kept without our asking: %s", (said) => {
    expect(firstNameSaid("Kabir", [assistant("Hi, this is Asha."), person(said)])).toBe("Kabir");
  });

  it.each([
    ["What is your name?"],
    ["May I know your good name please?"],
    ["Aapka shubh naam?"],
    ["आपका नाम क्या है?"],
    ["What may I call you?"],
  ])("is kept as an answer to %s", (asks) => {
    expect(firstNameSaid("कबीर", [assistant(asks), person("Kabir")])).toBe("कबीर");
    expect(firstNameSaid("Kabir", [assistant(asks), person("Sorry?"), assistant("I said"), person("कबीर")])).toBe(
      "Kabir",
    );
  });
});

describe("a name that is not heard as theirs is not kept", () => {
  it.each([
    ["nobody said it", [assistant("May I know your name?"), person("I would rather not")]],
    ["only we said it", [assistant("Is your name Kabir?"), person("Yes")]],
    ["it is said, and nobody asked", [assistant("Hi, this is Asha."), person("Kabir")]],
    ["it came long after we asked", [assistant("What is your name?"), ...["Why", "Fine", "Kabir"].map(person)]],
    ["we said our own name and asked for none", [assistant("My name is Asha."), person("Kabir")]],
    ["it is another's", [assistant("What is your name?"), person("Kabir ki patni")]],
    ["it is whose they are", [assistant("What is your name?"), person("I am Kabir's brother")]],
    ["they send us on to somebody", [assistant("What is your name?"), person("Ask Kabir")]],
    ["they say it is not theirs", [assistant("What is your name?"), person("Not Kabir")]],
    ["they say whom they know", [assistant("What is your name?"), person("My friend Kabir")]],
    ["they begin a sentence in Hindi with it", [person("Main Kabir ko jaanta hoon")]],
    ["there is no talk", []],
  ] as const)("where %s", (_why, turns) => {
    expect(firstNameSaid("Kabir", turns)).toBeNull();
  });
});
