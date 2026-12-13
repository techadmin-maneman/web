// Growth · Cohorts in the console: the people who have not booked yet, by how far they got
// (apps/ops/src/cohorts/LeadGroups.tsx; ADR 0391), one cohort opened to its people, its invitation to book and those to
// call; and the PostHog cohorts beneath, only while one is marked. What its drawer shares with a PostHog cohort's is in
// ./ops-cohorts.test.ts. Every name and number is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CohortsScreen } from "../../apps/ops/src/cohorts/CohortsScreen.tsx";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { NO_NAME_OR_NUMBER } from "../../apps/ops/src/content/common.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { DISMISS, review, states } from "../../packages/ui/words.ts";
import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { LEAD_GROUPS } from "../../src/policy/lead-groups.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { leadGroups } from "./lead-groups-fixtures.ts";
import { answered } from "./render-hook.ts";

const RAVI = "11111111-1111-4111-8111-111111111111";
const NAMELESS = "22222222-2222-4222-8222-222222222222";
const GONE = "33333333-3333-4333-8333-333333333333";
// Sunday 6 December 2026, 3:30 pm in India; a time that morning, and one days before.
const NOW = new Date("2026-12-06T10:00:00.000Z");
const TODAY = "2026-12-06T05:16:00.000Z";
const BEFORE = "2026-12-03T08:00:00.000Z";

const GROUPS = leadGroups({
  times: { leads: 3, joined_today: 1, newest_at: TODAY },
  outside: { leads: 1, joined_today: 0, newest_at: BEFORE },
});

const PEOPLE = {
  leads: [
    {
      id: RAVI,
      name: "Ravi Kumar",
      mobile: "+919810000001",
      place: "Gurgaon",
      channel: "meta_ads",
      at: TODAY,
      reach: "whatsapp",
    },
    {
      id: NAMELESS,
      name: "",
      mobile: "+919810000002",
      place: "400050",
      channel: "whatsapp",
      at: BEFORE,
      reach: "call",
    },
    { id: GONE, name: "", mobile: null, place: null, channel: "direct", at: BEFORE, reach: "none" },
  ],
};

const CALLS = { calls: [{ id: NAMELESS, name: "", city: "400050", mobile: "+919810000002" }] };

let page: HTMLDivElement;
let root: Root;
let answers: Record<string, unknown>;
/** Each send asked for, as the console sent it. */
let sends: unknown[];
/** What holds back the PostHog cohorts' answer, where a test does. */
let held: Promise<unknown>;
/** And what holds back the list of those who have not booked. */
let leadsHeld: Promise<unknown>;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  forgetKept();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  openDialogsAsJsdomCan();
  answers = {
    "/api/lead-groups": GROUPS,
    "/api/lead-groups/times": PEOPLE,
    "/api/lead-groups/outside": PEOPLE,
    "/api/lead-groups/look": { leads: [] },
    "/api/lead-groups/times/calls": CALLS,
    "/api/cohorts": { cohorts: [] },
  };
  sends = [];
  held = Promise.resolve();
  leadsHeld = Promise.resolve();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", async (url: string, init: RequestInit) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (pathname === "/api/lead-groups/times/sends") {
        const asked = JSON.parse(typeof init.body === "string" ? init.body : "{}") as { confirm: boolean };
        sends.push(asked);
        return Response.json({ members: 3, sending: 1, to_call: 1, had_it: 0, sent: asked.confirm });
      }
      if (pathname === "/api/cohorts") await held;
      if (pathname === "/api/lead-groups") await leadsHeld;
      const answer = answers[pathname];
      if (answer !== undefined) return Response.json(answer);
      return Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const drawer = () => document.querySelector("dialog");
const buttonIn = (where: ParentNode | null, words: string) =>
  [...(where?.querySelectorAll("button") ?? [])].find((button) => button.textContent.includes(words));

async function press(button: HTMLElement | undefined | null) {
  await act(async () => {
    button?.click();
    await answered();
  });
}

async function show() {
  act(() => {
    root.render(createElement(CohortsScreen));
  });
  await answered();
}

/** The page, with a cohort, "Saw the times, picked none" unless another is named, open beside it. */
async function openGroup(name = "Saw the times, picked none") {
  await show();
  await press(page.querySelector<HTMLButtonElement>(`button[aria-label="${copy.open(name)}"]`));
}

async function type(input: HTMLInputElement | null | undefined, value: string) {
  await act(async () => {
    if (input) Reflect.set(HTMLInputElement.prototype, "value", value, input);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
    await answered();
  });
}

const cellsOf = (where: ParentNode | null) =>
  [...(where?.querySelectorAll("tbody tr") ?? [])].map((row) =>
    [...row.querySelectorAll("th, td")].map((cell) => cell.textContent),
  );
const namesIn = (where: ParentNode | null) =>
  [...(where?.querySelectorAll("tbody th a") ?? [])].map((name) => name.textContent);

describe("the people who have not booked yet", () => {
  it("lists all seven cohorts in order, with how many are in each and when the newest came", async () => {
    await show();
    const rows = cellsOf(page);
    expect(rows.map(([name]) => name)).toEqual(LEAD_GROUPS.map((group) => group.name));
    expect(rows[0]).toEqual(["Saw the times, picked none", "3", "1", "10:46 am"]);
    expect(rows[3]).toEqual(["Outside our area", "1", "0", "3 Dec"]);
    expect(rows[4]).toEqual(["Tried a look", "0", "0", expect.stringContaining("—")]);
  });

  it("says when it cannot be read, and is read again on asking", async () => {
    Reflect.deleteProperty(answers, "/api/lead-groups");
    await show();
    expect(page.textContent).toContain(states.failed);

    answers["/api/lead-groups"] = GROUPS;
    await press(buttonIn(page, states.retry));
    expect(cellsOf(page)).toHaveLength(7);
  });

  it("opens one to its people, each with their place, source, time and how they are reached", async () => {
    await openGroup();
    const { reach } = copy.members;
    expect(cellsOf(drawer())).toEqual([
      ["Ravi KumarGurgaon", "Meta Ads", "10:46 am", reach.whatsapp],
      ["+91 98100 00002400050", "WhatsApp", "3 Dec", reach.call],
      [NO_NAME_OR_NUMBER, "Direct", "3 Dec", reach.none],
    ]);
    expect(namesIn(drawer())).toEqual(["Ravi Kumar", "+91 98100 00002", NO_NAME_OR_NUMBER]);
  });

  it("finds someone by their name or their number", async () => {
    await openGroup();
    const search = drawer()?.querySelector<HTMLInputElement>('input[type="search"]');
    await type(search, "ravi");
    expect(namesIn(drawer())).toEqual(["Ravi Kumar"]);
    for (const typed of ["00002", "9810000002", "+919810000002", "+91 98100 00002"]) {
      await type(search, typed);
      expect(namesIn(drawer())).toEqual(["+91 98100 00002"]);
    }
  });

  it("offers no message and no call list where no one is in it", async () => {
    await openGroup("Tried a look");
    expect(drawer()?.textContent).toContain(copy.leads.none);
    expect(buttonIn(drawer(), copy.send.open)).toBeUndefined();
    expect(buttonIn(drawer(), copy.calls.open)).toBeUndefined();
  });

  it("offers those outside our area no message to book, only the call list", async () => {
    await openGroup("Outside our area");
    expect(namesIn(drawer())).toHaveLength(3);
    expect(buttonIn(drawer(), copy.send.open)).toBeUndefined();
    expect(buttonIn(drawer(), copy.calls.open)).toBeDefined();
  });
});

describe("their WhatsApp message", () => {
  it("is the invitation to book, with nothing to choose, and goes once confirmed", async () => {
    await openGroup();
    await press(buttonIn(drawer(), copy.send.open));
    expect(drawer()?.textContent).toContain("Hi {first name}, still thinking it over?");
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 3, 1));
    expect(drawer()?.querySelector('input[type="radio"]')).toBeNull();
    expect(drawer()?.querySelector("fieldset")).toBeNull();
    expect(sends).toEqual([{ template: "cohort_consultation_v1", confirm: false }]);

    await press(buttonIn(drawer(), review.send));
    expect(sends.at(-1)).toEqual({ template: "cohort_consultation_v1", confirm: true });
    expect(drawer()?.textContent).toContain(copy.send.done(1));
    expect(namesIn(drawer())).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.send.open));
  });
});

describe("their call list", () => {
  it("gives each with their number and where they are, the number standing in for a name not given", async () => {
    await openGroup();
    await press(buttonIn(drawer(), copy.calls.open));
    expect([...(drawer()?.querySelectorAll("thead th") ?? [])].map((head) => head.textContent)).toEqual([
      copy.leads.calls.name,
      copy.leads.calls.mobile,
      copy.leads.calls.city,
    ]);
    expect(cellsOf(drawer())).toEqual([["+91 98100 00002", "+91 98100 00002", "400050"]]);
    expect(drawer()?.querySelector('a[href="tel:+919810000002"]')?.getAttribute("aria-label")).toBe(
      keptWhole("Call +91 98100 00002"),
    );
    expect(drawer()?.textContent).toContain(copy.leads.rule);

    await press(buttonIn(drawer(), DISMISS.back));
    expect(namesIn(drawer())).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.calls.open));
  });

  it.each([
    "9810000001",
    "+919810000001",
    "+91 98100 00001",
    "+91 9810000001",
    "+91-98100-00001",
    "09810000001",
    "098100 00001",
    "98100-00001",
    "00001",
  ])("finds someone by the number beside their name, typed %s", async (typed) => {
    answers["/api/lead-groups/times/calls"] = {
      calls: [...CALLS.calls, { id: RAVI, name: "Ravi Kumar", city: "Gurgaon", mobile: "+919810000001" }],
    };
    await openGroup();
    await press(buttonIn(drawer(), copy.calls.open));
    await type(drawer()?.querySelector<HTMLInputElement>('input[type="search"]'), typed);
    expect(namesIn(drawer())).toEqual(["Ravi Kumar"]);
  });
});

describe("the PostHog cohorts beneath", () => {
  const titles = () => [...page.querySelectorAll("h2")].map((title) => title.textContent);

  it("are not drawn while none is marked for the console, nor while they are read", async () => {
    const { promise, resolve: release } = Promise.withResolvers<undefined>();
    held = promise;
    await show();
    expect(titles()).toEqual([copy.leads.title]);
    release(undefined);
    await answered();
    expect(titles()).toEqual([copy.leads.title]);
  });

  it("wait for the list above them, whose rows would move them, and for it again after it fails", async () => {
    const marked = { id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: null, members: 3 };
    answers["/api/cohorts"] = { cohorts: [{ ...marked, joined_today: 1 }] };
    const hold = () => {
      const { promise, resolve: release } = Promise.withResolvers<undefined>();
      leadsHeld = promise;
      return async () => {
        release(undefined);
        await answered();
      };
    };
    Reflect.deleteProperty(answers, "/api/lead-groups");
    const refuse = hold();
    await show();
    expect(titles()).toEqual([copy.leads.title]);
    await refuse();
    expect(titles()).toEqual([copy.leads.title, copy.title]);

    answers["/api/lead-groups"] = GROUPS;
    const answer = hold();
    await press(buttonIn(page, states.retry));
    expect(titles()).toEqual([copy.leads.title]);
    await answer();
    expect(titles()).toEqual([copy.leads.title, copy.title]);
    expect(page.textContent).toContain("Booked, never paid");
  });

  it("say when they cannot be read, and stay while they are read again", async () => {
    Reflect.deleteProperty(answers, "/api/cohorts");
    await show();
    expect(titles()).toEqual([copy.leads.title, copy.title]);
    expect(page.textContent).toContain(states.failed);

    const { promise, resolve: release } = Promise.withResolvers<undefined>();
    held = promise;
    answers["/api/cohorts"] = {
      cohorts: [
        { id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: null, members: 3, joined_today: 1 },
      ],
    };
    await press(buttonIn(page, states.retry));
    expect(titles()).toEqual([copy.leads.title, copy.title]);
    release(undefined);
    await answered();
    expect(page.textContent).toContain("Booked, never paid");
  });
});
