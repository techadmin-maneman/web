// The first name somebody gave on a call (src/policy/said-names.ts): what was read of it, held to what they are heard to say.
// Every one is made up.

import { describe, expect, it } from "vitest";
import { NAME_QUESTIONS, withTheirName } from "../../../src/policy/call-told.ts";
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

const ASKED = "May I know your name?";

describe("a turn that is the answer to our asking for their name", () => {
  it.each([
    ...["Kabir", "Kabir.", "Kabir, Kabir.", "Kabir here", "Kabir speaking", "Kabir ji", "Kabir bhai", "Haan ji, Kabir"],
    ...["My name is Kabir", "Yes, my name's Kabir.", "I am Kabir", "I’m Kabir", "This is Kabir", "Myself Kabir"],
    ...["It's Kabir here", "Haan, mera naam Kabir hai", "Mera naam hai Kabir", "Kabir hai mera naam", "Naam Kabir"],
    ...[
      "Main Kabir bol raha hoon",
      "Main Kabir bol rahi hoon",
      "Kabir bol raha hoon",
      "Ji main Kabir",
      "कबीर",
      "कबीर जी",
    ],
    ...["मेरा नाम कबीर है", "मैं कबीर बोल रहा हूँ", "मैं कबीर बोल रही हूं", "जी, कबीर बोल रहा हूँ", "माय नेम इज़ कबीर"],
  ])("gives it: %s", (said) => {
    expect(answered("Kabir", said)).toBe("Kabir");
  });

  it.each(["Kabir Jain", "Kabir Contractor", "Kabir Save", "Kabir Date"])(
    "gives the first of %s, a surname that is a word too",
    (said) => {
      expect(answered(said)).toBe("Kabir");
      expect(answered(said, `My name is ${said}`)).toBe("Kabir");
      expect(answered(said.slice(6))).toBeNull();
    },
  );
  it.each(["Kabir Sen", "My name is Kabir Sen", "Main Kabir Sen bol raha hoon", "Kabir. Kabir Sen."])(
    "gives the first of a whole name: %s",
    (said) => {
      expect(answered("Kabir Sen", said)).toBe("Kabir");
    },
  );

  it.each([
    ["What is your name?"],
    ["May I know your good name please?"],
    ["Whom am I speaking to? Who am I speaking with?"],
    ["It helps us greet you. May I know your name?"],
    ["Your name please."],
    ["Your name, please"],
    ["Your name, please?"],
    ["May I know your name? Thank you."],
    ["आपका नाम, प्लीज़? धन्यवाद।"],
    ["Thank you. Your good name please."],
    ["Aapka naam please."],
    ["Aapka shubh naam?"],
    ["Aap kaun bol rahe hain?"],
    ["Aapka naam bata dijiye"],
    ["Could you tell me your name please"],
    ["And your name?"],
    ["Thank you. What's your name?"],
    ["क्या मैं आपका नाम जान सकती हूँ?"],
    ["आपका नाम क्या है?"],
    ["आप कौन बोल रहे हैं?"],
  ])("is kept as an answer to %s", (asks) => {
    expect(firstNameSaid("कबीर", [assistant(asks), person("Kabir")])).toBe("कबीर");
    const later = [assistant(asks), person("Sorry?"), assistant(asks), person("कबीर")];
    expect(firstNameSaid("Kabir", later)).toBe("Kabir");
  });
});

it("a word of thanks of ours after the question leaves it asked", () => {
  const turns = [assistant("May I know your name?"), assistant("Thank you."), person("Kabir")];
  expect(firstNameSaid("Kabir", turns)).toBe("Kabir");
});

it.each(NAME_QUESTIONS)("the agent is told to ask in words that are known for asking: %s", (asks) => {
  expect(withTheirName("", { isHeld: false, isGiven: false })).toContain(asks);
  expect(firstNameSaid("Kabir", [assistant(asks), person("Kabir")])).toBe("Kabir");
});

describe("a turn with anything else in it gives no name", () => {
  it.each([
    ...[
      "Mr Kabir",
      "Dr. Kabir",
      "Kabir ka bhai",
      "Kabir ki patni",
      "Kabir's brother",
      "I am Kabir's brother",
      "My friend Kabir",
    ],
    ...[
      "Ask Kabir",
      "Not Kabir",
      "No, Kabir",
      "Kabir is not home",
      "Kabir is my son",
      "Kabir's phone",
      "Kabir ghar pe nahi hai",
    ],
    ...[
      "Kabir hai",
      "This is Kabir's office",
      "I am from Kabir",
      "I am in Kabir",
      "I am at Kabir Nagar",
      "Kabir Nagar",
      "Near Kabir",
    ],
    ...[
      "Main Kabir ko jaanta hoon",
      "Main Kabir ke ghar se bol raha hoon",
      "Main Kabir se bol raha hoon",
      "Call Kabir later",
    ],
    ...[
      "I am Kabir and I am driving",
      "Speak to Kabir",
      "Why do you want Kabir",
      "Kabir or Neha",
      "Kabir told me to say no",
    ],
    ...["कबीर की पत्नी", "मैं कबीर का भाई", "कबीर घर पर नहीं है", "मैं कबीर को जानता हूँ", "Kabir Sen"],
  ])("%s", (said) => {
    expect(answered("Kabir", said)).toBeNull();
  });
});

describe("a reply that is no name is none, though it was read as one", () => {
  it.each([
    ...[
      "Pardon",
      "Patch",
      ["Bol", "na"].join(""),
      "Kyu",
      "Matlab",
      "Repeat",
      "Listen",
      "Suno",
      "Ruko",
      "Stop",
      "Fraud",
      "Kahan",
      "Han",
      "Sahi",
      "Later",
      ...["Arre", "Yaar", "Achha", "Bilkul", "Kaam hai", "Bimar", "Courier", "Delhi", "Gurgaon"],
      ...["अरे", "यार", "काम", "बिज़ी", "दिल्ली"],
    ],
    ...["मतलब", "सुनो", "दोबारा"],
  ])("%s", (said) => {
    expect(answered(said)).toBeNull();
  });
  it.each([
    ["Unwell", "I am unwell"],
    ["Bahar", "Main bahar hoon"],
    ["Punjabi", "I am Punjabi"],
    ["Plumber", "Main plumber hoon"],
    ["Asleep", "I'm asleep"],
    ["बाहर", "मैं बाहर हूँ"],
  ])("%s, of %s", (given, said) => {
    expect(answered(given, said)).toBeNull();
  });
});

describe("a name nobody asked for is not kept", () => {
  it.each([
    ["we asked for none", [assistant("Hi, this is Asha."), person("I am Kabir")]],
    ["we asked for none, and they say it whole", [assistant("Hi, this is Asha."), person("My name is Kabir")]],
    ["we asked for none, and it is all they say", [assistant("Hi, this is Asha."), person("Kabir")]],
    ["we asked when to call", [assistant("When may we call you?"), person("Kabir")]],
    ["we asked for another's", [assistant("What is your brother's name?"), person("Kabir")]],
    ["we asked something else at once", [assistant("I have your name. Who will be home?"), person("Kabir")]],
    [
      "we asked something else since",
      [assistant(ASKED), person("Why?"), assistant("Never mind. Who will be home?"), person("Kabir")],
    ],
    [
      "we asked for something else after it",
      [assistant("What is your name? Tell me who came last time."), person("Kabir")],
    ],
    ["we asked for something else with it", [assistant("What is your name, and who came last time?"), person("Kabir")]],
    ["we went on in the same line", [assistant("May I know your name? It helps us greet you."), person("Kabir")]],
    ["we have it and a number", [assistant("I have your number and your name."), person("Kabir")]],
    ["we have it already", [assistant("I have your name already."), person("Kabir")]],
    ["we have it already, in Hindi", [assistant("Aapka naam mere paas hai."), person("Kabir")]],
    ["we thanked them for it", [assistant("Thank you for your name."), person("Kabir")]],
    [
      "we went on to say something",
      [assistant(ASKED), person("Why?"), assistant("We greet you by it."), person("Kabir")],
    ],
    ["it came long after we asked", [assistant(ASKED), ...["Why", "Fine", "Kabir"].map(person)]],
    ["only we said it", [assistant("Is your name Kabir?"), person("Yes")]],
    ["we said our own name", [assistant("My name is Asha."), person("Kabir")]],
    ["nobody said it", [assistant(ASKED), person("I would rather not")]],
    ["there is no talk", []],
  ] as const)("where %s", (_why, turns) => {
    expect(firstNameSaid("Kabir", turns)).toBeNull();
  });
});
