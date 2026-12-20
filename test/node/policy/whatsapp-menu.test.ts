// The WhatsApp menu's words and answers (src/config/whatsapp-menu.ts, src/policy/whatsapp-menu.ts).

import { describe, expect, it } from "vitest";
import { LANGUAGE_BUTTONS, MENU_PRESSES, MENU_WORDS, buttonId } from "../../../src/config/whatsapp-menu.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import { cameFor, careHoursWords, hindiAfterHours, menuAnswer, pressOf } from "../../../src/policy/whatsapp-menu.ts";

describe("the WhatsApp menu's buttons", () => {
  const titles = [
    ...Object.values(LANGUAGE_BUTTONS),
    ...Object.values(MENU_WORDS).flatMap(({ buttons }) => Object.values(buttons)),
  ];

  it.each(titles)("fits WhatsApp's 20 characters: %s", (title) => {
    expect(title.length).toBeLessThanOrEqual(20);
  });

  const ours = { withCare: false, menuSent: true };
  const cares = { withCare: true, menuSent: true };

  it("are read by their ID, or by their words in either language", () => {
    for (const press of MENU_PRESSES) expect(pressOf({ text: "anything", button: buttonId(press) }, ours)).toBe(press);
    for (const text of ["Book a visit", "Book consultation"]) expect(pressOf({ text }, ours)).toBe("book");
    expect(pressOf({ text: "हमसे बात करें " }, ours)).toBe("talk");
    expect(pressOf({ text: "LANGUAGE" }, ours)).toBe("language");
    expect(pressOf({ text: "I want to book a demo", button: null }, ours)).toBeNull();
    expect(pressOf({ text: "Confirm", button: "someone-elses" }, ours)).toBeNull();
  });

  it("are only words before the menu has sent one, unless their ID says otherwise", () => {
    const before = { withCare: false, menuSent: false };
    for (const text of [...titles, "Language"]) expect(pressOf({ text }, before)).toBeNull();
    expect(pressOf({ text: "Book consultation", button: buttonId("book") }, before)).toBe("book");
  });

  it("are read by their ID alone in a chat Care have, where their words may answer Care", () => {
    expect(pressOf({ text: "English", button: buttonId("english") }, cares)).toBe("english");
    for (const title of titles) expect(pressOf({ text: title }, cares)).toBeNull();
    expect(pressOf({ text: "भाषा" }, cares)).toBe("language");
  });
});

describe("what the WhatsApp menu answers", () => {
  it.each([
    ["words, with no language chosen", { press: null, language: null, withCare: false }, "language"],
    ["words, with one chosen", { press: null, language: "hi", withCare: false }, "menu"],
    ["words, once Care have the chat", { press: null, language: "hi", withCare: true }, null],
    ["a language", { press: "hindi", language: null, withCare: true }, "menu"],
    ["Book", { press: "book", language: "en", withCare: true }, "book"],
    ["Language, typed", { press: "language", language: "en", withCare: false }, "language"],
  ] as const)("answers %s", (_what, written, answer) => {
    expect(menuAnswer({ ...written, cameFor: null })).toBe(answer);
  });

  it.each([
    ["words, with no language chosen", { press: null, language: null, withCare: false }, "language"],
    ["the language pressed next", { press: "english", language: null, withCare: false }, "book"],
    ["words, with one chosen", { press: null, language: "hi", withCare: false }, "book"],
    ["words, once Care have the chat", { press: null, language: "hi", withCare: true }, null],
    ["another button", { press: "talk", language: "en", withCare: false }, "talk"],
  ] as const)("answers %s, from someone who wrote that they came to book", (_what, written, answer) => {
    expect(menuAnswer({ ...written, cameFor: "book" })).toBe(answer);
  });

  it.each([
    ["Hi, I’d like to book a demo.", "book"],
    ["hi, i'd like to book a demo.", "book"],
    ["Hi, I’d like to book a consultation.", "book"],
    ["Hi, I’d like to book a demo. (code M7K2Q9XP)", "book"],
    ["Hi, I’d like to see my new look.", "look"],
    ["विज़िट बुक करें", "book"],
    ["कंसल्टेशन बुक करें", "book"],
    ["Book consultation (code M7K2Q9XP)", "book"],
    ["Talk to us", null],
    ["English", null],
    ["Hi, I’d like to know more.", null],
    ["Can I book a demo in Delhi?", null],
    ["", null],
    [null, null],
  ])("reads what someone came for from %j: %j", (text, reason) => {
    expect(cameFor(text)).toBe(reason);
  });

  it("says Care's hours as each language does", () => {
    expect(careHoursWords(CARE_HOURS, "en")).toBe("9:30 am to 7 pm");
    expect(careHoursWords(CARE_HOURS, "hi")).toBe("सुबह 9:30 से शाम 7 बजे तक");
    expect(careHoursWords({ ...CARE_HOURS, opens: 720, closes: 1260 }, "hi")).toBe("दोपहर 12 से रात 9 बजे तक");
    expect(careHoursWords({ ...CARE_HOURS, opens: 30, closes: 780 }, "hi")).toBe("रात 12:30 से दोपहर 1 बजे तक");
  });

  it("says when Care are back in Hindi, the part of the day again only where it changes", () => {
    expect(hindiAfterHours(CARE_HOURS, false)).toEqual({ back: "कल सुबह 9:30 बजे", answered: "10 बजे" });
    expect(hindiAfterHours({ ...CARE_HOURS, answered_by: 750 }, true)).toEqual({
      back: "सुबह 9:30 बजे",
      answered: "दोपहर 12:30 बजे",
    });
  });
});
