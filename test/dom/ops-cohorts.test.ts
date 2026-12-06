// Growth · Cohorts in the console (apps/ops/src/cohorts/; ADR 0366): the cohorts marked for the console with their
// clients, one opened to its members and how each is reached; and a client's use of the site and the app, on their page
// (apps/ops/src/clients/SiteUse.tsx) and beside their chat (apps/ops/src/care/ClientPanel.tsx). Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientUse } from "../../apps/ops/src/care/ClientPanel.tsx";
import { CohortsScreen } from "../../apps/ops/src/cohorts/CohortsScreen.tsx";
import { SiteUse, whenOf } from "../../apps/ops/src/clients/SiteUse.tsx";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { siteUse } from "../../apps/ops/src/content/site-use.ts";
import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { answered } from "./render-hook.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { contractChecked } from "./contract-fetch.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const THIRD = "33333333-3333-4333-8333-333333333333";
const SYNCED = "2026-12-06T08:41:00.000Z";

const COHORTS = {
  cohorts: [
    { id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: SYNCED, members: 3, joined_today: 1 },
    { id: 42, name: "Paid, never fitted", posthog_count: 0, synced_at: null, members: 0, joined_today: 0 },
  ],
};

const MEMBERS = {
  cohort: { id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: SYNCED },
  members: [
    { id: CLIENT, name: "Asha Rao", city: "Gurgaon", stage: "lead", joined_at: SYNCED, reach: "whatsapp" },
    { id: OTHER, name: "Ravi Kumar", city: null, stage: "consulted", joined_at: SYNCED, reach: "call" },
    { id: THIRD, name: "Meera Shah", city: "Pune", stage: "lead", joined_at: SYNCED, reach: "none" },
  ],
};

const RECORDING = "https://eu.posthog.com/project/384810/replay/0193a7f0-0000-7000-8000-000000000001";
const PERSON = "https://eu.posthog.com/project/384810/person/0123456789abcdef0123456789abcdef";
const PINCODE_AT = "2026-12-06T04:45:00.000Z";

const USAGE = {
  measured: true,
  cohorts: [
    { id: 41, name: "Booked, never paid", joined_at: SYNCED },
    { id: 43, name: "Opened the app, never booked", joined_at: SYNCED },
  ],
  actions: [
    { name: "Entered a pincode", at: PINCODE_AT, recording_url: RECORDING },
    { name: "Opened a city page", at: "2026-12-06T04:44:00.000Z", recording_url: null },
  ],
  person_url: PERSON,
};

const links = () => [...page.querySelectorAll("a")].map((link) => [link.textContent, link.href, link.target]);

let page: HTMLDivElement;
let root: Root;
let answers: Record<string, unknown>;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // Sunday 6 December 2026, 3:30 pm in India.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T10:00:00.000Z") });
  openDialogsAsJsdomCan();
  answers = {
    "/api/cohorts": COHORTS,
    "/api/cohorts/41": MEMBERS,
    [`/api/clients/${CLIENT}/usage`]: USAGE,
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      const answer = answers[pathname];
      if (answer !== undefined) return Promise.resolve(Response.json(answer));
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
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

async function show(element: ReturnType<typeof createElement>) {
  act(() => {
    root.render(element);
  });
  await answered();
}

describe("the Cohorts page", () => {
  it("lists each cohort with its clients, and opens one to its members and how each is reached", async () => {
    await show(createElement(CohortsScreen));
    const rows = [...page.querySelectorAll("tbody tr")].map((each) => each.textContent);
    expect(rows).toEqual([
      expect.stringContaining("Booked, never paid"),
      expect.stringContaining("Paid, never fitted"),
    ]);
    expect(rows[0]).toContain("14");

    await act(async () => {
      page.querySelector<HTMLButtonElement>(`button[aria-label="${copy.open("Booked, never paid")}"]`)?.click();
      await answered();
    });

    const reached = [...(document.querySelector("dialog")?.querySelectorAll("tbody tr") ?? [])].map((row) => [
      row.querySelector("th")?.textContent,
      row.lastElementChild?.textContent,
    ]);
    expect(reached).toEqual([
      ["Asha Rao", copy.members.reach.whatsapp],
      ["Ravi Kumar", copy.members.reach.call],
      ["Meera Shah", copy.members.reach.none],
    ]);
  });

  it("scrolls a cohort's members sideways in its drawer, the scroll named by the cohort", async () => {
    await show(createElement(CohortsScreen));
    await act(async () => {
      page.querySelector<HTMLButtonElement>(`button[aria-label="${copy.open("Booked, never paid")}"]`)?.click();
      await answered();
    });

    const scroll = document.querySelector("dialog table")?.parentElement;
    expect(scroll?.getAttribute("role")).toBe("group");
    expect(scroll?.tabIndex).toBe(0);
    const name = document.getElementById(scroll?.getAttribute("aria-labelledby") ?? "");
    expect(name?.tagName).toBe("H2");
    expect(name?.textContent).toBe("Booked, never paid");
  });

  it("gives today's update by its time, and none for a cohort the sync has yet to read", async () => {
    await show(createElement(CohortsScreen));
    const updated = [...page.querySelectorAll("tbody tr")].map((row) => row.lastElementChild?.textContent);
    expect(updated).toEqual(["2:11 pm", expect.stringContaining("—")]);
  });

  it("says there is none yet, and how Growth bring one in", async () => {
    answers["/api/cohorts"] = { cohorts: [] };
    await show(createElement(CohortsScreen));
    expect(page.textContent).toContain(copy.none);
    expect(page.textContent).toContain(copy.noneHow);
  });
});

describe("a client's use of the site and the app, on their page", () => {
  it("gives their cohorts one to a line, and each newest action by name and time", async () => {
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(page.textContent).toContain("Booked, never paid\nOpened the app, never booked");
    expect(page.textContent).toContain(`Entered a pincode${whenOf(PINCODE_AT)}`);
    // Drawn, the day keeps its figure and the time its am.
    expect(whenOf(PINCODE_AT)).toBe(keptWhole("6 Dec, 10:15 am"));
  });

  it("opens each recording, told apart by its action and time, and their PostHog page, beside the console", async () => {
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(links()).toEqual([
      [`${siteUse.recording}${siteUse.recordingOf("Entered a pincode", "6 Dec, 10:15 am")}`, RECORDING, "_blank"],
      [siteUse.posthog, PERSON, "_blank"],
    ]);
  });

  it("ends a row with no recording at its time, in line with the values above it", async () => {
    await show(createElement(SiteUse, { clientId: CLIENT }));
    // The value is the span the row's words name by its id; what follows it is the row's end.
    const timeOf = (at: string) =>
      [...page.querySelectorAll("span[id]")].find((span) => span.textContent === whenOf(at));
    expect(timeOf(PINCODE_AT)?.nextElementSibling?.querySelector("a")?.href).toBe(RECORDING);
    expect(timeOf("2026-12-06T04:44:00.000Z")?.nextElementSibling).toBeNull();
  });

  it("says None while they have done nothing named yet", async () => {
    answers[`/api/clients/${CLIENT}/usage`] = { ...USAGE, cohorts: [], actions: [] };
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(page.textContent).toContain(`${siteUse.cohorts}${siteUse.none}${siteUse.latest}${siteUse.none}`);
  });

  it("shows nothing of a client who turned measurement off", async () => {
    answers[`/api/clients/${CLIENT}/usage`] = { measured: false, cohorts: [], actions: [], person_url: null };
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(page.textContent).toContain(siteUse.notMeasured);
    expect(page.querySelector("a")).toBeNull();
  });

  it("says when PostHog cannot be read, still gives their cohorts, and reads it again on asking", async () => {
    answers[`/api/clients/${CLIENT}/usage`] = { ...USAGE, actions: null };
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(page.textContent).toContain(siteUse.unread);
    expect(page.textContent).toContain("Booked, never paid");

    answers[`/api/clients/${CLIENT}/usage`] = USAGE;
    await act(async () => {
      [...page.querySelectorAll("button")].find((button) => button.textContent === "Try again")?.click();
      await answered();
    });
    expect(page.textContent).not.toContain(siteUse.unread);
    expect(page.textContent).toContain("Entered a pincode");
  });
});

describe("a client's use beside their chat", () => {
  it("gives their cohorts and newest action, its recording and their PostHog page", async () => {
    await show(createElement(ClientUse, { personId: CLIENT }));
    expect(page.textContent).toContain("Booked, never paid\nOpened the app, never booked");
    expect(page.textContent).toContain(siteUse.action("Entered a pincode", "6 Dec, 10:15 am"));
    expect(links().map(([, href]) => href)).toEqual([RECORDING, PERSON]);
  });

  it("says when PostHog cannot be read, with no recording to open", async () => {
    answers[`/api/clients/${CLIENT}/usage`] = { ...USAGE, actions: null };
    await show(createElement(ClientUse, { personId: CLIENT }));
    expect(page.textContent).toContain(siteUse.unread);
    expect(links().map(([, href]) => href)).toEqual([PERSON]);
  });

  it("shows nothing of a client who turned measurement off", async () => {
    answers[`/api/clients/${CLIENT}/usage`] = { measured: false, cohorts: [], actions: [], person_url: null };
    await show(createElement(ClientUse, { personId: CLIENT }));
    expect(page.textContent).toBe("");
  });
});
