// The sheets that move or cancel a visit, or keep a note on it (apps/app/src/home/VisitCard.tsx), are of the visit they
// were opened on. Home read again meanwhile may draw another as the next, or none: the sheet stays on its own until it
// closes, and the reads that would draw its card anew wait for that.

import { areReadsHeld } from "@maneman/ui/useLoad";
import { plainDay } from "@maneman/web-kit/plain-date";
import { act, createElement, type ContextType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { booking, change, home, note } from "../../apps/app/src/content.ts";
import { LiveCard } from "../../apps/app/src/home/LiveCard.tsx";
import { Actions, VisitCard } from "../../apps/app/src/home/VisitCard.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { minutesFromNow } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const said = vi.hoisted((): string[] => []);
vi.mock("@maneman/ui/say", async (original) => ({
  ...(await original<typeof import("@maneman/ui/say")>()),
  say: ({ words }: { words: string }) => said.push(words),
}));

const FRIDAY = "b1000000-0000-4000-8000-000000000001";
const MONDAY = "b1000000-0000-4000-8000-000000000002";
const visit = (id: string) => ({
  ...{ id, type: "service" as const, name: "Service visit", message: "" },
  date: id === FRIDAY ? "2027-03-05" : "2027-03-08",
});
const both = (id: string) => ({
  ...{ visit_id: id, type: "service", notice: "free", notice_hours: 24, free_until: minutesFromNow(60) },
  ...{ paid: 0, credit: null },
});
const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });

let page: HTMLDivElement;
let root: Root;
/** The answers held back, let through one at a time. */
let waiting: ((response: Response) => void)[];
/** The addresses asked, but for whose Home it is. */
let asked: string[];

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  window.history.replaceState(null, "");
  [waiting, asked, said.length] = [[], [], 0];
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url) =>
      url === "/api/me"
        ? refusal("unavailable", 503)
        : new Promise<Response>((resolve) => {
            asked.push(url);
            waiting.push(resolve);
          }),
    ),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const me = { credits: null, booking: { self_serve_kinds: ["service"] } };
const refresh = vi.fn();
const session = { me, offline: false, refresh } as unknown as ContextType<typeof SessionContext>;
const drawn = (what: ReactNode) => {
  act(() => {
    root.render(createElement(SessionContext, { value: session }, what));
  });
};
/** Home's next visit, or one that can be neither changed nor noted. */
const next = (id: string | null) => {
  const changing = id === null ? null : visit(id);
  const noting = id === null ? null : { visitId: id, technician: null, note: null };
  drawn(createElement(Actions, { what: "Service visit", date: "", changing, noting }));
};
const summary = (id: string) =>
  ({
    ...{ id, type: "service", service: null, status: "scheduled", stage: "booked", date: visit(id).date },
    ...{ starts_at: `${visit(id).date}T06:30:00.000Z`, arrives_by: `${visit(id).date}T07:00:00.000Z` },
    ...{ length_minutes: 90, place: "Gurgaon 122018", technician: null, technician_pending: false, client_note: null },
    ...{ add_ons: [], one_visit: null, pay_at_visit: null, paid: false, covered: null, proposed_move: null },
    ...{ latest_update: null, waits_until: null, step: null, fit_approval: null, sign_off: null, hours: null },
  }) as never;
const card = (id: string) => createElement(VisitCard, { visit: summary(id) });
const press = async (words: string) => {
  const button = [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === words);
  if (button === undefined) throw new Error(`no "${words}" to press`);
  act(() => {
    button.click();
  });
  await answered();
};
const cross = async () => {
  act(() => {
    const sheet = document.querySelector("dialog[open]");
    sheet?.querySelector<HTMLElement>(`[aria-label="${booking.close}"]`)?.click();
    // As a browser says once it has closed one, which jsdom does not.
    sheet?.dispatchEvent(new Event("close"));
  });
  await historySettled();
  await answered();
};
const typed = async (words: string) => {
  const box = document.querySelector("textarea");
  if (box === null) throw new Error("nowhere to type");
  act(() => {
    Reflect.set(HTMLTextAreaElement.prototype, "value", words, box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await answered();
};
const comes = async (response: Response) => {
  waiting.shift()?.(response);
  await answered();
  await answered();
};
const sheets = () => [...document.querySelectorAll("dialog[open]")].map((each) => each.textContent);
/** The sheet asking what to do of one visit. */
const of = (id: string): unknown =>
  expect.stringContaining(change.move.title(visit(id).name, plainDay(visit(id).date)));
const free = { cost: "free", price: { amount: 0, amount_ex_gst: 0, gst_percent: 0 } };
const terms = (id: string, cancelled: boolean) => ({
  ...{ ...both(id), refund: 0, kept: 0, destination: null },
  ...{ cancelled, refund_pending: false },
});

/** Friday's cancel pressed and on its way, as Home is read again and Monday's is the next. */
async function pressedThenMonday() {
  next(FRIDAY);
  await press(home.reschedule);
  await comes(Response.json({ ...both(FRIDAY), ...free }));
  await press(change.move.cancelInstead);
  await comes(Response.json(terms(FRIDAY, false)));
  await press(change.cancel.confirm);
  next(MONDAY);
  await answered();
}

it("stays on the visit it was opened on, though the page comes to show the next, or none", async () => {
  next(FRIDAY);
  await press(home.reschedule);
  next(MONDAY);
  await comes(Response.json({ ...both(FRIDAY), ...free }));
  expect(sheets()).toEqual([of(FRIDAY)]);
  next(null);
  await answered();
  expect(sheets()).toEqual([of(FRIDAY)]);
});

it("asks again of its own visit where a cancel's terms changed under it", async () => {
  await pressedThenMonday();
  await comes(refusal("terms_changed", 409));
  await comes(Response.json({ ...terms(FRIDAY, false), notice: "late" }));
  expect(sheets()).toEqual([expect.stringContaining(change.termsChanged)]);
  expect(asked.at(-1)).toContain(FRIDAY);
  expect(said).toEqual([]);
});

it("says a cancel is done, by its own day, and opens on the next visit only as it is pressed", async () => {
  await pressedThenMonday();
  await comes(Response.json(terms(FRIDAY, true), { status: 202 }));
  expect([said, sheets()]).toEqual([[change.cancel.doneLine(change.visit("Friday"))], []]);
  await press(home.reschedule);
  expect(asked.at(-1)).toContain(MONDAY);
  await comes(Response.json({ ...both(MONDAY), ...free }));
  expect(sheets()).toEqual([of(MONDAY)]);
});

it("holds the page's reads while it is open, and lets go as it closes or its page is left", async () => {
  next(FRIDAY);
  expect(areReadsHeld()).toBe(false);
  await press(home.reschedule);
  expect(areReadsHeld()).toBe(true);
  await comes(refusal("not_changeable", 409));
  await cross();
  expect(areReadsHeld()).toBe(false);
  await press(home.note);
  expect(areReadsHeld()).toBe(true);
  act(() => {
    root.render(null);
  });
  expect(areReadsHeld()).toBe(false);
});

it("keeps a note on the visit it was begun on, and shows it on that one alone", async () => {
  drawn(card(FRIDAY));
  await press(home.note);
  drawn(card(MONDAY));
  await typed("The lift is out.");
  await press(note.save);
  expect(asked.at(-1)).toContain(FRIDAY);
  await comes(Response.json({ note: "The lift is out.", noted_at: "2027-03-04T06:00:00.000Z" }));
  expect(page.textContent).not.toContain("The lift is out.");
  drawn(card(FRIDAY));
  expect(page.textContent).toContain(note.shown("The lift is out."));
});

it("has the visit day's own reading wait while a sheet is open over it", async () => {
  vi.useFakeTimers({ now: new Date("2027-03-05T04:00:00Z"), toFake: ["Date", "setInterval", "clearInterval"] });
  refresh.mockClear();
  drawn(createElement(LiveCard, { visit: summary(FRIDAY), label: { id: "next" }, ownPatch: null }));
  vi.advanceTimersByTime(30_000);
  expect(refresh).toHaveBeenCalledTimes(1);
  await press(home.note);
  vi.advanceTimersByTime(90_000);
  expect(refresh).toHaveBeenCalledTimes(1);
  await cross();
  vi.advanceTimersByTime(30_000);
  expect(refresh).toHaveBeenCalledTimes(2);
});
