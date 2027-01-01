// The minute the booking sheet waits for a visit to be booked (apps/app/src/booking/hold-clocks.ts), and what it promises
// at its end: a message only where the API says one goes, and a receipt for whatever was paid. And the end of a hold's own
// count, told once and at once, however its timer keeps time.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { BookingEvent } from "../../apps/app/src/booking/flow.ts";
import { useHoldLapse, usePollHold } from "../../apps/app/src/booking/hold-clocks.ts";
import { holdOf } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { renderHook } from "./render-hook.ts";

const FREE = holdOf({ price: { amount_ex_gst: 0, amount: 0, gst_percent: 0 } });
const LOST = () => Promise.reject(new TypeError("no network"));

let events: BookingEvent[];

beforeEach(async () => {
  await somebodyIn();
  vi.useFakeTimers();
  events = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The sheet's minute over `hold`, the API answering `first` and then `after`. */
async function minuteOver(hold: Hold, first: () => Response | Promise<Response>, after = first) {
  let asked = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => {
      asked += 1;
      return asked === 1 ? first() : after();
    }),
  );
  const dispatch = (event: BookingEvent) => events.push(event);
  const rendered = renderHook(() => {
    usePollHold(hold, dispatch);
  });
  await vi.advanceTimersByTimeAsync(70_000);
  rendered.unmount();
  return events;
}

it.each([
  ["a free one the API says is told", FREE, () => Response.json({ ...FREE, told: true }), undefined, true],
  ["a free one it says is not", FREE, () => Response.json({ ...FREE, told: false }), undefined, false],
  ["a free one, by the last answer that came", FREE, () => Response.json({ ...FREE, told: true }), LOST, true],
  ["a free one the API never answered for", FREE, LOST, undefined, false],
  ["a paid one it never answered for", holdOf(), LOST, undefined, true],
])("ends slow, a message promised or not: %s", async (_, hold, first, after, told) => {
  expect(await minuteOver(hold, first, after)).toEqual([{ kind: "slow", told }]);
});

it.each([0, 1, 30])(
  "a count ends at its deadline, where its timer rings %d ms before the clock reads it",
  async (early) => {
    const start = Date.now();
    let now = start;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const hold = holdOf({ expires_at: new Date(start + 400).toISOString() });
    const lapse = vi.fn();
    const rendered = renderHook(() => {
      useHoldLapse(hold, lapse);
    });
    now = start + 400 - early;
    await vi.advanceTimersByTimeAsync(400);
    expect(lapse).toHaveBeenCalledTimes(early === 0 ? 1 : 0);
    now = start + 400;
    await vi.advanceTimersByTimeAsync(early);
    expect(lapse).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lapse).toHaveBeenCalledTimes(1);
    rendered.unmount();
  },
);

it("reads the deadline about once a second on a phone whose clock is set back by weeks", async () => {
  const start = Date.now();
  const hold = holdOf({ expires_at: new Date(start + 600_000).toISOString() });
  vi.spyOn(Date, "now").mockImplementation(() => start - 60 * 86_400_000);
  const set = vi.spyOn(window, "setTimeout");
  const rendered = renderHook(() => {
    useHoldLapse(hold, () => undefined);
  });
  await vi.advanceTimersByTimeAsync(3_000);
  rendered.unmount();
  expect(set.mock.calls.length).toBeLessThan(10);
});
