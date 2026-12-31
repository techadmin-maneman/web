// The minute the booking sheet waits for a visit to be booked (apps/app/src/booking/hold-clocks.ts), and what it promises
// at its end: a message only where the API says one goes, and a receipt for whatever was paid.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { BookingEvent } from "../../apps/app/src/booking/flow.ts";
import { usePollHold } from "../../apps/app/src/booking/hold-clocks.ts";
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
