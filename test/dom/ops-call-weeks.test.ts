// The week of each kind of AI call, as the console shows it (apps/ops/src/calls/WeeksScreen.tsx). All of it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CallWeek } from "../../apps/ops/src/calls/calls-api.ts";
import { useWeekAsked, WeekStepper } from "../../apps/ops/src/calls/WeekStepper.tsx";
import { WeeksScreen } from "../../apps/ops/src/calls/WeeksScreen.tsx";
import { callWeeks as copy } from "../../apps/ops/src/content/call-weeks.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const figures = {
  placed: 64,
  answered: 38,
  worked: [{ when: "Wants a demo", yes: 14, of: 38 }],
  score: 78,
  scored: 38,
  broken: 0,
  low_waiting: 2,
  cost_cents: 412.4,
};
const kind = { id: "demo_booking", name: "Demo booking", low_below: 70, is_first: false };
const before = {
  ...figures,
  placed: 51,
  answered: 29,
  worked: [{ when: "Wants a demo", yes: 13, of: 29 }],
  score: 82,
  cost_cents: 336,
};
const LAST: CallWeek = {
  ...{ week: "2026-12-14", this_week: "2026-12-21" },
  kinds: [
    { ...kind, ...figures, was: before },
    {
      ...kind,
      id: "after_fit",
      name: "Check after a fit",
      ...figures,
      worked: [],
      score: 69,
      was: null,
      is_first: true,
      low_waiting: 0,
      cost_cents: null,
    },
  ],
  sentence: {
    ...{ kind: "after_fit", name: "Check after a fit", score: 69, was: null, is_first: true, low_waiting: 3 },
    line: { question: "Were its facts right?", lost: 4, known: 9 },
  },
};

let page: HTMLDivElement;
let root: Root;
let answer: CallWeek;
let asked: string[];
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-23T11:00:00Z"), toFake: ["Date"] });
  window.history.replaceState(null, "", "/calls/weeks");
  [answer, asked] = [LAST, []];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => {
      const { pathname, search } = new URL(url, "https://ops.maneman.test");
      if (pathname !== "/api/call-weeks") return Promise.reject(new TypeError("offline"));
      asked.push(search);
      return Promise.resolve(Response.json(answer));
    }),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const open = async () => {
  act(() => {
    root.render(createElement(WeeksScreen));
  });
  for (let turn = 0; turn < 4; turn += 1) await answered();
};
const plain = (words: string | null | undefined) => (words ?? "").replaceAll(/\s/g, " ");
const rows = () =>
  [...page.querySelectorAll("tr")].map((row) => [...row.children].map((cell) => plain(cell.textContent)));

it("sets each kind beside the week before, a new one beside none, with the sentence above", async () => {
  await open();
  expect(rows().slice(1)).toEqual([
    [
      "Demo booking",
      "38 of 64was 29 of 51",
      "Wants a demo: 14 of 38was 13 of 29",
      "78was 82",
      "2 calls",
      "USD 4.12was USD 3.36",
    ],
    ["Check after a fit", "38 of 64", "", "69first week", "None", ""],
  ]);
  expect(plain(page.querySelector("p")?.textContent)).toBe(
    "Check after a fit scored 69 in its first week. It lost most on “Were its facts right?”, on 4 of 9 calls. Read the 3 low calls",
  );
  expect(page.querySelector("tbody a")?.getAttribute("href")).toBe("/calls/weeks/demo_booking?week=2026-12-14");
});

it("gives each answer chosen in the week a line of its own, beside the same one the week before", async () => {
  const worked = [
    { when: "Wants a visit: No", yes: 3, of: 9 },
    { when: "Wants a demo", yes: 2, of: 2 },
  ];
  answer = { ...LAST, kinds: [{ ...kind, ...figures, worked, was: before }], sentence: null };
  await open();
  expect(rows()[1]?.[2]).toBe("Wants a visit: No: 3 of 9Wants a demo: 2 of 2was 13 of 29");
});

it("shows the week so far alone, with no cost and nothing it was", async () => {
  answer = { ...LAST, week: LAST.this_week, sentence: null };
  window.history.replaceState(null, "", "/calls/weeks?week=2026-12-21");
  await open();
  expect(asked).toEqual(["?week=2026-12-21"]);
  expect(rows()[0]).not.toContain(copy.columns.cost);
  expect(plain(page.textContent)).not.toMatch(/was |first week|USD/);
});

it("says so where no call was placed", async () => {
  answer = { ...LAST, kinds: [], sentence: null };
  await open();
  expect(page.textContent).toContain(copy.none);
});

it("steps a week at a time, in the address too, and never to one to come", () => {
  function Steps() {
    const [week, turnTo] = useWeekAsked();
    return createElement(WeekStepper, { week: week ?? "2026-12-14", thisWeek: "2026-12-21", onWeek: turnTo });
  }
  act(() => {
    root.render(createElement(Steps));
  });
  const next = () => page.querySelectorAll("button")[1];
  expect(plain(page.textContent)).toBe("14 to 20 Dec");
  act(() => next()?.click());
  expect(plain(page.textContent)).toBe("21 to 27 Dec, so far");
  expect(window.location.search).toBe("?week=2026-12-21");
  expect(next()?.disabled).toBe(true);
});
