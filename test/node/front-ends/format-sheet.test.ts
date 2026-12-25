// How each surface writes an amount, a day, a time, a length, a count, a share, a distance and a number: one test for
// each kind, with the forms each app shows, then random ones held against a second way of working out the same.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as app from "../../../apps/app/src/lib/written.ts";
import { phoneWords } from "../../../apps/ops/src/lib/phone.ts";
import * as ops from "../../../apps/ops/src/lib/written.ts";
import * as tech from "../../../apps/tech/src/lib/written.ts";
import {
  clockAt,
  clockOf,
  clockRange,
  fullDate,
  indiaDate,
  longDate,
  rangeEnds,
} from "../../../packages/web-kit/dates.ts";
import {
  counted,
  distance,
  driveWords,
  patchSize,
  percent,
  percentChange,
  percentTyped,
  quantity,
} from "../../../packages/web-kit/figures.ts";
import { mobileWords } from "../../../packages/web-kit/mobile.ts";
import {
  inCurrency,
  paiseFromRupees,
  roundRupees,
  roundRupeesChange,
  rupees,
  rupeesChange,
  rupeesTyped,
} from "../../../packages/web-kit/money.ts";
import { dayTime, plainDay } from "../../../packages/web-kit/plain-date.ts";
import { lengthShort, lengthWords } from "../../../packages/web-kit/visit-length.ts";
import { plain } from "./plain-text.ts";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-12T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("money", () => {
  it("is Rs. and India's grouping, with paise only where there are some", () => {
    expect([rupees(200_000), rupees(10_000_000), rupees(12_350), rupees(0)]).toEqual([
      "Rs. 2,000",
      "Rs. 1,00,000",
      "Rs. 123.50",
      "Rs. 0",
    ]);
  });

  it("has a true minus before Rs. below zero", () => {
    expect([rupees(-50_000), rupees(-50), rupees(-0)]).toEqual(["−Rs. 500", "−Rs. 0.50", "Rs. 0"]);
    expect([inCurrency(-1250, "USD"), inCurrency(-50_000, "INR")]).toEqual(["−USD 12.50", "−Rs. 500"]);
  });

  it("says a change's sign both ways, and none for no change", () => {
    expect([rupeesChange(50_000), rupeesChange(-50_000), rupeesChange(0)]).toEqual(["+Rs. 500", "−Rs. 500", "Rs. 0"]);
  });

  it("is whole in a total, the same distance either side of nought", () => {
    expect([476_667, 150, -150, -49].map(roundRupees)).toEqual(["Rs. 4,767", "Rs. 2", "−Rs. 2", "Rs. 0"]);
    expect([264_049, -2_000, 49, -49].map(roundRupeesChange)).toEqual(["+Rs. 2,640", "−Rs. 20", "Rs. 0", "Rs. 0"]);
  });

  it("stands in a box as it is typed, with two places where there are paise", () => {
    expect([200_000, 12_350, 5, 0].map(rupeesTyped)).toEqual(["2000", "123.50", "0.05", "0"]);
  });
});

describe("a time", () => {
  it("always says its minutes, noon and midnight as any other", () => {
    expect(["09:00", "12:00", "12:30", "17:00", "00:00", "00:05", "24:00"].map(clockAt)).toEqual([
      "9:00 am",
      "12:00 pm",
      "12:30 pm",
      "5:00 pm",
      "12:00 am",
      "12:05 am",
      "12:00 am",
    ]);
    expect(clockOf("2026-12-12T03:30:00Z")).toBe("9:00 am");
    expect([clockOf("2026-12-12T18:29:00Z"), clockOf("2026-12-12T18:30:00Z")]).toEqual(["11:59 pm", "12:00 am"]);
  });

  it("runs from one to another: a dash for the customer, 'to' for the technician and the console", () => {
    expect(plain(app.hoursFromTo("10:00", "10:30"))).toBe("10:00–10:30 am");
    expect(plain(app.hoursFromTo("11:30", "12:00"))).toBe("11:30 am–12:00 pm");
    expect(tech.hoursFromTo("2026-12-12T06:00:00Z", "2026-12-12T06:30:00Z")).toBe("11:30 am to 12:00 pm");
    expect(plain(ops.hoursFromTo("09:00", "12:00"))).toBe("9:00 am to 12:00 pm");
    expect(clockRange("12:00", "16:00", "dash")).toBe("12:00–4:00 pm");
    expect(clockRange("10:00", "10:30", "to")).toBe("10:00 am to 10:30 am");
  });
});

describe("a day", () => {
  it("has its weekday, and its year only where that is not this one", () => {
    expect([plainDay("2026-12-12"), plainDay("2027-01-05")]).toEqual(["Sat 12 Dec", "Tue 5 Jan 2027"]);
    expect([plainDay("2026-12-31"), plainDay("2027-01-01")]).toEqual(["Thu 31 Dec", "Fri 1 Jan 2027"]);
    vi.setSystemTime(new Date("2026-12-31T18:30:00Z"));
    expect([plainDay("2026-12-31"), plainDay("2027-01-01")]).toEqual(["Thu 31 Dec 2026", "Fri 1 Jan"]);
  });

  it("keeps its year always, and no weekday, where a person keeps the date for years", () => {
    expect([fullDate("2026-11-26"), longDate("2026-11-26T08:00:00Z")]).toEqual(["26 Nov 2026", "26 Nov 2026"]);
  });

  it("stands before its time, a comma between", () => {
    expect(dayTime("2026-12-12T07:00:00Z")).toBe("Sat 12 Dec, 12:30 pm");
    expect(dayTime("2026-12-31T18:30:00Z")).toBe("Fri 1 Jan 2027, 12:00 am");
  });

  it("runs to another with 'to' between them, the month once where both share it", () => {
    expect([ops, tech].map((surface) => plain(surface.daysFromTo("2026-12-20", "2026-12-26")))).toEqual([
      "20 to 26 Dec",
      "20 to 26 Dec",
    ]);
    expect(plain(ops.daysFromTo("2026-12-20", "2026-12-20"))).toBe("20 Dec");
    expect(plain(ops.daysFromTo("2026-12-28", "2027-01-02"))).toBe("28 Dec 2026 to 2 Jan 2027");
  });
});

describe("a length", () => {
  it("is in words for the customer", () => {
    expect([1, 60, 90, 120, 135, 121, 181].map(lengthWords)).toEqual([
      "1 minute",
      "60 minutes",
      "90 minutes",
      "2 hours",
      "2 hours 15 minutes",
      "2 hours 1 minute",
      "3 hours 1 minute",
    ]);
  });

  it("is short for the technician and the console", () => {
    expect([0, 45, 59.6, 60, 90, 119, 72_000].map(lengthShort)).toEqual([
      "0 min",
      "45 min",
      "1 h",
      "1 h",
      "1 h 30 min",
      "1 h 59 min",
      "1,200 h",
    ]);
  });
});

describe("a count", () => {
  it("is grouped as India does", () => {
    expect([quantity(1693), quantity(100_000)]).toEqual(["1,693", "1,00,000"]);
  });

  it("names one of a thing in the singular", () => {
    expect([1, 3, 0, 1693].map((days) => counted(days, "day", "days"))).toEqual([
      "1 day",
      "3 days",
      "0 days",
      "1,693 days",
    ]);
  });
});

describe("a share", () => {
  it("is whole from 10% up", () => {
    expect([9.96, 10, 10.4, 94, 94.04, 100].map(percent)).toEqual(["10%", "10%", "10%", "94%", "94%", "100%"]);
  });

  it("has one decimal below 10%, left off where it is nought", () => {
    expect([0, 0.8, 1.25, 5, 5.04, 9.94].map(percent)).toEqual(["0%", "0.8%", "1.3%", "5%", "5%", "9.9%"]);
  });

  it("is as somebody typed it, where it is a rate they set", () => {
    expect([18, 12.5, 0].map(percentTyped)).toEqual(["18%", "12.5%", "0%"]);
  });

  it("says a change's sign, and none for no change", () => {
    expect([14, -7.5, 0, 0.04, -0.04].map(percentChange)).toEqual(["+14%", "−7.5%", "0%", "0%", "0%"]);
  });
});

describe("a distance", () => {
  it("is in metres below a kilometre, and in kilometres from there", () => {
    expect([240, 999, 999.6, 1000, 1400].map(distance)).toEqual(["240 m", "999 m", "1.0 km", "1.0 km", "1.4 km"]);
  });

  it("stands before the drive's minutes, which stand alone where it is not known", () => {
    expect([driveWords(25, 9.4), driveWords(5, 0.4), driveWords(25, null), driveWords(75, 31)]).toEqual([
      "9.4 km, 25 min drive",
      "400 m, 5 min drive",
      "25 min drive",
      "31.0 km, 1 h 15 min drive",
    ]);
  });
});

describe("the forms an app has of its own", () => {
  it("says how often a service comes round: in weeks for the customer, in days for the rest", () => {
    expect([28, 7, 30, 1].map((days) => plain(app.everyDays(days)))).toEqual([
      "every 4 weeks",
      "every week",
      "every 30 days",
      "every day",
    ]);
    for (const surface of [ops, tech]) {
      expect([28, 1].map((days) => plain(surface.everyDays(days)))).toEqual(["every 28 days", "every day"]);
    }
  });

  it("keeps words that end in a day on one line, but for a year at their end", () => {
    const lines = ["Ended Wed 1 Sep", "Ended Wed 1 Sep 2027", "last Sat 18 Sep 2027"].map(ops.yearBeneath);
    expect(lines.map((words) => words.split(" "))).toEqual([
      ["Ended\u00a0Wed\u00a01\u00a0Sep"],
      ["Ended\u00a0Wed\u00a01\u00a0Sep", "2027"],
      ["last\u00a0Sat\u00a018\u00a0Sep", "2027"],
    ]);
  });

  it("says a price holds its GST, with the rate on the console where it is known", () => {
    expect(plain(app.withGst("Rs. 1,180"))).toBe("Rs. 1,180 including GST");
    expect(tech.inclGst("Rs. 2,000")).toBe("Rs. 2,000 incl. GST");
    expect([18, null, 0].map((rate) => plain(ops.inclGst("Rs. 2,000", rate)))).toEqual([
      "Rs. 2,000 incl. 18% GST",
      "Rs. 2,000 incl. GST",
      "Rs. 2,000",
    ]);
  });
});

it("a hair patch's size is its length by its width, in inches", () => {
  expect(patchSize(10, 8)).toBe("10 × 8 in");
});

it("a phone number is +91, then five and five digits, and any other as it is stored", () => {
  expect([mobileWords("+919810000001"), mobileWords("+14155550100")]).toEqual(["+91 98100 00001", "+14155550100"]);
  expect(phoneWords("+919810000001")).toBe("+91 98100 00001");
});

/** Whole numbers from `from` up to but not `to`, the same ones on every run. */
function random(seed: number): (from: number, to: number) => number {
  let state = seed;
  return (from, to) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return from + Math.floor((state / 2 ** 32) * (to - from));
  };
}

describe("any figure", () => {
  const ROUNDS = 5000;

  it("of money reads back as the paise it was, its groups two digits but for the last three", () => {
    const pick = random(9);
    for (let round = 0; round < ROUNDS; round += 1) {
      const paise = pick(-2_000_000_000, 2_000_000_000);
      const written = rupees(paise);
      expect(written).toMatch(/^−?Rs\. \d{1,2}(,\d\d)*(,\d{3})?(\.\d\d)?$|^−?Rs\. \d{1,3}(\.\d\d)?$/);
      const [whole = "", part = "00"] = written
        .replace(/^−?Rs\. /, "")
        .replaceAll(",", "")
        .split(".");
      const read = BigInt(whole + part) * (written.startsWith("−") ? -1n : 1n);
      expect(read).toBe(BigInt(paise));
      expect(paiseFromRupees(rupeesTyped(paise))).toBe(paise);
    }
  });

  it("of a total is the nearest whole rupee", () => {
    const pick = random(17);
    for (let round = 0; round < ROUNDS; round += 1) {
      const paise = pick(-1_000_000, 1_000_000);
      const size = Math.abs(paise);
      const whole = (size - (size % 100)) / 100 + (size % 100 >= 50 ? 1 : 0);
      expect(roundRupees(paise)).toBe(`${paise < 0 && whole > 0 ? "−" : ""}Rs. ${whole.toLocaleString("en-IN")}`);
    }
  });

  it("of a day and a time is what India's calendar says, either side of midnight and of the year's end", () => {
    const pick = random(26);
    const india = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    const newYear = Date.parse("2026-12-31T18:30:00Z");
    for (let round = 0; round < ROUNDS; round += 1) {
      // Half within an hour of a midnight in India up to six weeks from the year's end, half at any minute.
      const midnight = newYear + pick(-42, 42) * 86_400_000;
      const at = round % 2 === 0 ? midnight + pick(-60, 60) * 60_000 : newYear + pick(-600_000, 600_000) * 60_000;
      const part = Object.fromEntries(india.formatToParts(at).map(({ type, value }) => [type, value]));
      const hour = Number(part.hour) % 12 === 0 ? "12" : String(Number(part.hour));
      const year = part.year === "2026" ? "" : ` ${part.year ?? ""}`;
      const month = (part.month ?? "").slice(0, 3);
      expect(dayTime(new Date(at).toISOString())).toBe(
        `${part.weekday ?? ""} ${part.day ?? ""} ${month}${year}, ${hour}:${part.minute ?? ""} ${(part.dayPeriod ?? "").toLowerCase()}`,
      );
    }
  });

  it("of two days names each month and year it needs and no more", () => {
    const pick = random(31);
    const start = Date.parse("2026-11-01T00:00:00Z");
    for (let round = 0; round < ROUNDS; round += 1) {
      const from = indiaDate(new Date(start + pick(0, 90) * 86_400_000).toISOString());
      const to = indiaDate(new Date(Date.parse(from) + pick(1, 60) * 86_400_000).toISOString());
      const [first, last] = rangeEnds(from, to, 2026);
      const crosses = from.slice(0, 4) !== to.slice(0, 4);
      expect(/ \d{4}$/.test(first)).toBe(crosses);
      expect(/ \d{4}$/.test(last)).toBe(!to.startsWith("2026"));
      expect(/^\d+$/.test(first)).toBe(from.slice(0, 7) === to.slice(0, 7));
      expect([first, last].map((end) => Number(end.split(" ")[0]))).toEqual(
        [from, to].map((day) => Number(day.slice(8))),
      );
    }
  });

  it("of a length adds up to its minutes", () => {
    const pick = random(44);
    for (let round = 0; round < ROUNDS; round += 1) {
      const minutes = pick(0, 6000);
      const short = /^(?:(\d+) h)? ?(?:(\d+) min)?$/.exec(lengthShort(minutes));
      expect(Number(short?.[1] ?? 0) * 60 + Number(short?.[2] ?? 0)).toBe(minutes);
      const words = /^(?:(\d+) hours? ?)?(?:(\d+) minutes?)?$/.exec(lengthWords(minutes));
      expect(Number(words?.[1] ?? 0) * 60 + Number(words?.[2] ?? 0)).toBe(minutes);
    }
  });

  it("of a share is within half of its last digit, and never says .0", () => {
    const pick = random(58);
    for (let round = 0; round < ROUNDS; round += 1) {
      const value = pick(0, 1_000_000) / 10_000;
      const written = percent(value);
      expect(written).toMatch(value < 9.95 ? /^\d(\.[1-9])?%$/ : /^\d\d\d?%$/);
      expect(Math.abs(Number(written.slice(0, -1)) - value)).toBeLessThanOrEqual((value < 9.95 ? 0.05 : 0.5) + 1e-9);
    }
  });
});
