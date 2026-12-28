// A made-up call and those listed beside it, who is signed in, and the page's buttons and boxes found by their words, for
// the tests of one call's page (./ops-call.test.ts). Every person and word is made up.

import { act } from "react";
import { vi } from "vitest";
import type { Call, CallListed, Verdict } from "../../apps/ops/src/calls/calls-api.ts";
import { calls } from "../../apps/ops/src/content/calls.ts";
import { scoreOf } from "../../src/policy/call-scores.ts";

export const [NEHA, ARJUN, KABIR] = ["neha.kapoor@team.test", "arjun.rao@team.test", "kabir.sethi@team.test"];
export const NOW = "2026-12-23T11:02:00.000Z";
const line = (key: string, question: string, answer: "yes" | "partly" | "no" | "not_known", why: string | null) => ({
  ...{ key, question, answer, first: answer, why, change: null },
});

export const CALL: Call = {
  ...{ id: "c-1", person: "Rohan Bedi", mobile: null, kind: "Demo booking", kind_id: "demo_booking" },
  ...{ team: "growth", result: "done", standing: "low", rules: [], unscored: null, low_below: 70, voice: "asha" },
  ...{ score: 63, first_score: 63, at: "2026-12-23T05:45:00.000Z", seconds: 130, reviewed: null },
  ...{ reviews: 0, mine: true, notes: [], last: null, to_us: null },
  line: { question: "Did it keep to Hinglish?", answer: "no" },
  turns: [
    { who: "assistant", said: "Is this a good time to talk?" },
    { who: "person", said: "Haan, bolo." },
  ],
  found: [
    { name: "Wants a demo", type: "yes_no", answer: true },
    { name: "Day they want", type: "day", answer: "2026-12-27" },
    { name: "Time they want", type: "time", answer: null },
  ],
  lines: [
    line("facts", "Were its facts right?", "yes", null),
    line("asked", "Did it ask for the booking?", "partly", "It offered Saturday, and let it go."),
    line("natural", "Did it sound natural?", "yes", null),
    line("hinglish", "Did it keep to Hinglish?", "no", "It stayed in English."),
    line("understood", "Did it understand them?", "not_known", null),
  ],
  never: [
    { rule: "Said a price", broken: false, first: false, why: null, change: null },
    { rule: "Claimed a cure", broken: false, first: false, why: null, change: null },
  ],
};

/** Neha is signed in, and may do anything. */
export const WHOAMI = {
  ...{ signed_in_as: NEHA, sign_out: null, cities: ["Gurgaon"], every_city: true },
  staff: { enforced: false, listed: true, roles: [], may_call: [] },
};

export const ASKED = "Did it ask for the booking?";

export const refused = (code: string, status: number, fields?: string[]) =>
  Response.json({ error: { code, request_id: "r-1", ...(fields === undefined ? {} : { fields }) } }, { status });

export const listed = (id: string): CallListed => {
  const { person, mobile, kind, standing, rules, unscored, score, first_score, at, seconds, reviewed } = CALL;
  return {
    ...{ id, person, mobile, kind, standing, rules, unscored, score, first_score, at, seconds, reviewed },
    line: CALL.line,
  };
};

/** Lets every answer come, and then the page read itself again as it does soon after a write. */
export const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
  }
};

export const plain = (words: string | null | undefined) => (words ?? "").replaceAll(/\s+/g, " ").trim();
export const top = (): Element => [...document.querySelectorAll("dialog")].at(-1) ?? document.body;
export const button = (name: string) =>
  [...top().querySelectorAll("button")].find(
    (each) => plain(each.getAttribute("aria-label") ?? each.textContent) === name,
  );
export const press = async (name: string) => {
  const found = button(name);
  if (found === undefined) throw new Error(`no button called ${name}`);
  act(() => {
    found.click();
  });
  await settle();
};
export const choose = (name: string, nth = 0) => {
  const radio = [...top().querySelectorAll("label")].filter((each) => plain(each.textContent) === name)[nth];
  act(() => {
    radio?.querySelector("input")?.click();
  });
};
export const type = (words: string, nth = 0) => {
  const box = top().querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([type=radio])")[nth];
  if (box === undefined) throw new Error("no box to type in");
  const { prototype } = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(box, words);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
export const alertSaid = () => plain(document.querySelector("[role=alert]")?.textContent);

/** A call reviewed as the API does it: a row of its own, the score worked out again, the first never written over. */
export function reviewed(call: Call, verdict: Verdict, by: string): Call {
  const why = "said" in verdict && verdict.said !== "" ? (verdict.said ?? null) : null;
  const change = { nth: call.reviews + 1, by, at: new Date().toISOString(), said: why };
  const lines = call.lines.map((each) =>
    verdict.what === "line" && each.key === verdict.line ? { ...each, answer: verdict.answer, change } : each,
  );
  const never = call.never.map((rule, nth) =>
    verdict.what === "rules" && rule.broken !== verdict.broken.includes(nth)
      ? { ...rule, broken: !rule.broken, change }
      : rule,
  );
  const isBroken = never.some(({ broken }) => broken);
  const score = scoreOf(
    lines.map(({ answer }) => answer),
    isBroken,
  );
  const judged = score !== null && score < 70 ? ("low" as const) : ("fine" as const);
  return {
    ...{ ...call, lines, never, score, reviews: call.reviews + 1, reviewed: { by, at: change.at } },
    standing: isBroken ? "rule_broken" : judged,
    rules: never.filter(({ broken }) => broken).map(({ rule }) => rule),
    last: { what: verdict.what, by, at: change.at },
  };
}

type Part = Call["lines"][number] | Call["never"][number];
/** What a line or a rule is called, and how it stands, as the page says them. */
export const nameIn = (part: Part) => ("answer" in part ? part.question : part.rule);
export const wordsOf = (part: Part) => {
  const { answers, broken, notBroken } = calls.page;
  if ("answer" in part) return answers[part.answer];
  return part.broken ? broken : notBroken;
};

/** Each answer and rule as the page shows it, behind any drawer: a rule it does not name was not broken. */
export function drawnOn(page: Element): Map<string, string> {
  const at = page.querySelector("#call-score")?.closest("section");
  const wordsIn = (each: Element | null | undefined) => plain(each?.textContent);
  const titles = [...(at?.querySelectorAll("h3") ?? [])].filter((each) => each.closest("dialog") === null);
  const rows = [...(at?.querySelectorAll("details span") ?? [])];
  const titled = (name: string) => titles.find((title) => wordsIn(title) === name);
  const { broken, notBroken, rule: brokenRule } = calls.page;
  return new Map([
    ...CALL.lines.map(({ question }) => {
      const lost = titled(question)?.parentElement?.querySelector("p > span");
      return [question, wordsIn(lost ?? rows.find((row) => wordsIn(row) === question)?.nextElementSibling)] as const;
    }),
    ...CALL.never.map(({ rule }) => [rule, titled(brokenRule(rule)) === undefined ? notBroken : broken] as const),
  ]);
}
