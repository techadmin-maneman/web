// The booking sheet's days (apps/app/src/booking/useDays.ts) when an answer comes late: days asked for before another
// service was picked, later ones or those read again after a time was taken, are not that service's.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type Availability, type Wanted } from "../../apps/app/src/api.ts";
import { useDays, type Days } from "../../apps/app/src/booking/useDays.ts";

const PRICE = { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 };
const WANTED: Wanted = { type: "service", tier: "standard" };

/** Days with one open start each, at `hour` in India. */
const daysOf = (dates: readonly string[], hour: string): Availability => ({
  type: "service",
  service: { tier: "standard", name: "Service visit", minutes: 90 },
  price: PRICE,
  add_ons: [],
  change_notice_hours: 24,
  opens: "2026-09-22",
  last: "2026-10-22",
  days: dates.map((date) => {
    const at = new Date(`${date}T${hour}:00+05:30`).toISOString();
    const start = { time: hour, starts_at: at, arrives_by: at, open: true, change_charged: false, recommended: false };
    const window = { window: "morning", start: "09:00", end: "20:00", open: true, change_charged: false } as const;
    return { date, price: PRICE, windows: [window], starts: [start] };
  }),
});

const FIRST = daysOf(["2026-09-22"], "09:00");
const SECOND = daysOf(["2026-09-24"], "16:00");

type Answer = Awaited<ReturnType<typeof api.availability>>;

let root: Root;
let days: Days;
let answer: (days: Answer) => void;

function Sheet() {
  days = useDays({
    dispatch: () => undefined,
    movingId: undefined,
    offeredDate: "2026-09-24",
    offeredWindow: "morning",
    addressMissing: { current: false },
  });
  return null;
}

beforeEach(() => {
  vi.spyOn(api, "availability").mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  root = createRoot(document.createElement("div"));
  act(() => {
    root.render(createElement(Sheet));
  });
  act(() => {
    days.showDays(FIRST);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  vi.restoreAllMocks();
});

const shown = () => ({
  days: days.availability?.days.map((day) => day.date),
  chosen: days.chosenStart,
  later: days.laterAsk,
  asking: days.askingAgain,
});

/** Asks with `ask`, does `meanwhile`, and only then is answered `late`. */
async function answeredLate(ask: () => Promise<void>, late: Answer, meanwhile: () => void = () => undefined) {
  let asked: Promise<void> | undefined;
  act(() => {
    asked = ask();
  });
  act(meanwhile);
  await act(async () => {
    answer(late);
    await asked;
  });
}

describe("days asked for before another service was picked", () => {
  const asks: readonly [string, () => Promise<void>][] = [
    ["later ones", () => days.showLater(WANTED)],
    ["those read again after a time was taken", () => days.askAgainFrom(WANTED, "2026-09-22", null)],
  ];
  const lates = [
    { ok: true, body: daysOf(["2026-09-24", "2026-09-25"], "10:00") },
    { ok: false, code: "unavailable" },
  ] as unknown as readonly Answer[];
  it.each(asks)("%s never join it, nor choose its time, nor say they failed", async (_, ask) => {
    for (const late of lates) {
      act(() => {
        days.showDays(FIRST);
      });
      await answeredLate(ask, late, () => {
        days.showDays(SECOND);
      });
      const chosen = SECOND.days[0]?.starts[0]?.starts_at;
      expect(shown()).toEqual({ days: ["2026-09-24"], chosen, later: "idle", asking: false });
    }
  });

  it("are added where that service is still the one shown", async () => {
    await answeredLate(() => days.showLater(WANTED), { ok: true, body: SECOND } as Answer);
    expect(shown().days).toEqual(["2026-09-22", "2026-09-24"]);
  });
});
