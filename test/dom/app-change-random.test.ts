// Moving or cancelling a visit (apps/app/src/booking/ChangeSheet.tsx), in random orders of presses and of what the API
// makes of them: a cancel answered, one whose answer is lost before it landed, after, or long before it lands, the terms
// not loading, the notice beginning meanwhile, and the visit moved to another day or cancelled by us meanwhile. Whatever the
// order, one press sends one cancel, on the terms and for the day it was drawn with; one moved since is never cancelled; it
// is said to be cancelled only where the API said so; and the sheet closes as "nothing changed" only where nothing can have.

import { act, createElement, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { ChangeSheet, type VisitChange } from "../../apps/app/src/booking/ChangeSheet.tsx";
import { booking, change, errors } from "../../apps/app/src/content.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { randomOf } from "./app-home-network.ts";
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
/** Picking the new time is a sheet of its own: here, what it closes with. */
vi.mock("../../apps/app/src/booking/BookingSheet.tsx", () => ({
  BookingSheet: ({ onClose }: { onClose: (moved: boolean) => void }) =>
    createElement(
      "dialog",
      { open: true },
      ...[true, false].map((moved) =>
        createElement(
          "button",
          {
            key: String(moved),
            onClick: () => {
              onClose(moved);
            },
          },
          moved ? "Moved" : "Not picked",
        ),
      ),
    ),
}));

const VISIT = "b1000000-0000-4000-8000-000000000001";
const DAY = "2027-03-05";
const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });
const LOST = () => refusal("internal_error", 500);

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
  said.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;

  // The visit as the API has it, and what it was sent.
  let isBooked = true as boolean;
  let day = DAY;
  let notice: "free" | "late" = "free";
  let isLanding = false as boolean;
  const sent: unknown[] = [];
  // What the app was told of its own cancels.
  let isToldDone = false as boolean;
  let isUnsure = false as boolean;

  const both = () => ({
    ...{ visit_id: VISIT, type: "service", notice, notice_hours: 24, free_until: minutesFromNow(60) },
    ...{ paid: 200_000, credit: null },
  });
  const terms = (cancelled: boolean) => ({
    ...both(),
    ...(notice === "free" ? { refund: 200_000, kept: 0 } : { refund: 0, kept: 200_000 }),
    ...{ destination: "upi", cancelled, refund_pending: false },
  });
  const read = (body: object) => {
    if (pick(["read", "read", "read", "lost"]) === "lost") return LOST();
    return isBooked ? Response.json(body) : refusal("not_changeable", 409);
  };
  // Told that the visit moved, which closes the sheet with that said.
  let isToldMoved = false as boolean;
  const cancel = (asked: unknown, date: unknown) => {
    sent.push(asked);
    expect(date, `${at()}: for the day it was drawn with`).toBe(DAY);
    if (!isBooked) {
      isUnsure = true;
      return refusal("not_changeable", 409);
    }
    if (date !== day) {
      [isUnsure, isToldMoved] = [true, true];
      return refusal("visit_day_changed", 409);
    }
    if (asked !== notice) return refusal("terms_changed", 409);
    const way = pick(["answered", "lost before", "lost after", "lands later"]);
    if (way === "answered") {
      [isBooked, isToldDone] = [false, true];
      return Response.json(terms(true), { status: 202 });
    }
    isUnsure = true;
    if (way === "lost after") isBooked = false;
    if (way === "lands later") isLanding = true;
    return LOST();
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url, init) => {
      if (url === "/api/me") return refusal("unavailable", 503);
      if (url.endsWith("/reschedule"))
        return read({ ...both(), cost: "free", price: { amount: 0, amount_ex_gst: 0, gst_percent: 0 } });
      const body = JSON.parse(init.body as string) as { confirm: boolean; notice?: string; date?: string };
      return body.confirm ? cancel(body.notice, body.date) : read(terms(false));
    }),
  );

  const closed: VisitChange[] = [];
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  onTestFinished(async () => {
    act(() => {
      root.unmount();
    });
    await historySettled();
    page.remove();
  });
  const session = { me: { credits: null }, refresh: vi.fn() } as unknown as ContextType<typeof SessionContext>;
  const start = pick(["move", "cancel"] as const);
  act(() => {
    root.render(
      createElement(
        SessionContext,
        { value: session },
        createElement(ChangeSheet, {
          visit: { id: VISIT, type: "service", name: "Service visit", date: DAY, message: "" },
          start,
          onClose: (did) => closed.push(did),
        }),
      ),
    );
  });
  await answered();

  const button = (words: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("dialog[open] button")].find(
      (each) => (each.getAttribute("aria-label") ?? each.textContent).trim() === words,
    );
  let [presses, hasMoved] = [0, false];
  const yes = async (words: string, on: string) => {
    presses += 1;
    act(() => button(words)?.click());
    await answered();
    expect(sent.length, `${at()}: one press, one cancel`).toBe(presses);
    expect(sent.at(-1), `${at()}: on the terms it was drawn with`).toBe(on);
  };
  const tap = (words: string) => async () => {
    act(() => button(words)?.click());
    await answered();
  };
  const onScreen: Readonly<Record<string, () => Promise<void>>> = {
    [change.move.cancelInstead]: tap(change.move.cancelInstead),
    [change.move.pick]: tap(change.move.pick),
    Moved: () => {
      hasMoved = true;
      return tap("Moved")();
    },
    "Not picked": tap("Not picked"),
    [errors.retry]: tap(errors.retry),
    [change.cancel.confirm]: () => yes(change.cancel.confirm, "free"),
    [change.cancel.accept]: () => yes(change.cancel.accept, "late"),
    [change.cancel.keep]: tap(change.cancel.keep),
    [booking.close]: tap(booking.close),
  };
  const meanwhile: Readonly<Record<string, () => void>> = {
    "24 hours left": () => {
      notice = "late";
    },
    "cancelled by us": () => {
      isBooked = false;
    },
    "moved by us": () => {
      day = "2027-03-06";
    },
    "it lands": () => {
      if (isLanding) isBooked = false;
    },
  };
  const back = async () => {
    window.history.back();
    await vi.waitFor(() => {
      expect(button(change.cancel.keep)).toBeUndefined();
    });
    await answered();
  };

  const waysOut = [change.cancel.keep, booking.close, "Not picked"];
  const drawn = () => Object.keys(onScreen).filter((words) => button(words) !== undefined);
  for (let turn = 0; turn < 12 && closed.length === 0; turn += 1) {
    const isAsked = button(change.cancel.keep) !== undefined;
    const goesOn = drawn().filter((words) => words !== change.cancel.keep && words !== booking.close);
    // A press more often than not, and a way out seldom: what follows a cancel is what may go wrong.
    const name = pick([
      ...[...goesOn, ...goesOn, ...goesOn, ...drawn(), pick(Object.keys(meanwhile))],
      // Likelier once a cancel has been sent, whose outcome the steps after it must not forget.
      ...(isAsked && start === "move" ? Array.from({ length: sent.length > 0 ? 6 : 1 }, () => "Back") : []),
    ]);
    names.push(name);
    if (name === "Back") await back();
    else if (name in meanwhile) meanwhile[name]?.();
    else await onScreen[name]?.();
    expect(sent.length, `${at()}: sent with no press`).toBe(presses);
    expect(said.length, `${at()}: said ${said.join(" ")}`).toBe(isToldDone || isToldMoved ? 1 : 0);
    if (isToldMoved) expect(said, at()).toEqual([change.cancel.moved]);
  }
  if (closed.length === 0) await onScreen[waysOut.find((words) => button(words) !== undefined) ?? ""]?.();
  const known = isUnsure ? "unsure" : null;
  const did = isToldDone ? "cancelled" : known;
  expect(closed, `${at()}: what it closed with`).toEqual([hasMoved ? "moved" : did]);
}

it.each(Array.from({ length: 120 }, (_, at) => at + 1))("closes with what may have changed: order %i", live);
