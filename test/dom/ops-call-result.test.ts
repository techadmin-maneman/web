// What a test of a call came to, in its drawer (apps/ops/src/flows/CallResult.tsx): the rows each result has, the
// answers, and who said what. Everybody in it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timeline } from "../../apps/ops/src/content/timeline.ts";
import { CallResult, type TestResult } from "../../apps/ops/src/flows/CallResult.tsx";

const copy = timeline.call;
const NOW = "2026-12-23T06:00:00.000Z";
const AT = "2026-12-23T05:50:00.000Z";
const TURNS: TestResult["transcript"] = [
  { who: "assistant", said: "Hello, am I speaking to Neha?" },
  { who: "person", said: "Yes, who is this?" },
];
const SPOKE: TestResult = {
  result: "done",
  seconds: 108,
  note: "Wants a demo on Saturday morning.",
  found: [
    { name: "Wants a demo", type: "yes_no", answer: true },
    { name: "Has a patch", type: "yes_no", answer: false },
    { name: "Day that suits", type: "day", answer: "2026-12-26" },
    { name: "Time that suits", type: "time", answer: "16:30" },
    { name: "Asked about", type: "one_of", answer: null },
  ],
  transcript: TURNS,
};
const NOBODY: TestResult = {
  ...SPOKE,
  result: "no_answer",
  seconds: 0,
  note: null,
  found: SPOKE.found.map((each) => ({ ...each, answer: null })),
  transcript: [],
};

let page: HTMLDivElement;
let root: Root;

const show = (test: TestResult, at = AT) =>
  act(() => {
    root.render(createElement(CallResult, { test, who: "Neha", at }));
    return Promise.resolve();
  });
const plain = (text: string | null | undefined) =>
  (text ?? "").replace(/[\u00a0\u2060]/g, (c) => (c === "\u2060" ? "" : " "));
const headings = () => [...page.querySelectorAll("h3")].map((each) => plain(each.textContent));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(async () => {
  await act(() => {
    root.unmount();
    return Promise.resolve();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what a test of a call came to", () => {
  it("tells one that was answered whole", async () => {
    await show(SPOKE);
    const said = plain(page.textContent);
    expect(said).toContain("Spoke to them");
    expect(said).toContain("Today, 11:20 am");
    expect(said).toContain("1 min 48 sec");
    expect(said).toContain("Wants a demo on Saturday morning.");
    expect(headings()).toEqual([copy.found, copy.transcript]);
  });

  it("says each answer, and which was not found out", async () => {
    await show(SPOKE);
    const said = plain(page.textContent);
    expect(said).toContain("Wants a demoYes");
    expect(said).toContain("Has a patchNo");
    expect(said).toContain("Day that suitsSat 26 Dec");
    expect(said.replace(/\u00a0/g, " ")).toContain("Time that suits4:30 pm");
    expect(said).toContain("Asked aboutNot known");
  });

  it("names whoever was rung beside what they said", async () => {
    await show(SPOKE);
    const turns = [...page.querySelectorAll("dl > div")].map((each) => [
      each.querySelector("dt")?.textContent,
      each.querySelector("dd")?.textContent,
    ]);
    expect(turns).toContainEqual([copy.assistant, "Hello, am I speaking to Neha?"]);
    expect(turns).toContainEqual(["Neha", "Yes, who is this?"]);
  });

  it.each([
    ["no_answer", "No answer"],
    ["busy", "Busy"],
    ["voicemail", "Went to voicemail"],
    ["failed", "Couldn’t connect"],
    ["not_confirmed", "Not confirmed"],
  ] as const)("says %s by its result and when alone", async (result, words) => {
    await show({ ...NOBODY, result });
    const said = plain(page.textContent);
    expect(said).toContain(words);
    expect(said).not.toContain(copy.rows.length);
    expect(said).not.toContain(copy.rows.note);
    expect(headings()).toEqual([]);
  });

  it("tells one cut off by its length and what was said, with no list of answers nobody gave", async () => {
    await show({ ...NOBODY, result: "failed", seconds: 24, transcript: TURNS });
    const said = plain(page.textContent);
    expect(said).toContain("Answered, result not known");
    expect(said).toContain("24 sec");
    expect(headings()).toEqual([copy.transcript]);
  });

  it("gives the day of one made before midnight", async () => {
    await show(SPOKE, "2026-12-22T18:00:00.000Z");
    expect(plain(page.textContent)).toContain("Tue 22 Dec, 11:30 pm");
  });
});
