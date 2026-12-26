// The visit an SOS names (apps/tech/src/frame/SharePosition.tsx, apps/tech/src/lib/sos.ts): the one under way, by the day
// the phone keeps, though it is held where no visit is on the screen.

import "fake-indexeddb/auto";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SharePosition } from "../../apps/tech/src/frame/SharePosition.tsx";
import { raiseSos } from "../../apps/tech/src/lib/sos.ts";
import { todayInIndia } from "../../apps/tech/src/lib/when.ts";
import { wipe } from "../../apps/tech/src/store/db.ts";
import { keepDay } from "../../apps/tech/src/store/jobs.ts";
import { settleFirst } from "../../apps/tech/src/store/settled.ts";
import { jobsToday } from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";

let named: unknown[];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  named = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      if (init?.method === "POST" && url.endsWith("/api/tech/sos"))
        named.push((JSON.parse(init.body as string) as { job_id: unknown }).job_id);
      return Promise.reject(new TypeError("Failed to fetch"));
    }),
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await wipe();
});

it("is the one under way, held where no visit is on the screen", async () => {
  const [first, second, ...later] = jobsToday(todayInIndia());
  if (first === undefined || second === undefined) throw new Error("no day");
  await keepDay(todayInIndia(), [first, { ...second, status: "in_progress" }, ...later]);
  await settleFirst(() => Promise.resolve());
  const root = createRoot(document.createElement("div"));
  act(() => {
    root.render(createElement(SharePosition));
  });
  // Read from the phone's store, in its own time.
  await vi.waitFor(async () => {
    named = [];
    await raiseSos({ on: "alarm", jobId: null });
    expect(named).toEqual([second.id]);
  });
  act(() => {
    root.unmount();
  });
});
