// The WhatsApp menu's words and answers (src/config/whatsapp-menu.ts, src/policy/whatsapp-menu.ts).

import { describe, expect, it } from "vitest";
import { LANGUAGE_BUTTONS, MENU_PRESSES, MENU_WORDS, buttonId } from "../../../src/config/whatsapp-menu.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import { careHoursWords, hindiAfterHours, menuAnswer, pressOf } from "../../../src/policy/whatsapp-menu.ts";

describe("the WhatsApp menu's buttons", () => {
  const titles = [
    ...Object.values(LANGUAGE_BUTTONS),
    ...Object.values(MENU_WORDS).flatMap(({ buttons }) => Object.values(buttons)),
  ];

  it.each(titles)("fits WhatsApp's 20 characters: %s", (title) => {
    expect(title.length).toBeLessThanOrEqual(20);
  });

  it("are read by their ID, or by their words in either language", () => {
    for (const press of MENU_PRESSES) expect(pressOf({ text: "anything", button: buttonId(press) })).toBe(press);
    expect(pressOf({ text: "Book consultation" })).toBe("book");
    expect(pressOf({ text: "हमसे बात करें " })).toBe("talk");
    expect(pressOf({ text: "LANGUAGE" })).toBe("language");
    expect(pressOf({ text: "I want to book a consultation", button: null })).toBeNull();
    expect(pressOf({ text: "Confirm", button: "someone-elses" })).toBeNull();
  });

  it("are read by their ID alone in a chat Care have, where their words may answer Care", () => {
    expect(pressOf({ text: "English", button: buttonId("english") }, true)).toBe("english");
    for (const title of titles) expect(pressOf({ text: title }, true)).toBeNull();
    expect(pressOf({ text: "भाषा" }, true)).toBe("language");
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
    expect(menuAnswer(written)).toBe(answer);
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
