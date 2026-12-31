// Growth · Cohorts in the console (apps/ops/src/cohorts/; ADR 0366): the cohorts marked for the console with their
// clients, one opened to its members and how each is reached, a WhatsApp message to them and the list of those to call
// (ADR 0367); and a client's use of the site and the app, on their page (apps/ops/src/clients/SiteUse.tsx) and beside
// their chat (apps/ops/src/care/ClientPanel.tsx). The people who reached us, above them on the page, and the days both
// tables count people in, are in ./ops-lead-groups.test.ts. Every name and number is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TemplateName } from "../../src/config/message-templates.ts";
import { ClientUse } from "../../apps/ops/src/care/ClientPanel.tsx";
import { CohortsScreen } from "../../apps/ops/src/cohorts/CohortsScreen.tsx";
import { SiteUse, whenOf } from "../../apps/ops/src/clients/SiteUse.tsx";
import type { Cohort, CohortMember } from "../../apps/ops/src/cohorts/cohorts-api.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { siteUse } from "../../apps/ops/src/content/site-use.ts";
import { CLOSE, DISMISS, review, states } from "../../packages/ui/words.ts";
import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { answered } from "./render-hook.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { contractChecked } from "./contract-fetch.ts";
import { callsOf, leadGroups, member, sendTo, type SendAsked } from "../../e2e/ops/fixtures/cohorts.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

// As once WhatsApp has approved every next version, when the send's words are no longer the template it is asked for by.
vi.mock("../../src/config/template-versions.ts", async (original) => {
  const versions = await original<typeof import("../../src/config/template-versions.ts")>();
  return { ...versions, inForce: (name: TemplateName) => versions.inForce(name, new Set()) };
});

const CLIENT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const THIRD = "33333333-3333-4333-8333-333333333333";
const SYNCED = "2026-12-06T08:41:00.000Z";

const PAID_LATER: Cohort = {
  id: 41,
  name: "Booked, never paid",
  posthog_count: 14,
  our_count: 3,
  synced_at: SYNCED,
  members: 3,
  not_contacted: 2,
  been: 4,
  booked_or_paid: 1,
};
const UNREAD: Cohort = {
  id: 42,
  name: "Paid, never fitted",
  posthog_count: 5,
  our_count: 0,
  synced_at: null,
  members: 0,
  not_contacted: 0,
  been: 0,
  booked_or_paid: 0,
};

const MEMBERS = [
  member({ id: CLIENT, name: "Asha Rao", mobile: "+919810000001", city: "Gurgaon", reach: "whatsapp" }),
  member({ id: OTHER, name: "Ravi Kumar", mobile: "+919810000002", stage: "consulted", reach: "call" }),
  member({ id: THIRD, name: "Meera Shah", city: "Pune", status: "dont_contact" }),
];

/** The days the page opens on, as a send has them. */
const DAYS = { joined_from: "2026-11-07", joined_to: "2026-12-06" };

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

/** Who had each message lately: Asha the app's, and whoever a test has sent one. */
let had: Map<string, readonly string[]>;

let page: HTMLDivElement;
let root: Root;
let answers: Record<string, unknown>;
/** The clients in "Booked, never paid": a message sent changes where they stand. */
let members: readonly CohortMember[];
/** Each send asked for, as the console sent it. */
let sends: SendAsked[];
/** The send's answer, where a test makes the API refuse it: every ask of it, or only its confirm. */
let refusing: string | null;
let refusingConfirm: string | null;
/** What a preview gets in place of an answer, where a test has it fail. */
let failing: (() => Promise<Response>) | null;
/** What every send's answer waits for, where a test holds it back. */
let held: Promise<unknown>;
/** What every ask says of those not contacted, where a test sets it. */
let reach: { sending: number; to_call: number; had_it: number } | null;

/** What the API says of "Booked, never paid" as its clients now stand. */
function answerOf41(pathname: string): unknown {
  const { id, name, posthog_count, synced_at } = PAID_LATER;
  if (pathname === "/api/cohorts/41") return { cohort: { id, name, posthog_count, synced_at }, members };
  if (pathname === "/api/cohorts/41/calls") return callsOf(members, ({ city }) => city);
  return undefined;
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // Sunday 6 December 2026, 3:30 pm in India.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T10:00:00.000Z") });
  openDialogsAsJsdomCan();
  answers = {
    "/api/lead-groups": leadGroups(),
    "/api/cohorts": { cohorts: [PAID_LATER, UNREAD] },
    [`/api/clients/${CLIENT}/usage`]: USAGE,
  };
  members = MEMBERS;
  had = new Map([["cohort_app_v1", [CLIENT]]]);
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
        const asked = JSON.parse(typeof init.body === "string" ? init.body : "{}") as SendAsked;
        sends.push(asked);
        if (failing !== null && !asked.confirm) return failing();
        const refusal = refusing ?? (asked.confirm ? refusingConfirm : null);
        return held.then(() => {
          if (refusal !== null) {
            const status = refusal === "internal_error" ? 500 : 409;
            return Response.json({ error: { code: refusal, request_id: "r-2" } }, { status });
          }
          const { reply, after } = sendTo(members, asked, had, "2026-12-06T10:00:00.000Z");
          members = after;
          return Response.json({ ...reply, not_contacted: { ...reply.not_contacted, ...reach } });
        });
      }
      const answer = pathname in answers ? answers[pathname] : answerOf41(pathname);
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

/** The choices in the drawer, each said with its count. */
const choices = () => [...(drawer()?.querySelectorAll<HTMLButtonElement>('button[role="radio"]') ?? [])];
const chosen = () => choices().find((each) => each.getAttribute("aria-checked") === "true")?.textContent;

describe("the Cohorts page", () => {
  it("lists each cohort by our count, those not contacted, and how many booked or paid since", async () => {
    await show(createElement(CohortsScreen));
    const rows = listed().map((row) => [...row.querySelectorAll("th, td")].map((cell) => cell.textContent));
    const ways = copy.send.open + copy.calls.open;
    expect(rows).toEqual([
      [`Booked, never paid${copy.differs(14, 3)}`, "3", "2", copy.since(1, 4), ways],
      // Its size is held against PostHog's only once it has been read, and no one in it is to ask.
      ["Paid, never fitted", "0", "0", expect.stringContaining("—"), ""],
    ]);
  });

  it("draws a bar whose parts add up to a cohort's people, each part with its word in the key", async () => {
    const came = { booked: 5, contacted: 3, not_contacted: 4, dont_contact: 1, lost: 2 };
    answers["/api/lead-groups"] = leadGroups({ times: came, pincode: { ...came, contacted: 0, lost: 0 } });
    await show(createElement(CohortsScreen));
    const drawn = [...page.querySelectorAll("tbody td:has(ul)")].map((cell) => ({
      parts: [...cell.querySelectorAll<HTMLElement>(':scope > [aria-hidden="true"] > span')].map((part) =>
        Number(part.style.getPropertyValue("--local-share")),
      ),
      key: [...cell.querySelectorAll("li")].map((item) => item.textContent),
    }));
    const keyOf = (standing: Partial<typeof came>) =>
      Object.entries(standing).map(([status, n]) => copy.standing(n, status as keyof typeof came));
    // The second is as long as its share of the first, the fullest.
    expect(drawn).toEqual([
      { parts: [5, 3, 4, 1, 2], key: keyOf(came) },
      { parts: [5, 4, 1, 5], key: keyOf({ booked: 5, not_contacted: 4, dont_contact: 1 }) },
    ]);
  });

  it("says nothing of PostHog's count where it is ours too", async () => {
    answers["/api/cohorts"] = { cohorts: [{ ...PAID_LATER, our_count: 14 }] };
    await show(createElement(CohortsScreen));
    expect(listed()[0]?.querySelector("th")?.textContent).toBe("Booked, never paid");
  });

  it("opens one to its clients, each with where they stand, their stage and how each is reached", async () => {
    await openCohort();
    const none = expect.stringContaining("—") as string;
    const { whatsapp, call } = copy.people.reach;
    // In the narrowest window the last two columns stand beneath the source (packages/ui/table.module.css).
    const direct = (reach?: string) =>
      `Direct${copy.people.joined}: 3 Dec 2026${reach === undefined ? "" : `${copy.people.reachBy}: ${reach}`}`;
    const { not_contacted: notContacted, dont_contact: dontContact } = copy.statuses;
    const rows = [...(drawer()?.querySelectorAll("tbody tr") ?? [])].map((row) =>
      [...row.querySelectorAll("th, td")].map((cell) => cell.textContent),
    );
    const { lead, consulted } = clients.stages;
    expect(rows).toEqual([
      ["Asha Rao+91 98100 00001", notContacted, "Gurgaon", lead, none, direct(whatsapp), "3 Dec 2026", whatsapp],
      ["Ravi Kumar+91 98100 00002", notContacted, none, consulted, none, direct(call), "3 Dec 2026", call],
      ["Meera Shah", dontContact, "Pune", lead, none, direct(), "3 Dec 2026", none],
    ]);
    expect(choices().map((each) => each.textContent)).toEqual([
      `${copy.people.all}3`,
      `${copy.statuses.not_contacted}2`,
      `${copy.statuses.dont_contact}1`,
    ]);
    expect(chosen()).toBe(`${copy.people.all}3`);
  });

  it("opens one on those not contacted from their figure", async () => {
    await show(createElement(CohortsScreen));
    const figure = copy.openOn(copy.standing(2, "not_contacted"), "Booked, never paid");
    await press(page.querySelector<HTMLButtonElement>(`button[aria-label="${figure}"]`));
    expect(chosen()).toBe(`${copy.statuses.not_contacted}2`);
    expect(namesIn(drawer())).toEqual(["Asha Rao", "Ravi Kumar"]);
  });

  it.each([
    [copy.send, DISMISS.cancel],
    [copy.calls, DISMISS.back],
  ])("opens one's message or call list from its row, left for the page again", async (way, leave) => {
    await show(createElement(CohortsScreen));
    const name = way.openFor("Booked, never paid");
    await press(page.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`));
    expect(choices()).toHaveLength(3);
    await press(buttonIn(drawer(), leave));
    expect(drawer()).toBeNull();
  });

  it("scrolls a cohort's members sideways in its drawer, the scroll named by the cohort", async () => {
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(900);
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

  it("says when they were last read, by the one read longest ago, and nothing while one never was", async () => {
    await show(createElement(CohortsScreen));
    const said = () => page.querySelector('[aria-labelledby="cohorts"]')?.textContent;
    expect(said()).not.toContain("Updated");

    answers["/api/cohorts"] = {
      cohorts: [PAID_LATER, { ...UNREAD, posthog_count: 0, synced_at: "2026-12-06T07:41:00.000Z" }],
    };
    act(() => {
      root.render(null);
    });
    await show(createElement(CohortsScreen));
    expect(said()).toContain(copy.foot("1:11 pm"));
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
    [{ sending: 2, to_call: 0, had_it: 0 }, keptWhole("2 of 2 will get it.")],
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

    // Busy from the first moment, before its busy words are drawn: a second press sends nothing.
    expect(buttonIn(drawer(), review.send)?.getAttribute("aria-busy")).toBe("true");
    await press(buttonIn(drawer(), review.send));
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
    expect(drawer()?.textContent).toContain(copy.send.reach(0, 2, 1));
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

  it("says a send that failed part way is not confirmed, and counts those it has yet to reach", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    refusingConfirm = "internal_error";
    reach = { sending: 0, to_call: 1, had_it: 1 };
    await press(buttonIn(drawer(), review.send));
    expect(drawer()?.textContent).toContain(copy.send.errors.unconfirmed);
    expect(drawer()?.textContent).toContain(copy.send.reach(0, 2, 1));
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(true);
  });

  it("keeps the counts and says why where a failed send's cannot be had again", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    refusingConfirm = "internal_error";
    failing = () => Promise.reject(new TypeError("Failed to fetch"));
    await press(buttonIn(drawer(), review.send));
    expect(drawer()?.textContent).toContain(copy.send.errors.unconfirmed);
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 2, 1));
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
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 2, 1));
    expect(sends.every((each) => !each.confirm)).toBe(true);
  });

  // Above the choices, the figures pushed them down under the finger as one was picked.
  it("gives a template's figures under the choices, said as one is picked", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    const figures = drawer()?.querySelector('[role="status"]');
    expect(figures?.textContent).toBe(copy.send.reach(1, 2, 1));
    const last = [...(drawer()?.querySelectorAll('input[type="radio"]') ?? [])].at(-1);
    expect(last?.compareDocumentPosition(figures ?? document)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    await press(drawer()?.querySelector<HTMLInputElement>('input[type="radio"]:not(:checked)'));
    expect(drawer()?.querySelector('[role="status"]')).toBe(figures);
    expect(figures?.textContent).toBe(`${copy.send.reach(0, 2, 1)}${copy.send.hadIt(1)}`);
  });

  it("stays where the message still reaches someone, says how many went, and is left for the list as it now is", async () => {
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));
    // As where someone joined since: every count has one more to send it to.
    reach = { sending: 1, to_call: 0, had_it: 0 };
    const inSight: (string | null)[] = [];
    const looks = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      inSight.push(this.textContent);
    });
    await press(buttonIn(drawer(), review.send));
    looks.mockRestore();
    expect(drawer()?.textContent).toContain(copy.send.question);
    expect(drawer()?.textContent).toContain(copy.send.done(1));
    // Beneath the message, it may stand below a short phone's fold.
    expect(inSight).toContain(copy.send.done(1));
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(false);

    await press(buttonIn(drawer(), DISMISS.cancel));
    expect(drawer()?.textContent).not.toContain(copy.send.question);
    expect(drawer()?.querySelector("tbody tr")?.textContent).toContain(copy.statuses.contacted);
    expect(sends.filter(({ confirm }) => confirm)).toHaveLength(1);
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
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 2, 1));
    expect(drawer()?.textContent).toContain("Hi {first name}, still thinking it over?");
    // The words are those the send goes out in, though it is asked for by the first version's name.
    expect(drawer()?.textContent).toContain("A free demo at home answers every question.");
    const asked = { ...DAYS, whom: "both", confirm: false };
    expect(sends).toEqual([
      { ...asked, template: "cohort_consultation_v1" },
      { ...asked, template: "cohort_app_v1" },
    ]);

    await press(drawer()?.querySelector<HTMLInputElement>('input[type="radio"]:not(:checked)'));
    expect(drawer()?.textContent).toContain(copy.send.reach(0, 2, 1));
    expect(drawer()?.textContent).toContain(copy.send.hadIt(1));
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(true);

    await press(drawer()?.querySelector<HTMLInputElement>('input[type="radio"]:not(:checked)'));
    await press(buttonIn(drawer(), review.send));
    expect(sends.filter(({ confirm }) => confirm)).toEqual([
      { ...DAYS, template: "cohort_consultation_v1", whom: "not_contacted", confirm: true },
    ]);
    expect(drawer()?.textContent).toContain(copy.send.done(1));
    expect(drawer()?.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.send.open));
  });

  it("says why a template cannot go yet, with no count of whom, and sends nothing", async () => {
    refusing = "template_awaiting";
    await openCohort();
    await press(buttonIn(drawer(), copy.send.open));

    expect(drawer()?.textContent).toContain(copy.send.errors.template_awaiting);
    expect(choices()).toEqual([]);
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
    answers["/api/cohorts/41/calls"] = undefined;
    await openCohort();
    await press(buttonIn(drawer(), copy.calls.open));
    expect(drawer()?.textContent).toContain(states.failed);

    Reflect.deleteProperty(answers, "/api/cohorts/41/calls");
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
    expect(whenOf(PINCODE_AT)).toBe(keptWhole("Sun 6 Dec, 10:15 am"));
  });

  it("opens each recording, told apart by its action and time, and their PostHog page, beside the console", async () => {
    await show(createElement(SiteUse, { clientId: CLIENT }));
    expect(links()).toEqual([
      [`${siteUse.recording}${siteUse.recordingOf("Entered a pincode", "Sun 6 Dec, 10:15 am")}`, RECORDING, "_blank"],
      [siteUse.posthog, PERSON, "_blank"],
    ]);
  });

  it("ends a row with no recording at its time, in line with the values above it", async () => {
    await show(createElement(SiteUse, { clientId: CLIENT }));
    // A row is its name, its value and what stands at its end.
    const timeOf = (at: string) =>
      [...page.querySelectorAll("[data-roomed] > span")].find((span) => span.textContent === whenOf(at));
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
    expect(page.textContent).toContain(siteUse.action("Entered a pincode", "Sun 6 Dec, 10:15 am"));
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
