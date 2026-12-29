// The eight things the console takes off with a press and puts back with Undo (apps/ops/src/lib/put-back.ts;
// docs/decisions/0478-what-is-taken-off-is-put-back.md): what each Undo sends, and what is said where it can't be put back or
// nothing answered. The API here keeps whether the thing is on, as the real one does. Every name and number is made up.

import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putBack, saveFresh, type VisitDiscountCode } from "../../apps/ops/src/api.ts";
import { CareTeam } from "../../apps/ops/src/care/CareTeam.tsx";
import { ClientAlerts } from "../../apps/ops/src/clients/ClientAlerts.tsx";
import { StaffNotes } from "../../apps/ops/src/clients/StaffNotes.tsx";
import { CodeLines } from "../../apps/ops/src/clients/VisitCode.tsx";
import { care } from "../../apps/ops/src/content/care.ts";
import { clientAlerts, staffNotes } from "../../apps/ops/src/content/client-notes.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { PUT_BACK } from "../../apps/ops/src/content/common.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { spend } from "../../apps/ops/src/content/spend.ts";
import { supplyPlan } from "../../apps/ops/src/content/supply-plan.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { DiscountCodes } from "../../apps/ops/src/discount-codes/DiscountCodes.tsx";
import { SpendScreen } from "../../apps/ops/src/spend/SpendScreen.tsx";
import { EventsPanel, type Calendar } from "../../apps/ops/src/supply-plan/DemandEvents.tsx";
import { Leave } from "../../apps/ops/src/technicians/TechnicianLeave.tsx";
import { DISCOUNT_CODES } from "../../e2e/ops/fixtures/settings.ts";
import { SANDEEP_LEAVE } from "../../e2e/ops/fixtures/technicians.ts";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { SAID, TOO_LATE } from "../../packages/ui/words.ts";
import { fullDate } from "../../packages/web-kit/dates.ts";
import { plainDate } from "../../packages/web-kit/plain-date.ts";
import { contractChecked, olderApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

// The labels below are read as this file loads, and leave a day's year out of this one.
vi.hoisted(() => vi.useFakeTimers({ now: new Date("2027-09-21T06:00:00Z"), toFake: ["Date"] }));
vi.mock("../../apps/ops/src/lib/access.ts", () => ({
  useAccess: () => ({ mayCall: () => true }),
  useMayCall: () => ({ has: () => true }),
}));
drawMessages(oneUndo(putBack, saveFresh));

const CLIENT = "22000000-0000-4000-8000-000000000001";
const ID = "7b0c8e3a-4d59-4a6b-8c7d-2e3f4a5b6c7d";
const USE = "7b0c8e3a-4d59-4a6b-8c7d-2e3f4a5b6c7e";
const AT = "2027-09-20T05:00:00.000Z";

const [WEDDING] = DISCOUNT_CODES.codes;
const [PERIOD] = SANDEEP_LEAVE.leave;
if (WEDDING === undefined || PERIOD === undefined) throw new Error("the fixtures have none");

const EVENT = { id: ID, name: "Wedding season", city: "Gurgaon", starts_on: "2027-11-01", ends_on: "2027-11-30" };
const calendar = (isOn: boolean) => ({ events: isOn ? [{ ...EVENT, uplift_percent: 25 }] : [], cities: ["Gurgaon"] });
const notes = (isOn: boolean) => ({
  notes: isOn ? [{ id: ID, body: "Prefers mornings.", written_by: "priya@maneman.test", written_at: AT }] : [],
});
const alerts = (isOn: boolean) => ({
  alerts: isOn
    ? [
        {
          id: ID,
          body: "Allergic to latex.",
          written_at: AT,
          raised_by: { kind: "staff", staff: "priya@maneman.test" },
        },
      ]
    : [],
});
const LEAVE_GONE = { email: "ravi@maneman.test", from: "2027-10-20", to: "2027-10-22", leave_type: "sick" };
const team = (isOn: boolean) => ({
  team: [
    {
      ...{ email: "ravi@maneman.test", on_team: true, name: null, clients: 3, weekly_off: [], off_today: false },
      ...{ covered_by: null, on_shift_since: null, day_off: false, open_chats: 1, alert_devices: 2 },
      leave: isOn ? [{ id: ID, from: LEAVE_GONE.from, to: LEAVE_GONE.to }] : [],
    },
  ],
  me: "ravi@maneman.test",
});
const SPENT = {
  ...{ id: ID, month: "2027-08", spent_date: "2027-08-14", city: "Gurgaon", channel: "partner", campaign: null },
  ...{ amount: 2_500_000, note: null, source: "manual", link_id: null, cost_line: null, entered_at: AT },
  entered_by: "growth@maneman.test",
};
const spent = (isOn: boolean) => ({
  entries: isOn ? [SPENT] : [],
  ...{ cities: ["Gurgaon"], channels: ["partner"], first_day: "2026-09-01", today: "2027-09-21" },
});
const codes = (isOn: boolean) => ({
  ...DISCOUNT_CODES,
  codes: [{ ...WEDDING, switched_off: isOn ? null : { by: "ops@maneman.test", at: AT } }],
});

const CODE: VisitDiscountCode = { code: "TENPC", amount_off: 20_000, given_by: "ops" };
/** The visit's line, its code as the page holds it. */
function OnVisit() {
  const [code, setCode] = useState<VisitDiscountCode | null>(CODE);
  const visit = { id: ID, date: "2027-09-25", price_open: true, requested_code: null, discount_code: code };
  return createElement(CodeLines, {
    visit: visit as never,
    personId: CLIENT,
    onCode: (_id, now) => {
      setCode(now);
    },
  });
}
function Events() {
  const [now, setNow] = useState<Calendar>(calendar(true));
  return createElement(EventsPanel, { calendar: now, onCalendar: setNow });
}

interface Case {
  readonly what: string;
  readonly draws: ReactElement;
  /** Pressed before the way to take it off is in view. */
  readonly opens?: string;
  readonly press: string;
  /** What is said as it goes; `named`, how a refused Undo begins. */
  readonly says: string;
  readonly named: string;
  readonly list: string;
  /** What the list answers, with the thing on it or not. */
  readonly listed: (isOn: boolean) => unknown;
  readonly off: readonly [string, unknown];
  readonly back: string;
  /** What the restore sends, and what it answers where that is more than a 204. */
  readonly sends?: unknown;
  readonly answers?: (isOn: boolean) => unknown;
  /** Its route has no reason to refuse one still taken off. */
  readonly neverChanged?: true;
}

const LEAVE_PATH = `/api/technicians/t-1/leave`;
const CASES: readonly Case[] = [
  {
    what: "spend",
    draws: createElement(SpendScreen),
    press: spend.removeLabel(fullDate("2027-08-14"), "Gurgaon", "Rs. 25,000"),
    ...{ says: SAID.removed, named: fullDate("2027-08-14") },
    ...{ list: "/api/spend", listed: spent, off: [`/api/spend/${ID}/remove`, { ok: true }] },
    back: `/api/spend/${ID}/restore`,
  },
  {
    what: "an event",
    draws: createElement(Events),
    press: supplyPlan.events.remove(EVENT.name),
    ...{ says: supplyPlan.events.removed, named: EVENT.name },
    ...{ list: "/api/demand-events", listed: calendar, off: [`/api/demand-events/${ID}/remove`, calendar(false)] },
    ...{ back: `/api/demand-events/${ID}/restore`, answers: calendar },
  },
  {
    what: "a note",
    draws: createElement(StaffNotes, { clientId: CLIENT }),
    press: staffNotes.takeOff,
    ...{ says: SAID.removed, named: "Prefers mornings." },
    ...{ list: `/api/clients/${CLIENT}/notes`, listed: notes },
    off: [`/api/clients/${CLIENT}/notes/${ID}/take-off`, notes(false)],
    ...{ back: `/api/clients/${CLIENT}/notes/${ID}/restore`, answers: notes },
  },
  {
    what: "an alert",
    draws: createElement(ClientAlerts, { clientId: CLIENT }),
    press: clientAlerts.takeOff,
    ...{ says: SAID.removed, named: "Allergic to latex." },
    ...{ list: `/api/clients/${CLIENT}/alerts`, listed: alerts },
    off: [`/api/clients/${CLIENT}/alerts/${ID}/take-off`, alerts(false)],
    ...{ back: `/api/clients/${CLIENT}/alerts/${ID}/restore`, answers: alerts, neverChanged: true },
  },
  {
    what: "a code on a visit",
    draws: createElement(OnVisit),
    press: clients.visits.code.removeLabel(plainDate("2027-09-25")),
    ...{ says: SAID.removed, named: CODE.code },
    ...{ list: "", listed: () => null, off: [`/api/visits/${ID}/discount-code/remove`, { use: USE }] },
    ...{ back: `/api/visits/${ID}/discount-code/restore`, sends: { use: USE } },
  },
  {
    what: "a technician's leave",
    draws: createElement(Leave, { technician: { id: "t-1", name: "Sandeep Yadav" } as never }),
    press: technicians.leave.takeLabel(technicians.leave.period(PERIOD.from, PERIOD.to), "Sandeep Yadav"),
    ...{ says: SAID.removed, named: technicians.leave.period(PERIOD.from, PERIOD.to) },
    ...{ list: LEAVE_PATH, listed: (isOn) => ({ leave: isOn ? [PERIOD] : [] }) },
    off: [`${LEAVE_PATH}/${PERIOD.id}/cancel`, { cancelled: true }],
    ...{ back: `${LEAVE_PATH}/${PERIOD.id}/restore`, answers: () => ({ jobs: [] }) },
  },
  {
    what: "a Care member's leave",
    draws: createElement(CareTeam),
    opens: care.team.open("ravi@maneman.test"),
    press: care.team.takeBackLabel(care.team.period(LEAVE_GONE.from, LEAVE_GONE.to)),
    ...{ says: SAID.removed, named: care.team.period(LEAVE_GONE.from, LEAVE_GONE.to) },
    ...{ list: "/api/care-team", listed: team },
    off: [`/api/care-team/leave/${ID}/delete`, { ok: true, leave: LEAVE_GONE }],
    ...{ back: `/api/care-team/leave/${ID}/restore`, sends: LEAVE_GONE },
  },
  {
    what: "a code switched off",
    draws: createElement(DiscountCodes),
    opens: settings.discountCodes.open(WEDDING.code),
    press: settings.discountCodes.switching.label(WEDDING.code),
    ...{ says: settings.discountCodes.switchedOff, named: WEDDING.code },
    ...{ list: "/api/discount-codes", listed: codes, off: [`/api/discount-codes/${WEDDING.id}/off`, null] },
    ...{ back: `/api/discount-codes/${WEDDING.id}/on`, neverChanged: true },
  },
];

let page: HTMLElement;
let root: Root;
let sent: { readonly path: string; readonly body: unknown }[];
let isOn: boolean;
/** The restore's next answers, before it is carried out as the API would. */
let restores: (() => Response | Promise<Response>)[];
/** A removal answered as an API a release behind would. */
let older: Response | null;

const refused = (code: string, status: number) =>
  Response.json({ error: { code, request_id: "r", fields: [] } }, { status });
const reply = (body: unknown) => (body === null ? new Response(null, { status: 204 }) : Response.json(body));

function api(each: Case, path: string, method: string): Response | Promise<Response> | undefined {
  if (method === "GET") return path.split("?")[0] === each.list ? reply(each.listed(isOn)) : undefined;
  if (path === each.off[0]) {
    isOn = false;
    return older ?? reply(each.off[1]);
  }
  if (path !== each.back) return undefined;
  const next = restores.shift();
  if (next !== undefined) return next();
  if (isOn) return refused("not_found", 404);
  isOn = true;
  return reply(each.answers?.(true) ?? null);
}

async function draw(each: Case): Promise<void> {
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      const method = init.method ?? "GET";
      if (method !== "GET") {
        sent.push({ path: url, body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : null });
      }
      return api(each, url, method);
    }),
  );
  await act(async () => {
    root.render(each.draws);
    await answered();
  });
  if (each.opens !== undefined) await press(each.opens);
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => each.closest("[hidden]") === null && (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
async function press(name: string): Promise<void> {
  const found = button(name);
  if (found === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    found.click();
    await answered();
  });
}
/** What the message at the foot says, none once it is on its way out. */
const said = () =>
  (document.querySelector("[data-messages] :not([data-going]):not([data-going] *)")?.textContent ?? "").replaceAll(
    "\u00a0",
    " ",
  );
const caseOf = (what: string): Case => {
  const found = CASES.find((each) => each.what === what);
  if (found === undefined) throw new Error(`no case ${what}`);
  return found;
};
const NOTE = caseOf("a note");
const lost = () => Promise.reject(new TypeError("offline"));

beforeEach(() => {
  vi.setSystemTime(new Date("2027-09-21T06:00:00Z"));
  openDialogsAsJsdomCan();
  [sent, restores, isOn, older] = [[], [], true, null];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

describe.each(CASES)("$what taken off", (each) => {
  it("goes with one press, and Undo puts back that very one", async () => {
    await draw(each);
    await press(each.press);
    expect(sent.map(({ path }) => path)).toEqual([each.off[0]]);
    expect(said()).toContain(each.says);

    await press(SAID.undo);
    expect(sent.slice(1)).toEqual([{ path: each.back, body: each.sends ?? null }]);
    expect(isOn).toBe(true);
    expect(said()).toBe("");
  });

  it("that can't be put back is said by its name, with no Undo left", async () => {
    await draw(each);
    await press(each.press);
    restores = [() => (each.neverChanged === true ? refused("not_found", 404) : refused("not_changeable", 409))];
    await press(SAID.undo);
    expect(said()).toContain(PUT_BACK.not_changeable);
    expect(said()).toContain(each.named.replaceAll("\u00a0", " "));
    expect(button(SAID.again)).toBeUndefined();
    expect(button(SAID.undo)).toBeUndefined();
  });

  it("whose removal was refused offers no Undo", async () => {
    const isRefused = { ...each, off: ["", null] as const };
    vi.stubGlobal("fetch", undefined);
    await draw({ ...isRefused });
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () => refused("not_permitted", 403)),
    );
    await press(each.press);
    expect(button(SAID.undo)).toBeUndefined();
    expect(isOn).toBe(true);
  });
});

describe("an Undo nothing answered", () => {
  const undoLost = async () => {
    await draw(NOTE);
    await press(NOTE.press);
    restores = [lost];
    await press(SAID.undo);
    expect(said()).toContain(PUT_BACK.unconfirmed);
    expect(said()).toContain(NOTE.named);
  };

  it("is offered again, and puts it back", async () => {
    await undoLost();
    await press(SAID.again);
    expect([isOn, said()]).toEqual([true, ""]);
    expect(page.textContent).toContain("Prefers mornings.");
  });

  it("but was carried out is done, once the list shows it back", async () => {
    await undoLost();
    isOn = true;
    await press(SAID.again);
    expect(said()).toBe("");
    expect(sent.filter(({ path }) => path === NOTE.back)).toHaveLength(2);
  });

  it("and which has gone since can't be put back", async () => {
    await undoLost();
    restores = [() => refused("not_found", 404)];
    await press(SAID.again);
    expect(said()).toContain(PUT_BACK.not_found);
    expect(button(SAID.again)).toBeUndefined();
  });

  it("is too late to be tried again after its minute", async () => {
    await undoLost();
    vi.setSystemTime(new Date("2027-09-21T06:01:01Z"));
    await press(SAID.again);
    expect(said()).toContain(TOO_LATE);
    expect(sent.filter(({ path }) => path === NOTE.back)).toHaveLength(1);
  });
});

it.each(["a code on a visit", "a Care member's leave"])(
  "%s taken off by an API a release behind is said, with no Undo",
  async (what) => {
    const each = caseOf(what);
    older = olderApi(what === "a code on a visit" ? new Response(null, { status: 204 }) : Response.json({ ok: true }));
    await draw(each);
    await press(each.press);
    expect(said()).toContain(SAID.removed);
    expect(button(SAID.undo)).toBeUndefined();
  },
);
