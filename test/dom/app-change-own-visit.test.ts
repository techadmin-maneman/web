// The sheet that moves or cancels a visit (apps/app/src/home/VisitCard.tsx, `Actions`) is of the visit it was opened on.
// Home read again meanwhile may draw another as the next: the sheet goes with its visit, and what a press on it comes to
// is never drawn over, nor closes, the other one's.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { change, home } from "../../apps/app/src/content.ts";
import { Actions } from "../../apps/app/src/home/VisitCard.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { minutesFromNow } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const said = vi.hoisted((): string[] => []);
vi.mock("../../packages/ui/say.ts", async (original) => ({
  ...(await original<typeof import("../../packages/ui/say.ts")>()),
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

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  window.history.replaceState(null, "");
  [waiting, said.length] = [[], 0];
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url) =>
      url === "/api/me"
        ? refusal("unavailable", 503)
        : new Promise<Response>((resolve) => {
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
});

const me = { credits: null, booking: { self_serve_kinds: ["service"] } };
const session = { me, offline: false, refresh: vi.fn() } as unknown as ContextType<typeof SessionContext>;
const next = (id: string) => {
  act(() => {
    root.render(
      createElement(
        SessionContext,
        { value: session },
        createElement(Actions, { what: "Service visit", date: visit(id).date, changing: visit(id), noting: null }),
      ),
    );
  });
};
const press = async (words: string) => {
  const button = [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === words);
  if (button === undefined) throw new Error(`no "${words}" to press`);
  act(() => {
    button.click();
  });
  await answered();
};
const comes = async (response: Response) => {
  waiting.shift()?.(response);
  await answered();
  await answered();
};
const sheets = () => [...document.querySelectorAll("dialog[open]")].map((each) => each.textContent);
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

it("goes with its visit while its terms are on their way", async () => {
  next(FRIDAY);
  await press(home.reschedule);
  expect(sheets()).toHaveLength(1);
  next(MONDAY);
  await answered();
  expect(sheets()).toEqual([]);
  await comes(Response.json({ ...both(FRIDAY), ...free }));
  expect(sheets()).toEqual([]);
});

it("draws no answer of a cancel over the next visit", async () => {
  await pressedThenMonday();
  expect(sheets()).toEqual([]);
  await comes(refusal("terms_changed", 409));
  await comes(Response.json(terms(FRIDAY, false)));
  expect([sheets(), said]).toEqual([[], []]);
});

it("says a cancel is done, by its own day, and leaves the other visit's sheet up", async () => {
  await pressedThenMonday();
  await press(home.reschedule);
  expect(sheets()).toHaveLength(1);
  await comes(Response.json(terms(FRIDAY, true), { status: 202 }));
  expect(said).toEqual([change.cancel.doneLine(change.visit("Friday"))]);
  expect(sheets()).toHaveLength(1);
  await comes(Response.json({ ...both(MONDAY), ...free }));
  expect(sheets()[0]).toContain(change.move.cancelInstead);
});
