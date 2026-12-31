// What is told of a call somebody else changed while it was open (apps/ops/src/content/calls.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls } from "../../../../apps/ops/src/content/calls.ts";

const TODAY = "2026-12-21";
const told = (at: string) =>
  calls.page.first(
    {
      lines: [],
      rules: [
        {
          ...{ rule: "Said a price", broken: true, first: false, why: null },
          change: { by: "arjun.rao@team.test", at, said: null, nth: 1 },
        },
      ],
      agreed: { by: "arjun.rao@team.test", at },
    },
    { who: () => "Arjun", today: TODAY, own: null },
  );

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T12:00:00Z`), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("when somebody changed a call that is open", () => {
  it.each([
    ["today", "2026-12-21T11:02:00.000Z", "at 4:32\u00a0pm"],
    ["the day before", "2026-12-20T12:35:00.000Z", "on Sun\u00a020\u00a0Dec, 6:05\u00a0pm"],
  ])("%s, is told with its day and its time each on one line", (_, at, when) => {
    expect(told(at)).toBe(
      `Arjun changed “Said a price” to Broken ${when}. Arjun agreed with this score ${when}, while you were reading.`,
    );
  });
});
