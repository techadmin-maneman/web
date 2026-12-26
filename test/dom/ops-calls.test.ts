// The AI calls a team reviews, as the console lists them (apps/ops/src/calls/). Every person and word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallListed, CallTab } from "../../apps/ops/src/calls/calls-api.ts";
import { CallsScreen } from "../../apps/ops/src/calls/CallsScreen.tsx";
import { calls as copy } from "../../apps/ops/src/content/calls.ts";
import { NO_NAME_OR_NUMBER } from "../../apps/ops/src/content/common.ts";
import type * as Signed from "../../apps/ops/src/lib/access.ts";
import { useCity } from "../../apps/ops/src/lib/city.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";

type Whoami = Extract<Awaited<ReturnType<typeof Signed.whoami>>, { ok: true }>["body"];
/** Who is signed in: the console asks once and keeps the answer, so each test gives its own. */
const signedIn = vi.hoisted((): { who: Whoami } => ({
  who: {
    ...{ signed_in_as: "neha.kapoor@team.test", sign_out: null, cities: ["Gurgaon", "Delhi"], every_city: true },
    staff: { enforced: true, listed: true, roles: [], may_call: [] },
  },
}));
vi.mock("../../apps/ops/src/lib/access.ts", async (real) => {
  const access = await real<typeof Signed>();
  return {
    ...access,
    whoami: () => Promise.resolve({ ok: true, body: signedIn.who }),
    useAccess: () => access.accessOf(signedIn.who.staff),
  };
});
const REVIEWS = "POST /api/calls/{call}/review";
const signIn = (may_call: string[], cities = ["Gurgaon", "Delhi"], every_city = true) => {
  signedIn.who = { ...signedIn.who, cities, every_city, staff: { ...signedIn.who.staff, may_call } };
};

const TODAY = "2026-12-23";
const listed = (changes: Partial<CallListed>): CallListed => ({
  ...{
    id: "c-1",
    person: "Rohan Bedi",
    mobile: null,
    kind: "Demo booking",
    standing: "low",
    rules: [],
    unscored: null,
  },
  line: { question: "Did it keep to Hinglish?", answer: "no" },
  ...{ score: 63, first_score: 63, at: "2026-12-23T05:45:00.000Z", seconds: 130, reviewed: null },
  ...changes,
});
const WAITING = [
  listed({ id: "c-0", person: "Kabir Anand", standing: "rule_broken", rules: ["Said a price"], score: 0 }),
  listed({}),
  listed({ id: "c-2", person: "Dev Malhotra", standing: "not_scored", unscored: "too_short", score: null, line: null }),
];
const REVIEWED = [
  listed({ standing: "fine", score: 75, reviewed: { by: "neha.kapoor@team.test", at: "2026-12-23T10:50:00.000Z" } }),
];

let page: HTMLDivElement;
let root: Root;
let asked: string[];
let calls: Record<CallTab, CallListed[]>;
let isDown: boolean;
/** How many wait beyond those given. */
let beyond: number;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T11:00:00Z`), toFake: ["Date"] });
  window.history.replaceState(null, "", "/calls");
  [asked, calls, isDown] = [[], { waiting: WAITING, reviewed: REVIEWED }, false];
  beyond = 0;
  signIn([REVIEWS]);
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => {
      const { pathname, searchParams } = new URL(url, "https://ops.maneman.test");
      if (pathname !== "/api/calls") return Promise.reject(new TypeError("offline"));
      asked.push(searchParams.toString());
      if (isDown) return Promise.reject(new TypeError("offline"));
      const own = calls[searchParams.get("tab") === "reviewed" ? "reviewed" : "waiting"];
      return Promise.resolve(Response.json({ waiting: calls.waiting.length + beyond, more: beyond > 0, calls: own }));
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

const settle = async () => {
  for (let turn = 0; turn < 4; turn += 1) await answered();
};
const open = async () => {
  act(() => {
    root.render(createElement(CallsScreen));
  });
  await settle();
};
/** Each row's cells, their spaces plain. */
const rows = (): string[][] =>
  [...page.querySelectorAll("tbody tr")].map((row) =>
    [...row.children].map((cell) => cell.textContent.replaceAll(/\s/g, " ")),
  );

it("says on a phone what a score was, and marks a low one, as the table does", async () => {
  vi.stubGlobal("matchMedia", () => ({
    ...{ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined },
  }));
  calls = { ...calls, waiting: [...WAITING, ...REVIEWED] };
  await open();
  const listed = [...page.querySelectorAll("li")];
  expect(listed.at(-1)?.textContent.replaceAll(/\s/g, " ")).toMatch(/75, was 63$/);
  const low = WAITING.filter(({ standing }) => standing === "low" || standing === "rule_broken");
  expect([...page.querySelectorAll("li strong")].map((each) => each.textContent)).toEqual(
    low.map(({ score }) => String(score)),
  );
});

describe("the calls to review", () => {
  it("lists those waiting with why, the score, when and how long, each a link to its own page", async () => {
    await open();
    expect(rows()).toEqual([
      ["Kabir Anand", "Said a price", "0, was 63", "Demo booking", "Today, 11:15 am", "2 min 10 sec"],
      ["Rohan Bedi", "Didn’t keep to Hinglish", "63", "Demo booking", "Today, 11:15 am", "2 min 10 sec"],
      ["Dev Malhotra", "Too short to score", copy.notScored, "Demo booking", "Today, 11:15 am", "2 min 10 sec"],
    ]);
    expect(page.querySelector("tbody a")?.getAttribute("href")).toBe("/calls/c-0");
  });

  it("names somebody whose name we do not have by their number, and one with neither in words", async () => {
    const nobody = { person: "", mobile: "+919810000062" };
    calls = { ...calls, waiting: [listed(nobody), listed({ ...nobody, id: "c-9", mobile: null })] };
    await open();
    const links = [...page.querySelectorAll("tbody a")].map((link) => link.textContent.replaceAll(/\s/g, " "));
    expect(links).toEqual(["+91 98100 00062", NO_NAME_OR_NUMBER.replaceAll(/\s/g, " ")]);
  });

  it("shows those reviewed with the score before and who, and keeps how many wait", async () => {
    await open();
    act(() => {
      [...page.querySelectorAll<HTMLElement>("[role=radio]")].at(1)?.click();
    });
    await settle();
    expect(rows()[0]?.slice(2, 3)).toEqual(["75, was 63"]);
    expect(rows()[0]?.at(-1)).toBe("Neha");
    expect(page.querySelector("[role=radio]")?.textContent).toBe("Waiting3");
    expect(asked).toEqual(["tab=waiting", "tab=reviewed"]);
  });

  interface Who {
    readonly may?: string[];
    readonly cities?: string[];
    readonly every?: boolean;
    readonly chosen?: string;
  }
  const [REVIEW, CHOOSE] = [" Review these to see the rest.", " Choose a city for older ones."];
  it.each<[string, Who, string, string]>([
    ["may review in every city", {}, REVIEW, CHOOSE],
    ["may only look", { may: [] }, "", CHOOSE],
    ["has a city chosen", { chosen: "Delhi" }, REVIEW, ""],
    ["has one city", { cities: ["Delhi"], every: false }, REVIEW, ""],
    ["has every city, where there is one", { cities: ["Delhi"] }, REVIEW, ""],
  ])("says where it stops, and the way on that is open to one who %s", async (_who, given, review, choose) => {
    signIn(given.may ?? [REVIEWS], given.cities, given.every);
    beyond = 43;
    const header = renderHook(useCity);
    await answered();
    act(() => {
      header.current().choose(given.chosen ?? null);
    });
    header.unmount();
    await open();
    const line = () => [...page.querySelectorAll("p")].at(-1)?.textContent.replaceAll(/\s/g, " ");
    expect(line()).toBe(`Showing the first 3 of 46.${review}`);
    act(() => {
      [...page.querySelectorAll<HTMLElement>("[role=radio]")].at(1)?.click();
    });
    await settle();
    expect(line()).toBe(`Showing the latest 1.${choose}`);
  });

  it("says so where none waits, and offers to try again where it could not be read", async () => {
    calls = { waiting: [], reviewed: [] };
    await open();
    expect(page.textContent).toContain(copy.none.waiting);
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    isDown = true;
    window.history.replaceState(null, "", "/calls?show=reviewed");
    await open();
    expect(page.querySelector("[role=alert]")).not.toBeNull();
    expect(page.textContent).not.toContain(copy.none.reviewed);
  });
});

describe("why a call lost points", () => {
  it.each([
    ["Did it ask for the booking?", "no", "Didn’t ask for the booking"],
    ["Were its facts right?", "partly", "Facts partly right"],
    ["Were its facts right?", "no", "Facts not right"],
    ["Did it ask for the booking?", "partly", "Did it ask for the booking? Partly"],
    ["क्या उसने दिन पूछा?", "no", "क्या उसने दिन पूछा? No"],
  ] as const)("is %s %s: %s", (question, answer, words) => {
    expect(copy.lostOn({ question, answer })).toBe(words);
  });

  it("says a call's length and day as they read", () => {
    expect([14, 60, 180.4, 130].map((seconds) => copy.length(seconds).replaceAll(/\s/g, " "))).toEqual([
      ...["14 sec", "1 min", "3 min", "2 min 10 sec"],
    ]);
    expect(copy.when("2026-12-22T19:00:00.000Z", TODAY)).toMatch(/^Today/);
    expect(copy.when("2026-12-22T18:00:00.000Z", TODAY)).toMatch(/^Yesterday/);
  });
});
