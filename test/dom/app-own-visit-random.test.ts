// The sheets that change a visit or note it (apps/app/src/home/VisitCard.tsx), in random orders of presses, of answers that
// come late, are refused or are lost, and of Home drawn again meanwhile with another visit or the same. Whatever the order:
// one sheet is open at most, all it asks and sends is of the visit it was opened on, by that visit's own day; the page's
// reads are held while it is open and never after; and a note is shown on the visit it was kept on alone.

import { areReadsHeld } from "@maneman/ui/useLoad";
import { act, createElement, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { booking, change, errors, home, note } from "../../apps/app/src/content.ts";
import { VisitCard } from "../../apps/app/src/home/VisitCard.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { randomOf } from "./app-home-network.ts";
import { minutesFromNow } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const FRIDAY = "b1000000-0000-4000-8000-000000000001";
const MONDAY = "b1000000-0000-4000-8000-000000000002";
const DATES: Readonly<Record<string, string>> = { [FRIDAY]: "2027-03-05", [MONDAY]: "2027-03-08" };
const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  // A browser says so as a dialog closes.
  Reflect.set(HTMLDialogElement.prototype, "close", function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  });
  window.history.replaceState(null, "");
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;

  // The notes as the API has them, and what is still to be answered.
  const notes = new Map<string, string>();
  let waiting: { readonly url: string; readonly body: string; readonly answer: (response: Response) => void }[] = [];
  let asked: { readonly url: string; readonly body: string }[] = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url, init) => {
      if (url === "/api/me") return refusal("unavailable", 503);
      const body = typeof init.body === "string" ? init.body : "{}";
      asked.push({ url, body });
      return new Promise<Response>((answer) => {
        waiting.push({ url, body, answer });
      });
    }),
  );
  const answerTo = ({ url, body }: { url: string; body: string }): Response => {
    const id = url.includes(FRIDAY) ? FRIDAY : MONDAY;
    const way = pick(["answered", "answered", "answered", "refused", "lost"]);
    if (way === "lost") return refusal("internal_error", 500);
    const sent = JSON.parse(body) as { confirm?: boolean; note?: string };
    if (sent.note !== undefined) {
      if (way === "refused") return refusal("not_changeable", 409);
      notes.set(id, sent.note);
      return Response.json({ note: sent.note, noted_at: "2027-03-04T06:00:00.000Z" });
    }
    if (way === "refused") return refusal(sent.confirm === true ? "terms_changed" : "not_changeable", 409);
    const both = {
      ...{ visit_id: id, type: "service", notice: "free", notice_hours: 24, free_until: minutesFromNow(60) },
      ...{ paid: 0, credit: null },
    };
    if (url.endsWith("/reschedule"))
      return Response.json({ ...both, cost: "free", price: { amount: 0, amount_ex_gst: 0, gst_percent: 0 } });
    const terms = { refund: 0, kept: 0, destination: null, cancelled: sent.confirm === true, refund_pending: false };
    return Response.json({ ...both, ...terms }, { status: sent.confirm === true ? 202 : 200 });
  };

  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  onTestFinished(async () => {
    act(() => {
      root.unmount();
    });
    await historySettled();
    page.remove();
    expect(areReadsHeld(), `${at()}: reads held past the page`).toBe(false);
  });
  const me = { credits: null, booking: { self_serve_kinds: ["service"] } };
  const session = { me, offline: false, refresh: vi.fn() } as unknown as ContextType<typeof SessionContext>;
  let shown = FRIDAY;
  const draw = (id: string) => {
    shown = id;
    const visit = {
      ...{ id, type: "service", service: null, status: "scheduled", stage: "booked", date: DATES[id] },
      ...{ starts_at: `${DATES[id] ?? ""}T06:30:00.000Z`, arrives_by: `${DATES[id] ?? ""}T07:00:00.000Z` },
      ...{ length_minutes: 90, place: "Gurgaon 122018", technician: null, technician_pending: false },
      ...{ client_note: notes.get(id) ?? null, add_ons: [], one_visit: null, pay_at_visit: null, paid: false },
      ...{ covered: null, proposed_move: null, latest_update: null, waits_until: null, step: null },
      ...{ fit_approval: null, sign_off: null, hours: null },
    } as never;
    act(() => {
      root.render(createElement(SessionContext, { value: session }, createElement(VisitCard, { visit })));
    });
  };
  draw(FRIDAY);

  const open = () => [...document.querySelectorAll("dialog[open]")];
  const button = (words: string) =>
    [...(open().at(-1) ?? page).querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => (each.getAttribute("aria-label") ?? each.textContent).trim() === words && !each.disabled,
    );
  const IN_SHEET = [change.move.cancelInstead, change.cancel.confirm, change.cancel.keep, errors.retry, note.save];
  let wrote = 0;
  const type = () => {
    const box = document.querySelector("textarea");
    if (box === null) return;
    wrote += 1;
    Reflect.set(HTMLTextAreaElement.prototype, "value", `Note ${String(wrote)}, begun on ${opened}`, box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  };

  let opened = "";
  for (let turn = 0; turn < 22; turn += 1) {
    const isOpen = open().length > 0;
    const can = isOpen
      ? [...IN_SHEET, ...IN_SHEET, booking.close].filter((words) => button(words) !== undefined)
      : [home.reschedule, home.note].filter((words) => button(words) !== undefined);
    const name = pick([...can, ...can, ...(waiting.length > 0 ? ["answer", "answer", "answer"] : []), "another drawn"]);
    names.push(name);
    if (name === "another drawn") draw(pick([FRIDAY, MONDAY]));
    else if (name === "answer") {
      const next = waiting.shift();
      if (next !== undefined) next.answer(answerTo(next));
    } else {
      if (!isOpen) [opened, asked] = [shown, []];
      act(() => {
        if (name === note.save) type();
      });
      act(() => button(name)?.click());
    }
    await answered();
    await answered();
    if (open().length === 0 && isOpen) await historySettled();

    expect(open().length, `${at()}: more than one sheet`).toBeLessThanOrEqual(1);
    expect(areReadsHeld(), `${at()}: reads held`).toBe(open().length > 0);
    for (const each of asked) {
      expect(each.url, `${at()}: asked of another visit`).toContain(opened);
      const { date } = JSON.parse(each.body) as { date?: string };
      if (date !== undefined) expect(date, `${at()}: another visit's day`).toBe(DATES[opened]);
    }
    const other = shown === FRIDAY ? MONDAY : FRIDAY;
    if (open().length === 0)
      expect(page.textContent, `${at()}: another visit's note`).not.toContain(`begun on ${other}`);
    if (open().length > 0) continue;
    // Answered after its sheet has gone, an answer is still of the visit asked.
    waiting = waiting.filter(({ url }) => url.includes(opened));
  }
}

it.each(Array.from({ length: 100 }, (_, at) => at + 1))("a sheet stays on the visit it was opened on: order %i", live);
