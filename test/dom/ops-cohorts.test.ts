// Growth · Cohorts in the console (apps/ops/src/cohorts/; ADR 0366): the cohorts marked for the console with their
// clients, one opened to its members and how each is reached, a WhatsApp message to them and the list of those to call
// (ADR 0367); and a client's use of the site and the app, on their page (apps/ops/src/clients/SiteUse.tsx) and beside
// their chat (apps/ops/src/care/ClientPanel.tsx). The people who have not booked yet, above them on the page, are in
// ./ops-lead-groups.test.ts. Every name and number is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TemplateName } from "../../src/config/message-templates.ts";
import { ClientUse } from "../../apps/ops/src/care/ClientPanel.tsx";
import { CohortsScreen } from "../../apps/ops/src/cohorts/CohortsScreen.tsx";
import { SiteUse, whenOf } from "../../apps/ops/src/clients/SiteUse.tsx";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { siteUse } from "../../apps/ops/src/content/site-use.ts";
import { CLOSE, DISMISS, review, states } from "../../packages/ui/words.ts";
import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { answered } from "./render-hook.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { contractChecked } from "./contract-fetch.ts";
import { leadGroups } from "./lead-groups-fixtures.ts";

// As once WhatsApp has approved every next version, when the send's words are no longer the template it is asked for by.
vi.mock("../../src/config/template-versions.ts", async (original) => {
  const versions = await original<typeof import("../../src/config/template-versions.ts")>();
  return { ...versions, inForce: (name: TemplateName) => versions.inForce(name, new Set()) };
});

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

const CALLS = { calls: [{ id: OTHER, name: "Ravi Kumar", city: null, mobile: "+919810000002" }] };

/** What a send would do, or did: Asha takes it, and had the app's message lately; Ravi is to call. */
const reachOf = (template: string, confirm: boolean) => ({
  members: 3,
  sending: template === "cohort_app_v1" ? 0 : 1,
  to_call: 1,
  had_it: template === "cohort_app_v1" ? 1 : 0,
  sent: confirm,
});

let page: HTMLDivElement;
let root: Root;
let answers: Record<string, unknown>;
/** Each send asked for, as the console sent it. */
let sends: { template: string; confirm: boolean }[];
/** The send's answer, where a test makes the API refuse it: every ask of it, or only its confirm. */
let refusing: string | null;
let refusingConfirm: string | null;
/** What a preview gets in place of an answer, where a test has it fail. */
let failing: (() => Promise<Response>) | null;
/** What every send's answer waits for, where a test holds it back. */
let held: Promise<unknown>;
/** The reach every ask gives, where a test sets it. */
let reach: { sending: number; to_call: number; had_it: number } | null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // Sunday 6 December 2026, 3:30 pm in India.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T10:00:00.000Z") });
  openDialogsAsJsdomCan();
  answers = {
    "/api/lead-groups": leadGroups(),
    "/api/cohorts": COHORTS,
    "/api/cohorts/41": MEMBERS,
    "/api/cohorts/41/calls": CALLS,
    [`/api/clients/${CLIENT}/usage`]: USAGE,
  };
  sends = [];
  refusing = null;
  refusingConfirm = null;
  failing = null;
  held = Promise.resolve();
  reach = null;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init: RequestInit) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (pathname === "/api/cohorts/41/sends") {
        const asked = JSON.parse(typeof init.body === "string" ? init.body : "{}") as {
          template: string;
          confirm: boolean;
        };
        sends.push(asked);
        if (failing !== null && !asked.confirm) return failing();
        const refusal = refusing ?? (asked.confirm ? refusingConfirm : null);
        return held.then(() =>
          refusal === null
            ? Response.json({ ...reachOf(asked.template, asked.confirm), ...reach })
            : Response.json({ error: { code: refusal, request_id: "r-2" } }, { status: 409 }),
        );
      }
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

/** The rows of the PostHog cohorts, beneath the people who have not booked yet. */
const listed = () => [...page.querySelectorAll('[aria-labelledby="cohorts"] tbody tr')];
const drawer = () => document.querySelector("dialog");
const buttonIn = (where: ParentNode | null, words: string) =>
  [...(where?.querySelectorAll("button") ?? [])].find((button) => button.textContent.includes(words));

async function press(button: HTMLElement | undefined | null) {
  await act(async () => {
    button?.click();
    await answered();
  });
}

/** The Cohorts page, with a cohort, "Booked, never paid" unless another is named, open beside it. */
async function openCohort(name = "Booked, never paid") {
  await show(createElement(CohortsScreen));
  await press(page.querySelector<HTMLButtonElement>(`button[aria-label="${copy.open(name)}"]`));
}

/** The send's answers, held back until `go` is called. */
function holdAnswers(): { go: () => Promise<void> } {
  const { promise, resolve: release } = Promise.withResolvers<undefined>();
  held = promise;
  return {
    go: async () => {
      release(undefined);
      await answered();
    },
  };
}

/** Escape, as the browser gives it an open dialog. */
async function pressEscape() {
  await act(async () => {
    drawer()?.dispatchEvent(new Event("cancel", { cancelable: true }));
    await answered();
  });
}

async function type(input: HTMLInputElement | null | undefined, value: string) {
  await act(async () => {
    if (input) Reflect.set(HTMLInputElement.prototype, "value", value, input);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
    await answered();
  });
}

const namesIn = (where: ParentNode | null) =>
  [...(where?.querySelectorAll("tbody th") ?? [])].map((name) => (name.querySelector("a") ?? name).textContent);

describe("the Cohorts page", () => {
  it("lists each cohort with its clients, and opens one to its members and how each is reached", async () => {
    await show(createElement(CohortsScreen));
    const rows = listed().map((each) => each.textContent);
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
      row.querySelector("th a")?.textContent,
      row.querySelector("th a + span")?.textContent,
      row.lastElementChild?.textContent,
    ]);
    expect(reached).toEqual([
      ["Asha Rao", "Gurgaon", copy.members.reach.whatsapp],
      ["Ravi Kumar", undefined, copy.members.reach.call],
      ["Meera Shah", "Pune", copy.members.reach.none],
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
    const updated = listed().map((row) => row.lastElementChild?.textContent);
    expect(updated).toEqual(["2:11 pm", expect.stringContaining("—")]);
  });
});

describe("a cohort's drawer", () => {
  it("offers no message and no call list where no one is in it", async () => {
    answers["/api/cohorts/42"] = {
      cohort: { id: 42, name: "Paid, never fitted", posthog_count: 0, synced_at: null },
      members: [],
    };
    await openCohort("Paid, never fitted");

    expect(drawer()?.textContent).toContain(copy.members.none);
    expect(buttonIn(drawer(), copy.send.open)).toBeUndefined();
    expect(buttonIn(drawer(), copy.calls.open)).toBeUndefined();
  });

  it("keeps the members as they were searched, through the message and the call list and back", async () => {
    await openCohort();
    await type(drawer()?.querySelector<HTMLInputElement>('input[type="search"]'), "Asha");
    expect(namesIn(drawer())).toEqual(["Asha Rao"]);

    for (const [open, back] of [
      [copy.send.open, DISMISS.cancel],
      [copy.calls.open, DISMISS.back],
    ] as const) {
      await press(buttonIn(drawer(), open));
      await press(buttonIn(drawer(), back));
      expect(drawer()?.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("Asha");
      expect(namesIn(drawer())).toEqual(["Asha Rao"]);
    }
  });
});

describe("a cohort's WhatsApp message", () => {
  it.each([
    [{ sending: 2, to_call: 0, had_it: 0 }, keptWhole("2 of 3 will get it.")],
    [{ sending: 0, to_call: 1, had_it: 1 }, keptWhole("No one will get it; 1 to call.")],
    [{ sending: 0, to_call: 0, had_it: 2 }, "No one will get it."],
  ])("says only what there is to say of %j", async (asked, line) => {
    reach = asked;
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    expect([...(drawer()?.querySelectorAll("p") ?? [])].map((each) => each.textContent)).toContain(line);
  });

  it("can be left before it has loaded, the keyboard on it meanwhile", async () => {
    const answer = holdAnswers();
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    expect(document.activeElement?.getAttribute("aria-label")).toBe(copy.send.open);

    await press(buttonIn(drawer(), DISMISS.cancel));
    expect(namesIn(drawer())).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.send.open));
    await answer.go();
    expect(namesIn(drawer())).toHaveLength(3);
  });

  it("keeps the drawer open while it sends, with no way to send it twice", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    const answer = holdAnswers();
    await press(buttonIn(drawer(), review.send));

    expect(buttonIn(drawer(), review.sending)?.disabled).toBe(true);
    expect(drawer()?.querySelector(`button[aria-label="${CLOSE}"]`)).toBeNull();
    await pressEscape();
    expect(drawer()).not.toBeNull();

    await answer.go();
    expect(drawer()?.textContent).toContain(copy.send.done(1));
    expect(sends.filter((each) => each.confirm)).toHaveLength(1);
    await pressEscape();
    expect(drawer()).toBeNull();
  });

  it("says when no one is left to send it to, and counts again", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    refusingConfirm = "nobody_to_send";
    reach = { sending: 0, to_call: 1, had_it: 1 };
    await press(buttonIn(drawer(), review.send));

    expect(drawer()?.textContent).toContain(copy.send.errors.nobody_to_send);
    expect(drawer()?.textContent).toContain(copy.send.reach(0, 3, 1));
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(true);
    await press(buttonIn(drawer(), DISMISS.cancel));
    expect(namesIn(drawer())).toHaveLength(3);
  });

  it("says only why the cohort cannot be sent it, where counting again is refused too", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    refusingConfirm = "nobody_to_send";
    failing = () =>
      Promise.resolve(Response.json({ error: { code: "not_found", request_id: "r-3" } }, { status: 404 }));
    await press(buttonIn(drawer(), review.send));

    expect(drawer()?.textContent).toContain(copy.send.errors.not_found);
    expect(drawer()?.textContent).not.toContain(copy.send.errors.nobody_to_send);
  });

  // Nothing is sent by asking, so an ask that gets no answer is not a send that may have gone through.
  it.each([
    ["the API gives none", () => Promise.reject(new TypeError("Failed to fetch"))],
    [
      "the API fails",
      () => Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-4" } }, { status: 503 })),
    ],
  ])("says who it reaches could not be read where %s, and reads it again on asking", async (_why, fails) => {
    failing = fails;
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    expect(drawer()?.textContent).toContain(states.failed);
    expect(drawer()?.textContent).not.toContain(copy.send.errors.unconfirmed);
    expect(buttonIn(drawer(), review.send)).toBeUndefined();
    expect(buttonIn(drawer(), DISMISS.cancel)).toBeDefined();

    failing = null;
    const answer = holdAnswers();
    await press(buttonIn(drawer(), states.retry));
    expect(document.activeElement?.getAttribute("aria-label")).toBe(copy.send.open);
    await answer.go();
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 3, 1));
    expect(sends.every((each) => !each.confirm)).toBe(true);
  });

  // Above the choices, the figures pushed them down under the finger as one was picked.
  it("gives a template's figures under the choices, said as one is picked", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    const figures = drawer()?.querySelector('[role="status"]');
    expect(figures?.textContent).toBe(copy.send.reach(1, 3, 1));
    const last = [...(drawer()?.querySelectorAll('input[type="radio"]') ?? [])].at(-1);
    expect(last?.compareDocumentPosition(figures ?? document)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    await press(drawer()?.querySelector<HTMLInputElement>('input[type="radio"]:not(:checked)'));
    expect(drawer()?.querySelector('[role="status"]')).toBe(figures);
    expect(figures?.textContent).toBe(`${copy.send.reach(0, 3, 1)}${copy.send.hadIt(1)}`);
  });

  it("says why a confirm was refused, and can be confirmed again", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    refusingConfirm = "template_awaiting";
    await press(buttonIn(drawer(), review.send));
    expect(drawer()?.textContent).toContain(copy.send.errors.template_awaiting);

    refusingConfirm = null;
    await press(buttonIn(drawer(), review.send));
    expect(drawer()?.textContent).toContain(copy.send.done(1));
  });

  it("says how many each template reaches and how many to call, and sends only the chosen one once confirmed", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));

    expect(drawer()?.textContent).toContain(copy.send.question);
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 3, 1));
    expect(drawer()?.textContent).toContain("Hi {first name}, still thinking it over?");
    // The words are those the send goes out in, though it is asked for by the first version's name.
    expect(drawer()?.textContent).toContain("A free demo at home answers every question.");
    expect(sends).toEqual([
      { template: "cohort_consultation_v1", confirm: false },
      { template: "cohort_app_v1", confirm: false },
    ]);

    await press(drawer()?.querySelector<HTMLInputElement>('input[type="radio"]:not(:checked)'));
    expect(drawer()?.textContent).toContain(copy.send.reach(0, 3, 1));
    expect(drawer()?.textContent).toContain(copy.send.hadIt(1));
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(true);

    await press(drawer()?.querySelector<HTMLInputElement>('input[type="radio"]:not(:checked)'));
    await press(buttonIn(drawer(), review.send));
    expect(sends.at(-1)).toEqual({ template: "cohort_consultation_v1", confirm: true });
    expect(drawer()?.textContent).toContain(copy.send.done(1));
    expect(drawer()?.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.send.open));
  });

  it("says why a template cannot go yet, and sends nothing", async () => {
    refusing = "template_awaiting";
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));

    expect(drawer()?.textContent).toContain(copy.send.errors.template_awaiting);
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(true);
    expect(sends.every((each) => !each.confirm)).toBe(true);
  });

  it("goes back to the members on Cancel, its button given the keyboard again", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    await press(buttonIn(drawer(), DISMISS.cancel));

    expect(drawer()?.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.send.open));
  });
});

describe("a cohort's call list", () => {
  it("says a call is about their own visit, quote or problem, and gives each member to call with their number", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.calls.open));

    expect(drawer()?.textContent).toContain(copy.calls.rule);
    const call = drawer()?.querySelector<HTMLAnchorElement>('a[href^="tel:"]');
    expect(call?.getAttribute("href")).toBe("tel:+919810000002");
    expect(call?.textContent).toBe("+91 98100 00002");
    expect(call?.getAttribute("aria-label")).toBe(keptWhole("Call Ravi Kumar on +91 98100 00002"));
    expect(drawer()?.querySelector("tbody th")?.textContent).toBe("Ravi Kumar");

    await press(buttonIn(drawer(), DISMISS.back));
    expect(drawer()?.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.calls.open));
  });

  it("takes the keyboard to its own heading, which names its table", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.calls.open));

    expect(document.activeElement?.tagName).toBe("H3");
    expect(document.activeElement?.textContent).toBe(copy.calls.open);
    const scroll = drawer()?.querySelector("table")?.parentElement;
    expect(scroll?.getAttribute("aria-labelledby")).toBe(document.activeElement?.id);
  });

  it("says when it cannot be read, and is read again on asking", async () => {
    const calls = answers["/api/cohorts/41/calls"];
    Reflect.deleteProperty(answers, "/api/cohorts/41/calls");
    await openCohort();
    await press(buttonIn(drawer(), copy.calls.open));
    expect(drawer()?.textContent).toContain(states.failed);

    answers["/api/cohorts/41/calls"] = calls;
    await press(buttonIn(drawer(), states.retry));
    expect(namesIn(drawer())).toEqual(["Ravi Kumar"]);
  });

  it("says when there is no one to call", async () => {
    answers["/api/cohorts/41/calls"] = { calls: [] };
    await openCohort();
    await press(buttonIn(drawer(), copy.calls.open));
    expect(drawer()?.textContent).toContain(copy.calls.none);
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
