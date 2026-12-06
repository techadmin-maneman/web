// Growth · Cohorts in the console (apps/ops/src/cohorts/; docs/posthog/DESIGN.md): the cohorts marked for the console
// with their clients, one opened to its members, each to be sent WhatsApp or called; and a client's use of the site
// and the app on their page (apps/ops/src/clients/SiteUse.tsx). Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CohortsScreen } from "../../apps/ops/src/cohorts/CohortsScreen.tsx";
import { SiteUse } from "../../apps/ops/src/clients/SiteUse.tsx";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { siteUse } from "../../apps/ops/src/content/site-use.ts";
import { answered } from "./render-hook.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { contractChecked } from "./contract-fetch.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const SYNCED = "2026-12-06T08:41:00.000Z";

const COHORTS = {
  cohorts: [{ id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: SYNCED, members: 2, joined_today: 1 }],
};

const MEMBERS = {
  cohort: { id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: SYNCED },
  members: [
    { id: CLIENT, name: "Asha Rao", city: "Gurgaon", stage: "lead", joined_at: SYNCED, reach: "whatsapp" },
    { id: OTHER, name: "Ravi Kumar", city: null, stage: "consulted", joined_at: SYNCED, reach: "call" },
  ],
};

const RECORDING = "https://eu.posthog.com/project/384810/replay/0193a7f0-0000-7000-8000-000000000001";
const PERSON = "https://eu.posthog.com/project/384810/person/0123456789abcdef0123456789abcdef";

let page: HTMLDivElement;
let root: Root;
let answers: Record<string, unknown>;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  answers = {
    "/api/cohorts": COHORTS,
    "/api/cohorts/41": MEMBERS,
    [`/api/clients/${CLIENT}/usage`]: {
      measured: true,
      cohorts: [{ id: 41, name: "Booked, never paid", joined_at: SYNCED }],
      actions: [
        { name: "Entered a pincode", at: "2026-12-06T04:45:00.000Z", recording_url: RECORDING },
        { name: "Opened a city page", at: "2026-12-06T04:44:00.000Z", recording_url: null },
      ],
      person_url: PERSON,
    },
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
});

async function show(element: ReturnType<typeof createElement>) {
  act(() => {
    root.render(element);
  });
  await answered();
}

describe("the Cohorts page", () => {
  it("lists each cohort with its clients, and opens one to its members, each to be sent WhatsApp or called", async () => {
    await show(createElement(CohortsScreen));
    const row = [...page.querySelectorAll("tbody tr")].map((each) => each.textContent);
    expect(row).toEqual([expect.stringContaining("Booked, never paid")]);
    expect(row[0]).toContain("14");

    await act(async () => {
      page.querySelector<HTMLButtonElement>(`button[aria-label="${copy.open("Booked, never paid")}"]`)?.click();
      await answered();
    });

    const drawer = document.querySelector("dialog")?.textContent ?? "";
    expect(drawer).toContain(`Asha Rao`);
    expect(drawer).toContain(copy.members.reach.whatsapp);
    expect(drawer).toContain("Ravi Kumar");
    expect(drawer).toContain(copy.members.reach.call);
  });

  it("says how a cohort is shown here while there is none", async () => {
    answers["/api/cohorts"] = { cohorts: [] };
    await show(createElement(CohortsScreen));
    expect(page.textContent).toContain(copy.none);
  });
});

describe("a client's use of the site and the app", () => {
  it("gives their cohorts and newest actions, each recording and their PostHog page opening beside the console", async () => {
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(page.textContent).toContain("Booked, never paid");
    expect(page.textContent).toContain("Entered a pincode");
    expect(page.textContent).toContain("Opened a city page");

    const recording = page.querySelector<HTMLAnchorElement>(
      `a[aria-label="${siteUse.recordingOf("Entered a pincode")}"]`,
    );
    expect(recording?.href).toBe(RECORDING);
    expect(recording?.target).toBe("_blank");
    const posthog = [...page.querySelectorAll("a")].find((link) => link.textContent === siteUse.posthog);
    expect(posthog?.href).toBe(PERSON);
  });

  it("shows nothing of a client who turned measurement off", async () => {
    answers[`/api/clients/${CLIENT}/usage`] = { measured: false, cohorts: [], actions: [], person_url: null };
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(page.textContent).toContain(siteUse.notMeasured);
    expect(page.querySelector("a")).toBeNull();
  });

  it("says when PostHog cannot be read, and still gives their cohorts", async () => {
    answers[`/api/clients/${CLIENT}/usage`] = {
      measured: true,
      cohorts: [],
      actions: null,
      person_url: PERSON,
    };
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(page.textContent).toContain(siteUse.unread);
    expect(page.textContent).toContain(siteUse.none);
  });
});
