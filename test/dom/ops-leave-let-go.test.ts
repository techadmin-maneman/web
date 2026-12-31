// Leave taken back on the console lets go of what was kept of that leave alone (apps/ops/src/technicians/
// technicians-api.ts): the same days recorded again are new leave, while other leave whose answer was lost is still sent
// under the key it went with, so it is never recorded twice. Every technician and day is made up.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StandingLeave } from "../../apps/ops/src/api.ts";
import { techniciansApi } from "../../apps/ops/src/technicians/technicians-api.ts";
import { contractChecked } from "./contract-fetch.ts";

const TECHNICIAN = "11111111-1111-4111-8111-111111111113";
const LEAVE: StandingLeave = {
  ...{ id: "33333333-3333-4333-8333-333333333331", technician_id: TECHNICIAN, jobs: [] },
  ...{ from: "2027-10-12", to: "2027-10-14", from_time: null, to_time: null, note: null },
};
const days = { from: LEAVE.from, to: LEAVE.to, note: null, times: null, kind: "casual" } as const;

/** Each write that may be asked again, and whether it is a new one once LEAVE is taken back. */
const WRITES = [
  { what: "the same days", ask: () => techniciansApi.recordLeave(TECHNICIAN, days), isNew: true },
  { what: "putting it back", ask: () => techniciansApi.restoreLeave(TECHNICIAN, LEAVE.id), isNew: true },
  {
    what: "other days",
    ask: () => techniciansApi.recordLeave(TECHNICIAN, { ...days, to: "2027-10-15" }),
    isNew: false,
  },
  { what: "a note", ask: () => techniciansApi.recordLeave(TECHNICIAN, { ...days, note: "Wedding" }), isNew: false },
  {
    what: "part of a day",
    ask: () => techniciansApi.recordLeave(TECHNICIAN, { ...days, times: { from: "14:00", to: "17:00" } }),
    isNew: false,
  },
  { what: "other leave put back", ask: () => techniciansApi.restoreLeave(TECHNICIAN, "another"), isNew: false },
];

let keys: (string | null)[];
beforeEach(() => {
  keys = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (_url, init) => {
      keys.push(new Headers(init.headers).get("Idempotency-Key"));
      return Promise.reject(new TypeError("Failed to fetch"));
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(WRITES)("sends $what under a new key only where it is of the leave taken back", async ({ ask, isNew }) => {
  await ask();
  techniciansApi.letLeaveGo(TECHNICIAN, LEAVE);
  await ask();
  expect(keys[0]).not.toBeNull();
  expect(keys[1] !== keys[0]).toBe(isNew);
});

it("lets go of part of a day by its times", async () => {
  const part = { ...days, to: LEAVE.from, times: { from: "14:00", to: "17:00" } };
  await techniciansApi.recordLeave(TECHNICIAN, part);
  techniciansApi.letLeaveGo(TECHNICIAN, { ...LEAVE, to: LEAVE.from, from_time: "14:00", to_time: "17:00" });
  await techniciansApi.recordLeave(TECHNICIAN, part);
  expect(keys[1]).not.toBe(keys[0]);
});
