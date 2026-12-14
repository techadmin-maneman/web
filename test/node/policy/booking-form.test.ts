// What the booking form inside WhatsApp says of a visit (src/policy/booking-form.ts, src/policy/hindi-dates.ts).

import { describe, expect, it } from "vitest";
import {
  notBookedWords,
  notThereWords,
  PINCODE,
  placeWords,
  planChoices,
  planWords,
  timeChoices,
  whenWords,
  whereWords,
} from "../../../src/policy/booking-form.ts";
import { hindiDate, hindiTime, hindiTimeRange } from "../../../src/policy/hindi-dates.ts";

describe("a day and a time in Hindi", () => {
  it.each([
    [0, "रात 12"],
    [3 * 60 + 59, "रात 3:59"],
    [4 * 60, "सुबह 4"],
    [9 * 60 + 5, "सुबह 9:05"],
    [12 * 60, "दोपहर 12"],
    [12 * 60 + 30, "दोपहर 12:30"],
    [16 * 60, "शाम 4"],
    [20 * 60, "रात 8"],
  ])("says the minute %i as %s", (minute, words) => {
    expect(hindiTime(minute)).toBe(words);
  });

  it("says a time's part of the day once, where the two share it", () => {
    expect(hindiTimeRange(10 * 60, 10 * 60 + 30)).toBe("सुबह 10 से 10:30");
    expect(hindiTimeRange(11 * 60 + 30, 12 * 60)).toBe("सुबह 11:30 से दोपहर 12");
  });

  it("says a date by its weekday, day and month", () => {
    expect(hindiDate("2026-12-10")).toBe("गुरु 10 दिसंबर");
    expect(hindiDate("2027-01-03")).toBe("रवि 3 जनवरी");
  });
});

describe("what the form says of a visit", () => {
  const NB = " ";

  it("says when the technician comes", () => {
    const visit = { date: "2026-12-10", time: "11:30" };
    expect(whenWords(visit, 30, "en")).toBe("Thu 10 Dec, 11:30 am–12 noon");
    expect(whenWords(visit, 30, "hi")).toBe("गुरु 10 दिसंबर, सुबह 11:30 से दोपहर 12");
  });

  it("says where, our cities in Hindi and everything typed as it was", () => {
    const address = {
      flat: "B-1204",
      building: "Palm Grove Heights",
      locality: "Sector 52",
      city: "Gurgaon",
      pincode: "122018",
    };
    expect(whereWords(address, "en")).toBe("B-1204, Palm Grove Heights, Sector 52, Gurgaon 122018");
    expect(whereWords(address, "hi")).toBe("B-1204, Palm Grove Heights, Sector 52, गुड़गांव 122018");
  });

  it("names a place we do not come to, where it has a name", () => {
    expect(notThereWords("Faridabad", "en")).toBe(`We’re not in Faridabad${NB}yet`);
    expect(notThereWords("Faridabad", "hi")).toBe(`हम अभी फ़रीदाबाद में नहीं${NB}हैं`);
    expect(notThereWords(null, "en")).toBe(`We’re not there${NB}yet`);
    expect(placeWords("Jaipur", "hi")).toBe("Jaipur");
  });

  it("lists what may be booked, and what each is called at the end", () => {
    const prices = { paysInApp: true, ownPatch: 120_000 };
    expect(planChoices(["consultation"], "en", prices)).toEqual([
      { id: "consultation", title: "Consultation · 60 minutes" },
    ]);
    expect(planChoices(["one_visit"], "en", prices)).toMatchObject([
      { description: `Pay in the app before your fit. Decide against it and pay${NB}nothing.` },
    ]);
    expect(planChoices(["own_patch"], "en", prices)).toEqual([
      {
        id: "own_patch",
        title: "Service my own patch",
        description: `60${NB}minutes at home. Rs.${NB}1,200, paid online when you${NB}book.`,
      },
    ]);
    expect(planWords("one_visit", "hi")).toEqual({ visit: "कंसल्टेशन और फ़िट", book: "कंसल्टेशन और फ़िट बुक करें" });
    expect(planWords("own_patch", "en")).toEqual({
      visit: "Service, your own patch · 60 minutes",
      book: "Book and pay",
    });
  });

  it("says why a number we know books nothing", () => {
    const visit = { date: "2026-12-10", startsAt: new Date("2026-12-10T06:00:00.000Z") };
    expect(notBookedWords("consultation_exists", visit, 30, "en")).toBe(
      "You’re already booked: Thu 10 Dec, 11:30 am–12 noon.",
    );
    // A booking from before bookings kept their start.
    expect(notBookedWords("consultation_exists", { ...visit, startsAt: null }, 30, "hi")).toBe(
      "आपकी बुकिंग पहले से है: गुरु 10 दिसंबर।",
    );
    expect(notBookedWords("book_in_app", null, 30, "hi")).toBe(
      "इस नंबर पर Mane Man अकाउंट है, इसलिए इसकी विज़िट ऐप से बुक होती है।",
    );
  });

  it("lists a day's times, that it is full, or that a day comes first", () => {
    expect(timeChoices(["09:00", "16:30"], "en")).toEqual([
      { id: "09:00", title: "9 am" },
      { id: "16:30", title: "4:30 pm" },
    ]);
    expect(timeChoices(["09:00", "16:30"], "hi").map(({ title }) => title)).toEqual(["सुबह 9", "शाम 4:30"]);
    expect(timeChoices([], "hi")).toEqual([{ id: "none", title: "पूरा बुक है", enabled: false }]);
    expect(timeChoices(null, "en")).toEqual([{ id: "none", title: "Pick a date", enabled: false }]);
  });

  it.each([
    ["122018", true],
    ["012018", false],
    ["922018", false],
    ["12201", false],
    ["1220188", false],
  ])("reads %s as a pincode: %j", (typed, is) => {
    expect(PINCODE.test(typed)).toBe(is);
  });
});
