// The technician app's arrow over random walks (apps/tech/src/lib/opened-from.ts): tabs, Me's pages, a job, its door, its
// plan and its steps, Pending uploads and the step it puts right. From anywhere, the arrow alone reaches a tab, and never
// goes back into a visit's steps on the way.

import { expect, it } from "vitest";
import { leaveJob, leaveTo, notePage } from "../../apps/tech/src/lib/opened-from.ts";
import { go, leaveFor } from "../../apps/tech/src/route.ts";
import { entryState } from "../../packages/ui/sheetHistory.ts";

const SEEDS = 60;
const STEPS = 18;
const ID = "11111111-1111-4111-8111-111111111111";
const JOB = `/jobs/${ID}`;
const STEPS_OF = ["before-photos", "checklist", "consumables", "outcome"].map((step) => `${JOB}/${step}`);
const DAY = "/week/2026-11-12";
const TABS = ["/", DAY, "/me"];

/** The pages each page opens; a step opens every other, and the strip above any opens Pending uploads. */
const OPENS: Readonly<Record<string, readonly string[]>> = {
  "/": [JOB, "/alerts", "/waiting", "/me", DAY],
  [DAY]: [JOB, "/"],
  "/me": ["/guides", "/alerts", "/waiting"],
  "/alerts": [JOB],
  "/guides": ["/guides/service"],
  "/guides/service": ["/guides/service/wash"],
  "/waiting": STEPS_OF,
  [JOB]: [`${JOB}/door`, `${JOB}/plan`, `${JOB}/history`, "/guides/service", "/waiting"],
  [`${JOB}/door`]: [...STEPS_OF, "/waiting"],
  [`${JOB}/plan`]: [...STEPS_OF, "/waiting"],
  ...Object.fromEntries(STEPS_OF.map((step) => [step, [...STEPS_OF, "/waiting"]])),
};

/** What each page's arrow does, as its screen gives it. */
function arrow(path: string): void {
  if (STEPS_OF.includes(path)) leaveFor(`${JOB}/plan`);
  else if (path === JOB) leaveJob(ID);
  else if (path.startsWith(`${JOB}/`)) leaveTo(JOB);
  else if (path.startsWith("/guides/service/")) leaveTo("/guides/service");
  else if (path === "/guides/service") leaveTo("/guides");
  else leaveTo(path === "/guides" ? "/me" : "/");
}

/** The step back a browser takes a moment over. */
const landed = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 5);
  });

async function press(): Promise<string> {
  arrow(window.location.pathname);
  await landed();
  notePage(window.location.pathname);
  return window.location.pathname;
}

function walk(...pages: readonly string[]): void {
  window.history.pushState(null, "", "/");
  notePage("/");
  for (const page of pages) {
    go(page);
    notePage(window.location.pathname);
  }
}

it("reaches a tab by the arrow alone, from the end of any walk", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    let state = seed;
    const next = (count: number) => {
      state = (state * 48271) % 2147483647;
      return state % count;
    };
    walk();
    for (let step = 0; step < STEPS; step += 1) {
      const ways = OPENS[window.location.pathname] ?? ["/"];
      go(ways[next(ways.length)] ?? "/");
      notePage(window.location.pathname);
    }
    const { depth } = entryState();
    const most = 4 * (Number(depth ?? 0) + 1);
    let presses = 0;
    while (!TABS.includes(window.location.pathname)) {
      const left = window.location.pathname;
      const now = await press();
      presses += 1;
      const at = `seed ${String(seed)}, from ${left} to ${now}`;
      expect(presses, at).toBeLessThanOrEqual(most);
      // Out of a visit's own page, never into one of its steps; out of its job, never into the visit again.
      if (left.startsWith(JOB)) expect(STEPS_OF, at).not.toContain(now);
      if (left === JOB) expect(now.startsWith(`${JOB}/`), at).toBe(false);
    }
  }
}, 60_000);

it("goes from a step to the plan, the job and the day it was opened from, however many steps were walked", async () => {
  walk(DAY, JOB, `${JOB}/door`, ...STEPS_OF);
  expect(await press()).toBe(`${JOB}/plan`);
  expect(await press()).toBe(JOB);
  expect(await press()).toBe(DAY);
});

it("goes back to Alerts from a job opened there, and to Me from Alerts opened there", async () => {
  walk("/me", "/alerts", JOB);
  expect(await press()).toBe("/alerts");
  expect(await press()).toBe("/me");
});

it("goes to its parent from a page opened with nothing beneath it", async () => {
  window.history.pushState(null, "", `${JOB}/plan`);
  expect(await press()).toBe(JOB);
  expect(await press()).toBe("/");
});
