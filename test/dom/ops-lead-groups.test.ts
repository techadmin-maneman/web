// Growth · Cohorts in the console: the days both its tables count people in; the people who reached us in them, by how
// far they got and where each stands (apps/ops/src/cohorts/LeadGroups.tsx; ADR 0391); one cohort opened to its people,
// its message to book and those to call, for whom of them it is asked; and the PostHog cohorts beneath, only while one
// is marked. What its drawer shares with a PostHog cohort's is in ./ops-cohorts.test.ts. Every name and number is made
// up.

import { act, createElement, useMemo, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead, LeadGroupList } from "../../apps/ops/src/cohorts/cohorts-api.ts";
import { CohortsScreen } from "../../apps/ops/src/cohorts/CohortsScreen.tsx";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { NO_NAME_OR_NUMBER } from "../../apps/ops/src/content/common.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { DATES } from "../../packages/ui/date-words.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { DISMISS, review, states } from "../../packages/ui/words.ts";
import { dotted, keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { COHORT_STATUSES, LEAD_GROUPS } from "../../src/policy/lead-groups.ts";
import {
  callsOf,
  lead,
  leadGroups,
  sendTo as sendToPeople,
  standingOf,
  type SendAsked,
} from "../../e2e/ops/fixtures/cohorts.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { chooseDays } from "./pickers.ts";
import { answered } from "./render-hook.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

// Sunday 6 December 2026, 3:30 pm in India; a time that morning, and one days before.
const NOW = new Date("2026-12-06T10:00:00.000Z");
const TODAY = "2026-12-06T05:16:00.000Z";
const EARLIER = "2026-12-03T08:00:00.000Z";
/** The last 30 days, which the page opens on. */
const THIRTY = "joined_from=2026-11-07&joined_to=2026-12-06";

const SAW_TIMES = "Saw the times, picked none";
const RAVI = lead({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Ravi Kumar",
  mobile: "+919810000001",
  place: "Gurgaon",
  channel: "meta_ads",
  campaign: "Diwali reel",
  joined_at: TODAY,
  reach: "whatsapp",
});
const NAMELESS = lead({
  id: "22222222-2222-4222-8222-222222222222",
  mobile: "+919810000002",
  status: "contacted",
  step: "trying",
  place: "400050",
  channel: "whatsapp",
  last: { kind: "contact", at: EARLIER, way: "call", outcome: "no_answer" },
  reach: "call",
});
const GONE = lead({ id: "33333333-3333-4333-8333-333333333333", status: "dont_contact" });
const BOOKED = lead({
  id: "44444444-4444-4444-8444-444444444444",
  name: "Meera Shah",
  mobile: "+919810000004",
  status: "booked",
  step: "booked",
  visit_type: "consultation",
  reach: "whatsapp",
});
const LOST = lead({
  id: "55555555-5555-4555-8555-555555555555",
  name: "Vikram Rao",
  mobile: "+919810000005",
  status: "lost",
  step: "lost",
  lost: "Not interested",
  reach: "call",
});
const PEOPLE = [RAVI, NAMELESS, GONE, BOOKED, LOST];
const ARJUN = { ...RAVI, id: "88888888-8888-4888-8888-888888888888", name: "Arjun Mehta" };
const AWAY = lead({
  id: "66666666-6666-4666-8666-666666666666",
  name: "Kabir Sethi",
  mobile: "+919810000006",
  lead_group: "outside",
  reach: "call",
});
const MET = lead({ id: "77777777-7777-4777-8777-777777777777", lead_group: "met", status: "booked", step: "booked" });

const DAYS_BEFORE = { from: "2026-10-08", to: "2026-11-06", stood_on: "2026-11-06", came: 4, booked: 1 };

let page: HTMLDivElement;
let root: Root;
/** Everyone who came, each in their cohort: a message sent changes where they stand. */
let people: readonly Lead[];
/** Who was sent each message. */
let had: Map<string, readonly string[]>;
let before: LeadGroupList["before"];
/** An answer in place of the one the people give, undefined for none. */
let answers: Record<string, unknown>;
/** The reads made, each with the days it asked for. */
let reads: string[];
/** Each send asked for, as the console sent it. */
let sends: (SendAsked & { readonly cohort: string })[];
/** Why a confirmed send is refused, where a test has it. */
let refusal: string | null;
/** What holds back the PostHog cohorts' answer, where a test does. */
let held: Promise<unknown>;
/** And what holds back the list of those who reached us. */
let leadsHeld: Promise<unknown>;

const inCohort = (id: string) =>
  people.filter((each) => (id === "not_contacted" ? each.status === id : each.lead_group === id));

const groupsNow = () =>
  leadGroups(
    {
      times: { ...standingOf(inCohort("times")), before: before === null ? null : { came: 4, booked: 1 } },
      outside: standingOf(inCohort("outside")),
      met: standingOf(inCohort("met")),
    },
    before,
  );

function sendTo(id: string, init: RequestInit): Response {
  const asked = JSON.parse(typeof init.body === "string" ? init.body : "{}") as SendAsked;
  sends.push({ ...asked, cohort: id });
  if (asked.confirm && refusal !== null) {
    return Response.json({ error: { code: refusal, request_id: "r-2" } }, { status: 409 });
  }
  const { reply, after } = sendToPeople(inCohort(id), asked, had, NOW.toISOString());
  const left = new Map(after.map((each) => [each.id, each]));
  people = people.map((each) => left.get(each.id) ?? each);
  return Response.json(reply);
}

/** What the API says of the people as they now stand, undefined for what it does not answer. */
function answerTo(pathname: string): unknown {
  if (pathname in answers) return answers[pathname];
  if (pathname === "/api/lead-groups") return groupsNow();
  const [, id, calls] = /^\/api\/lead-groups\/(\w+)(\/calls)?$/.exec(pathname) ?? [];
  if (id === undefined) return undefined;
  return calls === undefined ? { leads: inCohort(id) } : callsOf(inCohort(id), ({ place }) => place);
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  forgetKept();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  openDialogsAsJsdomCan();
  people = [...PEOPLE, AWAY, MET];
  had = new Map();
  before = DAYS_BEFORE;
  answers = { "/api/cohorts": { cohorts: [] } };
  [reads, sends, refusal] = [[], [], null];
  [held, leadsHeld] = [Promise.resolve(), Promise.resolve()];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", async (url: string, init: RequestInit) => {
      const { pathname, search } = new URL(url, "https://ops.maneman.test");
      const [, sentTo] = /^\/api\/lead-groups\/(\w+)\/sends$/.exec(pathname) ?? [];
      if (sentTo !== undefined) return sendTo(sentTo, init);
      if (/^\/api\/(?:lead-groups|cohorts)/.test(pathname)) reads.push(`${pathname}${search}`);
      if (pathname === "/api/cohorts") await held;
      if (pathname === "/api/lead-groups") await leadsHeld;
      const answer = answerTo(pathname);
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
const beside = () => page.querySelector("header");
const buttonIn = (where: ParentNode | null, words: string) =>
  [...(where?.querySelectorAll("button") ?? [])].find((button) => button.textContent.includes(words));
const labelled = (words: string) =>
  [...page.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === words);

async function press(button: HTMLElement | undefined) {
  if (button === undefined) throw new Error("nothing to press");
  await act(async () => {
    button.click();
    await answered();
  });
}

const nothing = () => undefined;

/** The page beneath its head, with the line it gives beside its title. */
function Framed() {
  const [sub, setSub] = useState<ReactNode>(undefined);
  const head = useMemo(
    () => ({
      setSub,
      setOver: nothing,
      setRecord: nothing,
      setHeading: nothing,
      setRecordHead: nothing,
      actions: null,
      aside: null,
    }),
    [],
  );
  return createElement(PageHead, { value: head }, createElement("header", null, sub), createElement(CohortsScreen));
}

async function show() {
  act(() => {
    root.render(createElement(Framed));
  });
  await answered();
}

/** The page, with a cohort, "Saw the times, picked none" unless another is named, open beside it. */
async function openGroup(name = SAW_TIMES) {
  await show();
  await press(labelled(copy.open(name)));
}

async function search(words: string) {
  const input = drawer()?.querySelector<HTMLInputElement>('input[type="search"]');
  if (!input) throw new Error("no search");
  await act(async () => {
    Reflect.set(HTMLInputElement.prototype, "value", words, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await answered();
  });
}

const cellsOf = (where: ParentNode | null, part = "tbody") =>
  [...(where?.querySelectorAll(`${part} tr`) ?? [])].map((row) =>
    [...row.querySelectorAll("th, td")].map((cell) => cell.textContent),
  );
const namesIn = (where: ParentNode | null) =>
  [...(where?.querySelectorAll("tbody th a") ?? [])].map((name) => name.textContent);

/** The choices in the drawer, each said with its count. */
const choices = () => [...(drawer()?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])];
const choice = (words: string) => choices().find((each) => each.textContent.startsWith(words));
const chosen = () => choices().find((each) => each.getAttribute("aria-checked") === "true")?.textContent;

const NONE = expect.stringContaining("—") as string;

describe("the people who reached us", () => {
  it("lists all seven cohorts in order: not booked, where everyone stands, and the share booked by before's", async () => {
    await show();
    const rows = cellsOf(page);
    expect(rows.map(([name]) => name)).toEqual(LEAD_GROUPS.map((group) => group.name));
    expect(rows[0]?.slice(1, 4)).toEqual([
      "3",
      COHORT_STATUSES.map((status) => copy.standing(1, status)).join(""),
      `${copy.share(1, 5)}${copy.leads.before(1, 4)}`,
    ]);
    expect(rows[3]?.slice(1, 4)).toEqual(["1", copy.standing(1, "not_contacted"), copy.share(0, 1)]);
    expect(rows[4]?.slice(1)).toEqual(["0", copy.leads.nobody, NONE, ""]);
  });

  it("adds its rows up to its total, and to the leads beside the title", async () => {
    await show();
    const notBooked = cellsOf(page).reduce((sum, cells) => sum + Number(cells[1]), 0);
    const [total] = cellsOf(page, "tfoot");
    expect(notBooked).toBe(4);
    expect(total?.[1]).toBe(String(notBooked));
    const stand = { booked: 2, contacted: 1, not_contacted: 2, dont_contact: 1, lost: 1 };
    expect(total?.[2]).toBe(
      copy.leads.cameBefore(7, 4) + dotted(...COHORT_STATUSES.map((status) => copy.standing(stand[status], status))),
    );
    expect(total?.[3]).toBe(`${copy.share(2, 7)}${copy.leads.before(1, 4)}`);
    expect(beside()?.textContent).toBe(`${copy.leads.count(notBooked)} · ${copy.standing(2, "not_contacted")}`);
  });

  it("says which days before is", async () => {
    await show();
    expect(page.textContent).toContain(copy.leads.daysBefore(30, "8 Oct to 6 Nov", "6 Nov"));
    expect(page.textContent).not.toContain(copy.leads.keptSince("16 Dec"));
  });

  it("says since when each cohort can compare, where none can for these days", async () => {
    answers["/api/lead-groups"] = leadGroups({ times: standingOf(PEOPLE) }, DAYS_BEFORE);
    await show();
    expect(page.textContent).toContain(copy.leads.keptSince("16 Dec"));
    expect(cellsOf(page)[0]?.[3]).toBe(copy.share(1, 5));
  });

  it("names one day before by its weekday", async () => {
    before = { ...DAYS_BEFORE, from: "2026-12-05", to: "2026-12-05", stood_on: "2026-12-05" };
    await show();
    expect(page.textContent).toContain(copy.leads.dayBefore("Sat 5 Dec", null));
  });

  it("says when it cannot be read, and is read again on asking", async () => {
    answers["/api/lead-groups"] = undefined;
    await show();
    expect(page.textContent).toContain(states.failed);

    Reflect.deleteProperty(answers, "/api/lead-groups");
    await press(buttonIn(page, states.retry));
    expect(cellsOf(page)).toHaveLength(7);
  });
});

describe("the days they joined in", () => {
  it("opens on the last 30, and asks both tables, a list, its message and its call list for those chosen", async () => {
    await show();
    expect(new Set(reads)).toEqual(new Set([`/api/lead-groups?${THIRTY}`, `/api/cohorts?${THIRTY}`]));

    reads = [];
    await chooseDays(copy.joined, { from: "30 Nov 2026" });
    await answered();
    const week = "joined_from=2026-11-30&joined_to=2026-12-06";
    expect(new Set(reads)).toEqual(new Set([`/api/lead-groups?${week}`, `/api/cohorts?${week}`]));

    reads = [];
    await press(labelled(copy.open(SAW_TIMES)));
    expect(drawer()?.textContent).toContain(copy.sub(copy.leads.came(5), `${copy.joined} last 7 days`));
    await press(buttonIn(drawer(), copy.calls.open));
    await press(buttonIn(drawer(), DISMISS.back));
    await press(buttonIn(drawer(), copy.send.open));
    expect(reads).toEqual([`/api/lead-groups/times?${week}`, `/api/lead-groups/times/calls?${week}`]);
    expect(sends.at(-1)).toMatchObject({ joined_from: "2026-11-30", joined_to: "2026-12-06" });
  });

  it("counts everyone once cleared, with no days before to compare", async () => {
    await show();
    before = null;
    reads = [];
    await press(labelled(`${DATES.clear}: ${copy.joined} last 30 days`));
    expect(new Set(reads)).toEqual(new Set(["/api/lead-groups", "/api/cohorts"]));
    expect(page.textContent).toContain(copy.anyDay);
    const [total] = cellsOf(page, "tfoot");
    expect(total?.[2]).toContain(`${copy.leads.came(7)}${copy.standing(2, "booked")}`);
    expect(total?.[3]).toBe(copy.share(2, 7));

    await press(labelled(copy.open(SAW_TIMES)));
    expect(drawer()?.textContent).toContain(copy.sub(copy.leads.came(5), copy.anyDay));
  });
});

describe("a cohort's list", () => {
  it("opens on those not booked, each with their place, last contact, source, day and way to reach them", async () => {
    await openGroup();
    const { reach, notBooked, joined, reachBy } = copy.people;
    const { contacted, not_contacted: notContacted, dont_contact: dontContact } = copy.statuses;
    // In the narrowest window the last two columns stand beneath the source (packages/ui/table.module.css).
    const beneath = (day: string, by?: string) => `${joined}: ${day}${by === undefined ? "" : `${reachBy}: ${by}`}`;
    expect(chosen()).toBe(`${notBooked}3`);
    expect(cellsOf(drawer())).toEqual([
      [
        "Ravi Kumar+91 98100 00001",
        notContacted,
        "Gurgaon",
        NONE,
        `Meta AdsDiwali reel${beneath("6 Dec 2026", reach.whatsapp)}`,
        "6 Dec 2026",
        reach.whatsapp,
      ],
      [
        "+91 98100 00002",
        `${contacted}Trying to reach`,
        "400050",
        "3 DecCall, no answer",
        `WhatsApp${beneath("3 Dec 2026", reach.call)}`,
        "3 Dec 2026",
        reach.call,
      ],
      [NO_NAME_OR_NUMBER, dontContact, NONE, NONE, `Direct${beneath("3 Dec 2026")}`, "3 Dec 2026", NONE],
    ]);
  });

  it("gives a choice for each way they stand, which add up to its row, and says what each is at", async () => {
    await openGroup();
    expect(choices().map((each) => each.textContent)).toEqual([
      `${copy.people.notBooked}3`,
      ...COHORT_STATUSES.map((status) => `${copy.statuses[status]}1`),
      `${copy.people.all}5`,
    ]);
    await press(choice(copy.people.all));
    expect(cellsOf(drawer()).map((cells) => cells[1])).toEqual([
      copy.statuses.not_contacted,
      `${copy.statuses.contacted}Trying to reach`,
      copy.statuses.dont_contact,
      `${copy.statuses.booked}Demo booked`,
      `${copy.statuses.lost}Not interested`,
    ]);
  });

  it.each([
    ["booked", "Meera Shah"],
    ["contacted", "+91 98100 00002"],
    ["not_contacted", "Ravi Kumar"],
    ["dont_contact", NO_NAME_OR_NUMBER],
    ["lost", "Vikram Rao"],
  ] as const)("opens on those %s from the figure its key gives", async (status, name) => {
    await show();
    await press(labelled(copy.openOn(copy.standing(1, status), SAW_TIMES)));
    expect(chosen()).toBe(`${copy.statuses[status]}1`);
    expect(namesIn(drawer())).toEqual([name]);
  });

  it("opens on everyone where all who came have booked", async () => {
    await openGroup("Met or called");
    expect(chosen()).toBe(`${copy.people.all}1`);
    expect(namesIn(drawer())).toHaveLength(1);
  });

  it("opens across the cohorts from the figure beside the title, each with their own", async () => {
    await show();
    await press(buttonIn(beside(), copy.standing(2, "not_contacted")));
    expect(reads.at(-1)).toBe(`/api/lead-groups/not_contacted?${THIRTY}`);
    expect(cellsOf(drawer()).map((cells) => cells.slice(0, 2))).toEqual([
      ["Ravi Kumar+91 98100 00001", SAW_TIMES],
      ["Kabir Sethi+91 98100 00006", "Outside our area"],
    ]);
    expect(choices()).toEqual([]);
    expect(buttonIn(drawer(), copy.send.open)).toBeDefined();
    expect(buttonIn(drawer(), copy.calls.open)).toBeDefined();
  });

  it("finds someone by their name or their number", async () => {
    await openGroup();
    await search("ravi");
    expect(namesIn(drawer())).toEqual(["Ravi Kumar"]);
    for (const typed of ["00002", "9810000002", "+919810000002", "+91 98100 00002"]) {
      await search(typed);
      expect(namesIn(drawer())).toEqual(["+91 98100 00002"]);
    }
  });

  it("offers no message and no call list where no one is in it", async () => {
    await openGroup("Tried a look");
    expect(drawer()?.textContent).toContain(copy.leads.none);
    expect(buttonIn(drawer(), copy.send.open)).toBeUndefined();
    expect(buttonIn(drawer(), copy.calls.open)).toBeUndefined();
  });

  it.each(["booked", "lost", "dont_contact"] as const)(
    "offers no message and no call list while it shows those %s alone",
    async (status) => {
      await openGroup();
      expect(buttonIn(drawer(), copy.send.open)).toBeDefined();
      await press(choice(copy.statuses[status]));
      expect(buttonIn(drawer(), copy.send.open)).toBeUndefined();
      expect(buttonIn(drawer(), copy.calls.open)).toBeUndefined();
    },
  );
});

describe("a row's own buttons", () => {
  it("are on each cohort with someone to ask, with no message for those outside our area", async () => {
    await show();
    const offered = LEAD_GROUPS.map(({ name }) =>
      [copy.send, copy.calls].filter((way) => labelled(way.openFor(name)) !== undefined).map((way) => way.open),
    );
    expect(offered).toEqual([[copy.send.open, copy.calls.open], [], [], [copy.calls.open], [], [], []]);

    await press(labelled(copy.open("Outside our area")));
    expect(buttonIn(drawer(), copy.send.open)).toBeUndefined();
    expect(buttonIn(drawer(), copy.calls.open)).toBeDefined();
  });

  it.each([
    [copy.send, DISMISS.cancel],
    [copy.calls, DISMISS.back],
  ])("open its message or its call list at once, left for the page again", async (way, leave) => {
    await show();
    await press(labelled(way.openFor(SAW_TIMES)));
    expect(choices()).toHaveLength(3);
    await press(buttonIn(drawer(), leave));
    expect(drawer()).toBeNull();
  });

  it("show the list once the message is sent, with who it went to", async () => {
    await show();
    await press(labelled(copy.send.openFor(SAW_TIMES)));
    await press(buttonIn(drawer(), review.send));
    expect(drawer()?.textContent).toContain(copy.send.done(1));
    expect(cellsOf(drawer())[0]?.slice(0, 4)).toEqual([
      "Ravi Kumar+91 98100 00001",
      copy.statuses.contacted,
      "Gurgaon",
      "6 DecWhatsApp message",
    ]);
  });
});

describe("their WhatsApp message", () => {
  const confirmed = () => sends.filter(({ confirm }) => confirm);
  const ASKED = {
    cohort: "times",
    template: "cohort_consultation_v1",
    joined_from: "2026-11-07",
    joined_to: "2026-12-06",
  };

  it("is the invitation to book, for those not contacted, no other to choose, and goes once confirmed", async () => {
    await openGroup();
    await press(buttonIn(drawer(), copy.send.open));
    expect(drawer()?.textContent).toContain("Hi {first name}, still thinking it over?");
    expect(choices().map((each) => each.textContent)).toEqual([
      `${copy.statuses.not_contacted}1`,
      `${copy.statuses.contacted}1`,
      `${copy.whom.both}2`,
    ]);
    expect(chosen()).toBe(`${copy.statuses.not_contacted}1`);
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 1, 0));
    expect(drawer()?.querySelector("fieldset")).toBeNull();
    expect(sends).toEqual([{ ...ASKED, whom: "both", confirm: false }]);

    await press(buttonIn(drawer(), review.send));
    expect(confirmed()).toEqual([{ ...ASKED, whom: "not_contacted", confirm: true }]);
    expect(drawer()?.textContent).toContain(copy.send.done(1));
    expect(namesIn(drawer())).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.send.open));
  });

  it("goes to everyone nobody has contacted, whichever cohort they are in, asked of them and not of a cohort", async () => {
    await show();
    await press(buttonIn(beside(), copy.standing(2, "not_contacted")));
    await press(buttonIn(drawer(), copy.send.open));
    expect(drawer()?.textContent).toContain(copy.send.questionAcross);
    expect(drawer()?.textContent).not.toContain(copy.send.question);
    expect(chosen()).toContain(copy.statuses.not_contacted);
    await press(buttonIn(drawer(), review.send));
    expect(confirmed()).toEqual([{ ...ASKED, cohort: "not_contacted", whom: "not_contacted", confirm: true }]);
  });

  it("gives each choice's figures as it is picked, with nothing more asked", async () => {
    await openGroup();
    await press(buttonIn(drawer(), copy.send.open));
    await press(choice(copy.statuses.contacted));
    expect(drawer()?.textContent).toContain(copy.send.reach(0, 1, 1));
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(true);
    await press(choice(copy.whom.both));
    expect(drawer()?.textContent).toContain(copy.send.reach(1, 2, 1));
    expect(sends).toHaveLength(1);
    await press(buttonIn(drawer(), review.send));
    expect(confirmed()).toEqual([{ ...ASKED, whom: "both", confirm: true }]);
  });

  it("opens on those contacted where no one else is left, who cannot be chosen", async () => {
    people = [{ ...RAVI, status: "contacted" }, NAMELESS];
    await openGroup();
    await press(buttonIn(drawer(), copy.send.open));
    expect(chosen()).toBe(`${copy.statuses.contacted}2`);
    expect(choice(copy.statuses.not_contacted)?.disabled).toBe(true);
  });

  it("opens on those contacted from a list showing them alone", async () => {
    await openGroup();
    await press(choice(copy.statuses.contacted));
    await press(buttonIn(drawer(), copy.send.open));
    expect(chosen()).toBe(`${copy.statuses.contacted}1`);
  });

  it("goes to those a narrowed list shows alone, and says what narrowed it", async () => {
    people = [...PEOPLE, ARJUN];
    await openGroup();
    await search("Arjun");
    await press(buttonIn(drawer(), copy.send.open));
    expect(drawer()?.textContent).toContain("“Arjun”");
    expect(chosen()).toBe(`${copy.statuses.not_contacted}1`);
    await press(buttonIn(drawer(), review.send));
    // Counted as it opened, sent, and counted again.
    expect(sends.map(({ among }) => among)).toEqual([[ARJUN.id], [ARJUN.id], [ARJUN.id]]);
    expect(people.filter(({ last }) => last?.kind === "messaged").map(({ id }) => id)).toEqual([ARJUN.id]);
  });

  it("never turns to people nobody chose, once counted again with no one left of those chosen", async () => {
    const onWhatsApp = { ...NAMELESS, reach: "whatsapp" } as const;
    people = [RAVI, onWhatsApp];
    await openGroup();
    await press(buttonIn(drawer(), copy.send.open));
    refusal = "nobody_to_send";
    people = [{ ...RAVI, status: "contacted" }, onWhatsApp];
    await press(buttonIn(drawer(), review.send));
    expect(drawer()?.textContent).toContain(copy.send.errors.nobody_to_send);
    expect(chosen()).toBe(`${copy.statuses.not_contacted}0`);
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(true);

    await press(choice(copy.statuses.contacted));
    expect(drawer()?.textContent).not.toContain(copy.send.errors.nobody_to_send);
    expect(buttonIn(drawer(), review.send)?.disabled).toBe(false);
  });
});

describe("their call list", () => {
  it("gives each with their number, where they stand and their place, the number in place of a name", async () => {
    await openGroup();
    await press(buttonIn(drawer(), copy.calls.open));
    const { name, mobile, city } = copy.leads.calls;
    const heads = [...(drawer()?.querySelectorAll("thead th") ?? [])].map((head) => head.textContent);
    expect(heads).toEqual([name, mobile, copy.status, city]);
    // Nobody left uncontacted is to call, so it opens on those contacted.
    expect(chosen()).toBe(`${copy.statuses.contacted}1`);
    expect(cellsOf(drawer())).toEqual([["+91 98100 00002", "+91 98100 00002", copy.statuses.contacted, "400050"]]);
    expect(drawer()?.querySelector('a[href="tel:+919810000002"]')?.getAttribute("aria-label")).toBe(
      keptWhole("Call +91 98100 00002"),
    );
    expect(drawer()?.textContent).toContain(copy.leads.rule);

    await press(buttonIn(drawer(), DISMISS.back));
    expect(namesIn(drawer())).toHaveLength(3);
    expect(document.activeElement).toBe(buttonIn(drawer(), copy.calls.open));
  });

  it("is for those not contacted, contacted or both, and of a narrowed list for those it shows alone", async () => {
    people = [{ ...RAVI, reach: "call" }, NAMELESS, { ...ARJUN, reach: "call" }];
    await openGroup();
    await press(buttonIn(drawer(), copy.calls.open));
    expect(namesIn(drawer())).toEqual(["Ravi Kumar", "Arjun Mehta"]);
    await press(choice(copy.whom.both));
    expect(namesIn(drawer())).toHaveLength(3);
    await press(choice(copy.statuses.contacted));
    expect(namesIn(drawer())).toEqual(["+91 98100 00002"]);

    await press(buttonIn(drawer(), DISMISS.back));
    await search("Arjun");
    await press(buttonIn(drawer(), copy.calls.open));
    expect(choices().map((each) => each.textContent)).toEqual([
      `${copy.statuses.not_contacted}1`,
      `${copy.statuses.contacted}0`,
      `${copy.whom.both}1`,
    ]);
    expect(namesIn(drawer())).toEqual(["Arjun Mehta"]);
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
    people = [
      { ...RAVI, reach: "call" },
      { ...NAMELESS, status: "not_contacted" },
    ];
    await openGroup();
    await press(buttonIn(drawer(), copy.calls.open));
    expect(namesIn(drawer())).toHaveLength(2);
    await search(typed);
    expect(namesIn(drawer())).toEqual(["Ravi Kumar"]);
  });
});

describe("the PostHog cohorts beneath", () => {
  const titles = () => [...page.querySelectorAll("h2")].map((each) => each.textContent);
  const MARKED = {
    cohorts: [
      {
        id: 41,
        name: "Booked, never paid",
        posthog_count: 14,
        our_count: 3,
        synced_at: null,
        members: 3,
        not_contacted: 1,
        been: 4,
        booked_or_paid: 1,
      },
    ],
  };
  const hold = () => {
    const { promise, resolve: release } = Promise.withResolvers<undefined>();
    const letGo = async () => {
      release(undefined);
      await answered();
    };
    return { promise, letGo };
  };

  it("are not drawn while none is marked for the console, nor while they are read", async () => {
    const { promise, letGo } = hold();
    held = promise;
    await show();
    expect(titles()).toEqual([copy.leads.title]);
    await letGo();
    expect(titles()).toEqual([copy.leads.title]);
  });

  it("wait for the list above them, whose rows would move them, and for it again after it fails", async () => {
    answers = { "/api/cohorts": MARKED, "/api/lead-groups": undefined };
    const refuse = hold();
    leadsHeld = refuse.promise;
    await show();
    expect(titles()).toEqual([copy.leads.title]);
    await refuse.letGo();
    expect(titles()).toEqual([copy.leads.title, copy.title]);

    answers = { "/api/cohorts": MARKED };
    const answer = hold();
    leadsHeld = answer.promise;
    await press(buttonIn(page, states.retry));
    expect(titles()).toEqual([copy.leads.title]);
    await answer.letGo();
    expect(titles()).toEqual([copy.leads.title, copy.title]);
    expect(page.textContent).toContain("Booked, never paid");
  });

  it("say when they cannot be read, and stay while they are read again", async () => {
    answers = { "/api/cohorts": undefined };
    await show();
    expect(titles()).toEqual([copy.leads.title, copy.title]);
    expect(page.textContent).toContain(states.failed);

    const { promise, letGo } = hold();
    held = promise;
    answers = { "/api/cohorts": MARKED };
    await press(buttonIn(page, states.retry));
    expect(titles()).toEqual([copy.leads.title, copy.title]);
    await letGo();
    expect(page.textContent).toContain("Booked, never paid");
  });
});
