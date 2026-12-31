import { describe, expect, it } from "vitest";
import {
  addDays,
  dayMonth,
  rangeEnds,
  weekStart,
  fullDate,
  indiaClock,
  indiaDate,
  indiaInstant,
  listDate,
  listMonth,
  longDate,
  minutesBetween,
  hourInIndia,
  monthInIndia,
  shortDate,
  shortMonth,
  todayInIndia,
  weekdayDate,
  yearInIndia,
} from "../../../packages/web-kit/dates.ts";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fieldDigits, formatMobileField, mobileDigits, typedDigits } from "../../../packages/web-kit/mobile.ts";
import {
  amountOf,
  distance,
  fileSize,
  inSkus,
  pluralOf,
  quantity,
  sizedName,
  skuName,
  skusFor,
} from "../../../packages/web-kit/figures.ts";
import {
  amountsWhole,
  areaWhole,
  codeWhole,
  dotsKept,
  dotted,
  dottedWhole,
  formLine,
  joinedEnds,
  keptWhole,
  messageWhole,
  plainSpaces,
} from "../../../packages/web-kit/kept-whole.ts";
import { roundRupees, rupees } from "../../../packages/web-kit/money.ts";
import {
  CALL_DISPLAY,
  CALL_NUMBER,
  callLink,
  WHATSAPP_NUMBER,
  whatsappChat,
  whatsappShare,
} from "../../../packages/web-kit/whatsapp.ts";

describe("web-kit figures", () => {
  it("groups a quantity as India does, to one decimal at most", () => {
    expect(quantity(1234.56)).toBe("1,234.6");
    expect(quantity(100000)).toBe("1,00,000");
    expect(quantity(3)).toBe("3");
  });

  it("takes a plural only for a thing counted", () => {
    expect(["bottle", "box", "pouch", "ml", ""].map(pluralOf)).toEqual(["bottles", "boxes", "pouches", "ml", ""]);
    expect([amountOf(1, "box"), amountOf(0, "strip"), amountOf(5, "ml")]).toEqual(["1 box", "0 strips", "5 ml"]);
  });

  const BOTTLE = { unit: "ml", sku: "bottle", sku_size: 250 };
  const STRIP = { unit: "strip", sku: "strip", sku_size: 1 };

  it("says an amount in whole SKUs and what is over, and less than one in its unit", () => {
    expect([0, 60, 250, 810, 500].map((amount) => inSkus(amount, BOTTLE))).toEqual([
      "0 bottles",
      "60 ml",
      "1 bottle",
      "3 bottles + 60 ml",
      "2 bottles",
    ]);
    expect([-20, -250, -270].map((amount) => inSkus(amount, BOTTLE))).toEqual(["-20 ml", "-1 bottle", "-270 ml"]);
    expect([1, 12].map((amount) => inSkus(amount, STRIP))).toEqual(["1 strip", "12 strips"]);
  });

  it("keeps an amount in two units on one line, its plus with both, and no other plus", () => {
    expect(amountsWhole("3 bottles + 60 ml · Reorder at 5 bottles")).toBe(
      "3\u00a0bottles\u00a0+\u00a060\u00a0ml · Reorder at 5\u00a0bottles",
    );
    expect(amountsWhole("Loss + fit")).toBe("Loss + fit");
  });

  it("takes as many SKUs as cover an amount", () => {
    expect([0, 1, 250, 251].map((amount) => skusFor(amount, BOTTLE))).toEqual([0, 1, 1, 2]);
  });

  it("names a SKU by what it holds, unless it holds one", () => {
    expect([skuName(BOTTLE), skuName(STRIP)]).toEqual(["Bottle, 250 ml", "Strip"]);
    expect([sizedName("Solvent", BOTTLE), sizedName("Tape strips", STRIP)]).toEqual([
      "Solvent (250 ml)",
      "Tape strips",
    ]);
  });

  it("says a distance in metres under a kilometre, else in kilometres", () => {
    expect(distance(240.4)).toBe("240 m");
    expect(distance(1400)).toBe("1.4 km");
  });

  it("says a file's size in KB, then in MB, and never as nothing", () => {
    expect([1, 48_900, 1_048_000, 1_300_000, 10_485_760].map(fileSize)).toEqual([
      "1 KB",
      "48 KB",
      "1,023 KB",
      "1.2 MB",
      "10 MB",
    ]);
  });
});

describe("web-kit dates", () => {
  it.each([
    ["2026-09-24", "Thu 24 Sep"],
    ["2026-09-21", "Mon 21 Sep"],
    ["2027-01-02", "Sat 2 Jan"],
  ])("writes the calendar date %s as the design does: %s", (date, written) => {
    expect(shortDate(date)).toBe(written);
  });

  it.each([
    ["2026-11-14T08:00:00Z", "14 Nov 2026"],
    // Past 18:30 UTC it is already the next day in India.
    ["2026-11-13T18:45:00Z", "14 Nov 2026"],
    ["2026-12-31T19:00:00Z", "1 Jan 2027"],
  ])("writes the instant %s as India's date: %s", (instant, written) => {
    expect(longDate(instant)).toBe(written);
  });

  // A replacement is given as a month, never a day: the day is worked out again
  // on every sync and can move under whoever read it (ADR 0059).
  it("writes a month as the ops board heads one, and as the app speaks one", () => {
    expect(shortMonth("2028-03")).toBe("Mar 2028");
    expect(shortMonth("2027-11")).toBe("Nov 2027");
    expect(listMonth("2028-03", 2028)).toBe("March");
    expect(listMonth("2028-03", 2027)).toBe("March 2028");
  });

  it("writes a calendar date in full, and without this year's year in a list", () => {
    expect(fullDate("2027-08-22")).toBe("22 Aug 2027");
    expect(fullDate("2026-11-04")).toBe("4 Nov 2026");
    expect(listDate("2027-08-22", 2027)).toBe("22 Aug");
    expect(listDate("2026-11-14", 2027)).toBe("14 Nov 2026");
    expect(weekdayDate("2026-09-24")).toBe("Thursday 24 September");
  });

  it.each([
    ["2026-09-22T03:44:00Z", "2026-09-22", "9:14 am"],
    ["2026-09-22T04:30:00Z", "2026-09-22", "10 am"],
    ["2026-09-22T06:30:00Z", "2026-09-22", "12 pm"],
    ["2026-09-21T18:35:00Z", "2026-09-22", "12:05 am"],
  ])("reads the instant %s as India's date %s and clock %s", (instant, date, clock) => {
    expect(indiaDate(instant)).toBe(date);
    expect(indiaClock(instant)).toBe(clock);
  });

  it("moves a calendar date by whole days, across a month's end and a year's", () => {
    expect(addDays("2025-09-29", 7)).toBe("2025-10-06");
    expect(addDays("2025-12-29", 7)).toBe("2026-01-05");
    expect(addDays("2025-10-06", -7)).toBe("2025-09-29");
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
  });

  // Half past midnight on New Year's Day in India is still the old year on a phone set to London.
  it("reads today, this month, this year and the hour in India, whatever zone the phone is set to", () => {
    const newYear = Date.parse("2026-12-31T19:00:00Z");
    expect(todayInIndia(newYear)).toBe("2027-01-01");
    expect(monthInIndia(newYear)).toBe("2027-01");
    expect(yearInIndia(newYear)).toBe(2027);
    expect(hourInIndia(newYear)).toBe(0);
    expect(hourInIndia(Date.parse("2026-12-31T06:29:00Z"))).toBe(11);
  });

  it("counts whole minutes from one instant to another", () => {
    expect(minutesBetween("2026-09-22T03:30:00Z", "2026-09-22T05:38:00Z")).toBe(128);
    expect(minutesBetween("2026-09-22T05:38:00Z", "2026-09-22T03:30:00Z")).toBe(-128);
  });

  it("writes a day and its month, as the boards date a visit in a list", () => {
    expect(dayMonth("2026-08-22")).toBe("22 Aug");
    expect(dayMonth("2026-11-04")).toBe("4 Nov");
  });

  it("turns India's date and clock into the instant they are, as a calendar file needs", () => {
    expect(indiaInstant("2026-09-24", "09:00").toISOString()).toBe("2026-09-24T03:30:00.000Z");
    expect(indiaInstant("2026-09-24", "03:00").toISOString()).toBe("2026-09-23T21:30:00.000Z");
  });

  // India's offset was written out seven times across the front ends.
  // A service worker is built on its own and imports nothing, so the technician app's keeps its own copy.
  it("is the one place the front ends add India's offset", () => {
    const offsets = ["apps", "site/src", "packages"]
      .flatMap((root) => sourcesUnder(root))
      .filter((path) => path !== "packages/web-kit/dates.ts" && !/^apps\/\w+\/sw\//.test(path))
      .filter((path) => /\b330\b/.test(readFileSync(path, "utf8")));
    expect(offsets).toEqual([]);
  });
});

describe("web-kit money", () => {
  it.each([
    [200000, "Rs. 2,000"],
    [3540000, "Rs. 35,400"],
    [10000000, "Rs. 1,00,000"],
    [235932, "Rs. 2,359.32"],
    [0, "Rs. 0"],
  ])("writes %i paise as the design does: %s", (paise, written) => {
    expect(rupees(paise)).toBe(written);
  });

  it("writes a value worked out to the nearest rupee, with no paise it cannot claim", () => {
    expect(roundRupees(4296888)).toBe("Rs. 42,969");
    expect(roundRupees(1100000)).toBe("Rs. 11,000");
  });

  it("is the one way any front end writes rupees", () => {
    const formatting = ["apps", "site/src", "packages/ui"]
      .flatMap(sourcesUnder)
      .filter((path) => readFileSync(path, "utf8").includes("new Intl.NumberFormat("));
    expect(formatting).toEqual([]);
  });

  // The site and the landing write "Rs." as the apps do.
  it("leaves no front end, and no message, writing the rupee sign", () => {
    const TYPED_PRICE_CHECK = "site/src/lib/publish-gate.ts";
    const writingTheSign = ["apps", "site/src", "packages/ui", "src"]
      .flatMap(sourcesUnder)
      .filter((path) => path !== TYPED_PRICE_CHECK && readFileSync(path, "utf8").includes("₹"));
    expect(writingTheSign).toEqual([]);
  });
});

describe("web-kit mobile numbers", () => {
  // The technician app kept the first ten digits typed, so "+91 98110 00000" pasted into it became 91981 10000,
  // a number nobody holds; a pasted +91 is to be read (docs/archive/owner-answers-2026-09-27.md). Both apps read it so.
  it.each([
    "+91 98110 00000",
    "+91-98110-00000",
    "919811000000",
    "9198110 00000",
    "098110 00000",
    "091 98110 00000",
    "0091 98110 00000",
    "98110 00000",
  ])("reads %s as its ten digits, whatever country code or trunk prefix is in front", (typed) => {
    expect(typedDigits(typed)).toBe("9811000000");
    expect(mobileDigits(typed)).toBe("9811000000");
  });

  it("keeps a number that itself begins 91 or 0 whole, and one still being typed as it is", () => {
    expect(mobileDigits("91981 10000")).toBe("9198110000");
    expect(mobileDigits("0 91981 10000")).toBe("9198110000");
    expect(typedDigits("+91 9811")).toBe("919811");
    expect(typedDigits("98110")).toBe("98110");
  });

  it("takes nothing that is not an Indian mobile number", () => {
    expect(mobileDigits("58110 00000")).toBeNull();
    expect(mobileDigits("98110 0000")).toBeNull();
    expect(mobileDigits("+44 7911 123456")).toBeNull();
    expect(mobileDigits("")).toBeNull();
  });
});

// The site's field kept the first ten digits, so "+91 98765 43210" showed as 91987 65432, passed as complete, and
// the booking, its codes and a try-on's look went to whoever holds that number.
describe("a mobile field on the site and in the technician app", () => {
  /** What a controlled field holds after each key, as Preact and React redraw it. */
  function typedKeyByKey(typed: string, field: (value: string) => string): string {
    let value = "";
    for (const key of typed) value = field(value + key);
    return value;
  }

  it.each(["+91 98765 43210", "+919876543210", "919876543210", "09876543210", "0091 98765 43210", "9876543210"])(
    "ends %s as 98765 43210, pasted, filled in by the phone or typed key by key",
    (typed) => {
      expect(formatMobileField(typed)).toBe("98765 43210");
      expect(typedKeyByKey(typed, formatMobileField)).toBe("98765 43210");
      expect(typedKeyByKey(typed, fieldDigits)).toBe("9876543210");
      expect(mobileDigits(typedKeyByKey(typed, formatMobileField))).toBe("9876543210");
    },
  );

  it("groups the digits five and five as they are typed", () => {
    expect(formatMobileField("98100")).toBe("98100");
    expect(formatMobileField("981000")).toBe("98100 0");
  });

  it("shows a digit too many, so the number reads as incomplete rather than as someone else's", () => {
    expect(formatMobileField("98765 432101")).toBe("98765 432101");
    expect(mobileDigits(formatMobileField("98765 432101"))).toBeNull();
    expect(fieldDigits("1".repeat(20))).toHaveLength(15);
  });

  it("never cuts a number with a digit too many back to a valid one, even behind 0091", () => {
    const tooMany = "0091 98765 432105";
    expect(mobileDigits(formatMobileField(tooMany))).toBeNull();
    expect(mobileDigits(typedKeyByKey(tooMany, formatMobileField))).toBeNull();
  });

  it.each([
    ["a landline", "0124 4000000"],
    ["nine digits", "98765 4321"],
    ["a number starting with 5", "58765 43210"],
  ])("refuses %s", (_label, typed) => {
    expect(mobileDigits(formatMobileField(typed))).toBeNull();
  });
});

describe("web-kit WhatsApp links", () => {
  it("opens a chat with a number, however it is written, with words ready to send if there are any", () => {
    expect(whatsappChat("+91 98100 04417")).toBe("https://wa.me/919810004417");
    expect(whatsappChat(WHATSAPP_NUMBER, "Hello & bye")).toBe("https://wa.me/919034572990?text=Hello%20%26%20bye");
  });

  it("calls a number, however it is written, and the site's line", () => {
    expect(callLink("+91 98100 04417")).toBe("tel:+919810004417");
    expect(callLink(CALL_NUMBER)).toBe("tel:+919034572990");
    expect(CALL_DISPLAY).toBe("+91 90345 72990");
  });

  it("shares words with whoever the sender picks", () => {
    expect(whatsappShare("Look: https://maneman.in")).toBe("https://wa.me/?text=Look%3A%20https%3A%2F%2Fmaneman.in");
  });

  // The number was written three times and a link built seven ways.
  it("is the one place the front ends write the number or build a link", () => {
    const own = ["apps", "site/src", "packages/ui"]
      .flatMap((root) => sourcesUnder(root))
      .filter((path) => /https:\/\/wa\.me|9034572990/.test(readFileSync(path, "utf8")));
    expect(own).toEqual([]);
  });
});

/** The front ends' source files under a directory, with forward slashes, leaving out builds and generated schemas. */
function sourcesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, "/");
    if (name === "node_modules" || name === "dist" || name.endsWith("api-schema.ts")) return [];
    if (statSync(path).isDirectory()) return sourcesUnder(path);
    return /\.(ts|tsx|astro)$/.test(name) ? [path] : [];
  });
}

describe("a range of days", () => {
  it("writes its ends one way: the month once within a month, each month across two, one day once", () => {
    expect(rangeEnds("2026-11-15", "2026-11-22", 2026)).toEqual(["15", "22 Nov"]);
    expect(rangeEnds("2026-10-24", "2026-11-22", 2026)).toEqual(["24 Oct", "22 Nov"]);
    expect(rangeEnds("2026-11-22", "2026-11-22", 2026)).toEqual(["22 Nov", "22 Nov"]);
  });

  it("writes the year where the period is not this year's, and each year where it runs into the next", () => {
    expect(rangeEnds("2027-10-12", "2027-10-14", 2026)).toEqual(["12", "14 Oct 2027"]);
    expect(rangeEnds("2025-11-30", "2026-11-29", 2026)).toEqual(["30 Nov 2025", "29 Nov 2026"]);
    expect(rangeEnds("2026-12-24", "2027-01-02", 2026)).toEqual(["24 Dec 2026", "2 Jan 2027"]);
  });

  it("counts a week from its Monday", () => {
    expect(weekStart("2026-11-29")).toBe("2026-11-23");
    expect(weekStart("2026-11-23")).toBe("2026-11-23");
    expect(weekStart("2026-11-25")).toBe("2026-11-23");
  });
});

// A line as a screen draws it breaks between words, never inside a value (packages/web-kit/kept-whole.ts).
describe("a line's values kept whole", () => {
  const NB = " ";

  it("keeps each figure on one line with the word after it, in English and in Hindi", () => {
    expect(keptWhole("25 min drive · leave 11:05 am")).toBe(`25${NB}min drive · leave 11:05${NB}am`);
    expect(keptWhole("1 h 30 min")).toBe(`1${NB}h 30${NB}min`);
    expect(keptWhole("2 घंटे 15 मिनट")).toBe(`2${NB}घंटे 15${NB}मिनट`);
    expect(keptWhole("Up to 100 %")).toBe(`Up to 100${NB}%`);
    expect(keptWhole("8 × 10 in, 20% grey")).toBe(`8${NB}×${NB}10${NB}in, 20%${NB}grey`);
    expect(keptWhole("20%, then 8 × each")).toBe("20%, then 8 × each");
  });

  it("keeps a date's parts, Rs. and a phone number's groups together", () => {
    expect(keptWhole("Sun 19 Sep 2027")).toBe(`Sun${NB}19${NB}Sep${NB}2027`);
    // A weekday written whole may stand above its date, as a heading at 130% text needs.
    expect(keptWhole("Wednesday 23 September, 9 am")).toBe(`Wednesday 23${NB}September, 9${NB}am`);
    expect(keptWhole("costs Rs. 4,720")).toBe(`costs Rs.${NB}4,720`);
    expect(keptWhole("at +91 98100 04417.")).toBe(`at +91${NB}98100${NB}04417.`);
    expect(keptWhole("at +91 98xxx x4417.")).toBe(`at +91${NB}98xxx${NB}x4417.`);
  });

  it("leaves a break where no value is parted: after a comma, before a figure, or a name that begins like a month", () => {
    expect(keptWhole("Replacement · Sector 56 · prepaid")).toBe("Replacement · Sector 56 · prepaid");
    expect(keptWhole("takes 60")).toBe("takes 60");
    expect(keptWhole("Mayank 12")).toBe("Mayank 12");
  });

  it("keeps an area's word with its figure, and leaves its other words to break", () => {
    expect(areaWhole("Sec 12")).toBe(`Sec${NB}12`);
    expect(areaWhole("DLF Phase 3")).toBe(`DLF Phase${NB}3`);
    expect(areaWhole("Sec 40–65")).toBe(`Sec${NB}40–65`);
    expect(areaWhole("Sohna Rd")).toBe("Sohna Rd");
  });

  it("keeps each dot with the part before it, and leaves out a part not given", () => {
    expect(dotsKept("Essential · 8 × 10 in · Black")).toBe(`Essential${NB}· 8 × 10 in${NB}· Black`);
    expect(dotted("Lead", null, "Gurgaon", undefined, "")).toBe(`Lead${NB}· Gurgaon`);
    expect(dotted("Lead")).toBe("Lead");
    expect(dotted(null)).toBe("");
  });

  it("keeps a time and what became of its message on one line", () => {
    expect(dottedWhole("6:02 pm", null, "delivered", "read")).toBe(`6:02 pm${NB}·${NB}delivered${NB}·${NB}read`);
    expect(dottedWhole("6:02 pm", null)).toBe("6:02 pm");
  });

  it("keeps a message's dates and its ranges of times whole", () => {
    expect(messageWhole("Your fit is Wed 16 Dec, 4–4:30 pm, with Imran.")).toBe(
      `Your fit is Wed${NB}16${NB}Dec, 4–\u20604:30${NB}pm, with Imran.`,
    );
    expect(messageWhole("11:30 am–12 noon")).toBe(`11:30${NB}am–\u206012${NB}noon`);
    expect(messageWhole("No figure after it – as here")).toBe("No figure after it – as here");
  });

  it("keeps a code whole at its hyphens", () => {
    expect(codeWhole("MM-ESS-0000001-B")).toBe("MM-\u2060ESS-\u20600000001-\u2060B");
    expect(codeWhole("SOON")).toBe("SOON");
  });

  it("keeps a form's line whole in WhatsApp, its last word never alone, in English and in Hindi", () => {
    expect(formLine("That time isn’t available. Pick another.")).toBe(`That time isn’t available. Pick${NB}another.`);
    expect(formLine("Booked: Thu 10 Dec, 11:30 am–12 noon.")).toBe(
      `Booked: Thu${NB}10${NB}Dec, 11:30${NB}am–12${NB}noon.`,
    );
    expect(formLine("बुकिंग है: सुबह 11:30 से दोपहर 12। नहीं की।")).toBe(
      `बुकिंग है: सुबह${NB}11:30${NB}से दोपहर${NB}12। नहीं${NB}की।`,
    );
    expect(formLine("${data.heading}")).toBe("${data.heading}");
  });

  it("keeps a link's first two words together and its last two, and lets a long name break between", () => {
    expect(joinedEnds("Open Devansh Kohli")).toBe(`Open${NB}Devansh${NB}Kohli`);
    expect(joinedEnds("Open Venkata Subramanian Iyer")).toBe(`Open${NB}Venkata Subramanian${NB}Iyer`);
    expect(joinedEnds("Open Devansh")).toBe(`Open${NB}Devansh`);
    expect(joinedEnds("Open")).toBe("Open");
  });

  it("gives a drawn line back its plain spaces as it leaves the page", () => {
    expect(plainSpaces(keptWhole("In just 60 minutes, at +91 98100 04417"))).toBe(
      "In just 60 minutes, at +91 98100 04417",
    );
  });
});
