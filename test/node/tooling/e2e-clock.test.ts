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
