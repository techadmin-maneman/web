// A technician app test that runs the phone's clock on by a minute or more starts it at a set time of the day: from the
// real time, near midnight in India, the phone would pass into a day its faked API does not answer for
// (e2e/tech/safety.e2e.ts).

import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MINUTE = 60_000;

/** How far a call moves the clock, in milliseconds: `2 * 60_000 + 1000`, or "02:00" as minutes and seconds. */
function moved(argument: string): number {
  const clock = /^"([\d:]+)"$/.exec(argument.trim())?.[1];
  if (clock !== undefined) return clock.split(":").reduce((total, part) => total * 60 + Number(part), 0) * 1000;
  return argument
    .replaceAll("_", "")
    .split("+")
    .reduce((sum, term) => sum + term.split("*").reduce((product, factor) => product * Number(factor), 1), 0);
}

/** How far each clock started at the real time is then run on in all, in the order they are started. */
function runOnFromNow(source: string): number[] {
  return source
    .split(/(?=clock\.install\()/)
    .filter((part) => part.startsWith("clock.install()"))
    .map((part) =>
      [...part.matchAll(/clock\.(?:fastForward|runFor)\(([^)]*)\)/g)].reduce(
        (total, [, argument = ""]) => total + moved(argument),
        0,
      ),
    );
}

describe("the phone's clock in the technician app's browser tests", () => {
  it("reads how far a test runs its clock on", () => {
    expect(runOnFromNow('clock.install(); clock.fastForward(2 * 60_000 + 1000); clock.runFor("01:30");')).toEqual([
      211_000,
    ]);
    expect(runOnFromNow("clock.install({ time }); clock.fastForward(300_000);")).toEqual([]);
  });

  it.each(globSync("e2e/tech/*.e2e.ts"))("starts at a set time where %s runs it on a minute or more", (file) => {
    for (const far of runOnFromNow(readFileSync(file, "utf8"))) expect(far).toBeLessThan(MINUTE);
  });
});

// A day says its year where it is not this one (packages/web-kit/plain-date.ts), so a test holding the short form passes
// only until the year turns, or until a visit it books falls in the next.
const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
const YEARLESS = [
  // A day written out: "Mon 5 Oct", with no year after it.
  new RegExp(String.raw`["'\x60}>, ·]\d{1,2}[ \u00a0](?:${MONTHS})\b(?![ \u00a0]\d{4})`),
  // A day built with no year, whatever its own is.
  /\b(?:shortDate|dayMonth)\("20\d\d-/,
];
const DATED = /["'\x60]20\d\d-\d\d-\d\d[T"'\x60]/;
const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;

/** The lines that hold a day without its year, in a test whose own days are fixed and whose clock is the real one. */
function daysOnTheRealClock(source: string): string[] {
  if (!DATED.test(source) || /useFakeTimers\(|setSystemTime\(|apiNow: \(\) =>/.test(source)) return [];
  return source.split("\n").filter((line) => !COMMENT.test(line) && YEARLESS.some((day) => day.test(line)));
}

/** The patterns that match a day by its shape, "\d{1,2} \w{3}", and leave its year no room. */
const shapesWithNoYear = (source: string): string[] =>
  source
    .split("\n")
    .filter((line) =>
      /\\d\{1,2\}(?: |\\s)(?:\\w|\[A-Z\]\[a-z\])\{[23]\}(?!\(?(?: |\\s|\(\?: |\(\?:\\s)\\d\{4\})/.test(line),
    )
    .filter((line) => !line.includes("Today, "));

describe("a day a test reads on a screen", () => {
  it("is found where the real year would change it", () => {
    const fixed = 'const at = "2026-10-05T06:30:00.000Z";\n';
    expect(daysOnTheRealClock(`${fixed}toContain("Mon 5 Oct");`)).toHaveLength(1);
    expect(daysOnTheRealClock(`${fixed}toContain(shortDate("2026-10-05"));`)).toHaveLength(1);
    expect(daysOnTheRealClock(`${fixed}toContain("5 Oct 2026");`)).toEqual([]);
    expect(daysOnTheRealClock(`${fixed}vi.useFakeTimers({ now });\ntoContain("Mon 5 Oct");`)).toEqual([]);
    expect(shapesWithNoYear(String.raw`/^.+ on \w{3} \d{1,2} \w{3}$/`)).toHaveLength(1);
    expect(shapesWithNoYear(String.raw`/^.+ on \w{3} \d{1,2} \w{3}( \d{4})?$/`)).toEqual([]);
  });

  it.each(globSync("test/dom/*.test.ts"))("is read on a set clock in %s", (file) => {
    expect(daysOnTheRealClock(readFileSync(file, "utf8"))).toEqual([]);
  });

  it.each(globSync("e2e/{app,tech}/*.ts"))("may carry its year in %s, whose days come from the real clock", (file) => {
    const source = readFileSync(file, "utf8");
    expect(shapesWithNoYear(source)).toEqual([]);
    expect(source).not.toMatch(/\bshortDate\(/);
  });
});
