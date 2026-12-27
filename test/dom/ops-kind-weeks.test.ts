// One kind of call over its eight weeks (apps/ops/src/calls/KindWeeksScreen.tsx). Every figure and name is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { KindWeeks } from "../../apps/ops/src/calls/calls-api.ts";
import { KindWeeksScreen } from "../../apps/ops/src/calls/KindWeeksScreen.tsx";
import { callWeeks as copy } from "../../apps/ops/src/content/call-weeks.ts";
import { addDays } from "../../packages/web-kit/dates.ts";
import { PageHead, type RecordHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const figures = {
  placed: 64,
  answered: 38,
  worked: [{ when: "Wants a demo", yes: 14, of: 38 }],
  score: 78,
  scored: 36,
  broken: 0,
  low_waiting: 2,
};
const KIND: KindWeeks = {
  ...{ week: "2026-12-14", this_week: "2026-12-21", id: "demo_booking", name: "Demo booking" },
  ...{ low_below: 70, is_first: false },
  figures: { ...figures, cost_cents: 412 },
  was: {
    ...figures,
    placed: 51,
    answered: 29,
    worked: [{ when: "Wants a demo", yes: 13, of: 29 }],
    score: 82,
    cost_cents: 336,
  },
  weeks: [71, 73, null, 81, 83, 82, 82, 78].map((score, nth) => ({
    ...{ week: addDays("2026-10-26", nth * 7), score, answered: score === null ? 0 : 12 + nth },
  })),
  approved: [
    { on: "2026-11-14", by: "neha.kapoor@team.test", changes: [] },
    {
      ...{ on: "2026-12-12", by: "arjun.rao@team.test" },
      changes: [{ part: "brief" }, { part: "scorecard", name: "Did it ask for the booking?", how: "added" }],
    },
  ],
  lines: [
    { question: "Did it keep to Hinglish?", yes: 21, known: 36, was: { yes: 22, known: 28 } },
    { question: "Were its facts right?", yes: 33, known: 38, was: null },
    { question: "Did it understand them?", yes: 0, known: 0, was: null },
  ],
};

let page: HTMLDivElement;
let actions: HTMLDivElement;
let root: Root;
let answer: KindWeeks;
let asked: string[];
let head: { name?: string | undefined; icon?: unknown };
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-23T11:00:00Z"), toFake: ["Date"] });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1100);
  window.history.replaceState(null, "", "/calls/weeks/demo_booking?week=2026-12-14");
  [answer, asked, head] = [KIND, [], {}];
  page = document.body.appendChild(document.createElement("div"));
  actions = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => {
      const { pathname, search } = new URL(url, "https://ops.maneman.test");
      if (pathname !== "/api/call-weeks/demo_booking") return Promise.reject(new TypeError("offline"));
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
  actions.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/** The page's head, which holds the week and its arrows, drawn in the page. */
const HEAD = {
  ...{ setSub: () => undefined, setOver: () => undefined, setHeading: () => undefined, aside: null },
  setRecord: (name: string | undefined) => {
    head = { ...head, name };
  },
  setRecordHead: (next: RecordHead | undefined) => {
    head = { ...head, icon: next?.icon };
  },
};
const inHead = (screen: ReactElement) => createElement(PageHead, { value: { ...HEAD, actions } }, screen);
const open = async () => {
  act(() => {
    root.render(inHead(createElement(KindWeeksScreen, { kindId: "demo_booking" })));
  });
  for (let turn = 0; turn < 6; turn += 1) await answered();
};
const plain = (words: string | null | undefined) => (words ?? "").replaceAll(/\s+/g, " ");
const rows = () =>
  [...page.querySelectorAll("tbody tr")].map((row) => [...row.children].map((cell) => plain(cell.textContent)));

it("sets the week's figures beside the week before, and its lines the worst first", async () => {
  await open();
  expect(asked).toEqual(["?week=2026-12-14"]);
  const words = plain(page.textContent);
  for (const tile of ["Answered38 of 64was 29 of 51", "Wants a demo14 of 38was 13 of 29", "Score78was 82"])
    expect(words).toContain(tile);
  expect(words).toContain("CostUSD 4.12was USD 3.36");
  expect(rows().map((row) => row.slice(0, 2))).toEqual([
    ["Did it keep to Hinglish?", "21 of 36"],
    ["Were its facts right?", "33 of 38"],
    ["Did it understand them?", expect.not.stringContaining("0 of 0")],
  ]);
});

it("has a figure for each answer chosen in the week, and a blank one where none was", async () => {
  const worked = [
    { when: "Wants a visit", yes: 3, of: 9 },
    { when: "Wants a demo", yes: 2, of: 2 },
  ];
  answer = { ...KIND, figures: { ...figures, worked, cost_cents: 412 } };
  await open();
  expect(plain(page.textContent)).toContain("Wants a visit3 of 9Wants a demo2 of 2was 13 of 29");
  act(() => {
    root.unmount();
  });
  root = createRoot(page);
  window.history.replaceState(null, "", "/calls/weeks/demo_booking?week=2026-12-07");
  answer = { ...KIND, week: "2026-12-07", figures: { ...figures, worked: [], cost_cents: 412 } };
  await open();
  expect(page.textContent).toContain(copy.columns.worked);
  expect(page.textContent).not.toContain("Wants a demo");
});

it("draws each week, breaks the line where one had no score, and says what was approved between", async () => {
  await open();
  expect(page.querySelectorAll("circle")).toHaveLength(7);
  expect(page.querySelector("path")?.getAttribute("d")?.match(/M/g)).toHaveLength(2);
  const read = [...(page.querySelector("figure ul")?.children ?? [])].map((each) => plain(each.textContent));
  expect(read.slice(0, 3)).toEqual(["26 Oct: 71, 12 calls", "2 Nov: 73, 13 calls", "9 Nov: 0 calls"]);
  const words = plain(page.textContent);
  expect(words).toContain("14 Nov First version, Neha");
  expect(words).toContain("12 Dec Brief, Scorecard: Did it ask for the booking?, Arjun");
});

it("keeps its name and its week, with no figure, while another week is read", async () => {
  // A week no other test reads: one never answered is still waited for.
  window.history.replaceState(null, "", "/calls/weeks/demo_booking?week=2026-11-16");
  answer = { ...KIND, week: "2026-11-16" };
  await open();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () => new Promise<Response>(() => undefined)),
  );
  const before = [...actions.querySelectorAll("button")].find(
    (each) => each.getAttribute("aria-label") === copy.previous,
  );
  act(() => before?.click());
  await answered();
  expect(plain(actions.textContent)).toContain("9 to 15 Nov");
  expect(page.querySelector("figure")).toBeNull();
  expect(rows()).toEqual([]);
});

it("shows nothing of the kind before it, gone straight from one to another, until its own is read", async () => {
  await open();
  expect(rows()).toHaveLength(3);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () => new Promise<Response>(() => undefined)),
  );
  act(() => {
    root.render(inHead(createElement(KindWeeksScreen, { kindId: "visit_reminder" })));
  });
  await answered();
  expect(rows()).toEqual([]);
  expect(head).toEqual({});
});

it("keeps its name and icon in its head where another week could not be read", async () => {
  window.history.replaceState(null, "", "/calls/weeks/demo_booking?week=2026-10-05");
  answer = { ...KIND, week: "2026-10-05" };
  await open();
  expect(head).toEqual({ name: "Demo booking", icon: expect.anything() as unknown });
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () =>
      Promise.resolve(Response.json({ error: { code: "internal_error", request_id: "r-1" } }, { status: 500 })),
    ),
  );
  const before = [...actions.querySelectorAll("button")].find(
    (each) => each.getAttribute("aria-label") === copy.previous,
  );
  act(() => before?.click());
  for (let turn = 0; turn < 6; turn += 1) await answered();
  expect(page.textContent).toContain("r-1");
  expect(head).toEqual({ name: "Demo booking", icon: expect.anything() as unknown });
});

it("shows the week so far with nothing it was, and one with no call without its figures", async () => {
  answer = { ...KIND, week: KIND.this_week };
  await open();
  expect(plain(page.textContent)).not.toMatch(/was |Week before/);
  act(() => {
    root.unmount();
  });
  root = createRoot(page);
  window.history.replaceState(null, "", "/calls/weeks/demo_booking?week=2026-12-07");
  answer = { ...KIND, week: "2026-12-07", figures: null };
  await open();
  expect(page.textContent).toContain(copy.none);
  expect(rows()).toEqual([]);
});
