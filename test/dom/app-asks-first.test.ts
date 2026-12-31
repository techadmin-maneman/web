// What the client app asks before it does it (packages/ui/asks.ts), each in one question whose first press sends nothing:
// a visit cancelled, an account's deletion, every other device signed out, a hair patch sent back, and a time held let
// go. And a change of number, withdrawn at once with Undo on the device that asked for it, asked first on any other. Every name and number is made up.

import { act, createElement, Fragment, type ContextType, type Dispatch, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putBack } from "../../apps/app/src/api.ts";
import { BookingSheet } from "../../apps/app/src/booking/BookingSheet.tsx";
import { ChangeSheet } from "../../apps/app/src/booking/ChangeSheet.tsx";
import type { BookingEvent } from "../../apps/app/src/booking/flow.ts";
import { booking, change, errors, live, profile } from "../../apps/app/src/content.ts";
import { FitApprovalPanel } from "../../apps/app/src/home/FitApprovalPanel.tsx";
import { DeletionCard } from "../../apps/app/src/profile/DeletionCard.tsx";
import { NumberChangeCard } from "../../apps/app/src/profile/NumberChangeCard.tsx";
import { SessionsCard } from "../../apps/app/src/profile/SessionsCard.tsx";
import { readAndDraw } from "../../apps/app/src/profile/useProfile.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { SAID } from "../../packages/ui/words.ts";
import { holdOf, minutesFromNow } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan, pressBeside } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const booker = vi.hoisted((): { dispatch: Dispatch<never> } => ({ dispatch: () => undefined }));
vi.mock("../../apps/app/src/booking/useSheetData.ts", () => ({
  useSheetData: ({ dispatch }: { dispatch: Dispatch<never> }) => {
    booker.dispatch = dispatch;
    return {
      ...{ days: { availability: null }, reminders: true, address: null, addressFirst: false },
      ...{
        load: () => Promise.resolve(),
        pick: () => Promise.resolve(),
        addOns: { ticked: [], onTick: () => undefined },
      },
    };
  },
}));
vi.mock("../../apps/app/src/booking/checkout.ts", () => ({
  loadCheckout: () => Promise.resolve(),
  pay: () => Promise.resolve("dismissed"),
}));

const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });
const FAILED = () => refusal("internal_error", 500);
const VISIT = "b1000000-0000-4000-8000-000000000001";
const CHANGE = "c1000000-0000-4000-8000-000000000001";

let page: HTMLDivElement;
let root: Root;
/** What was sent, "DELETE /api/number-change", and what answers the next, in order. */
let sent: string[];
let answers: Response[];
/** How many times Home was read. */
let homes: number;
const refresh = vi.fn();

const draw = async (screen: ReactElement) => {
  const session = {
    ...{ me: { guarantee_days: 30, credits: null, hair_system: null }, refresh },
  } as unknown as ContextType<typeof SessionContext>;
  const messages = createElement(Messages, { undoes: oneUndo(putBack) });
  act(() => {
    root.render(createElement(Fragment, null, createElement(SessionContext, { value: session }, screen), messages));
  });
  await answered();
};
const question = () => [...document.querySelectorAll("dialog[open]")].find((each) => each.querySelector("h2") !== null);
/** The last button of those words: a question's stands over the page's. */
const button = (words: string) =>
  [...document.querySelectorAll("button")].filter((each) => each.textContent.trim().startsWith(words)).at(-1);
const press = async (words: string) => {
  expect(button(words), words).toBeDefined();
  act(() => {
    button(words)?.click();
  });
  await answered();
};
/** Writes alone, without what is read. */
const writes = () => sent.filter((each) => !each.startsWith("GET"));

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
  sent = [];
  [answers, homes] = [[], 0];
  refresh.mockClear();
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url, init) => {
      // Home, read again for the phone to keep.
      if (url === "/api/me") {
        homes += 1;
        return refusal("unavailable", 503);
      }
      sent.push(`${(init.method ?? "GET").toUpperCase()} ${new URL(url, "https://app.maneman.test").pathname}`);
      return answers.shift();
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  // The step back a closed sheet takes comes late, and would be heard by the next test's.
  await historySettled();
  page.remove();
  vi.unstubAllGlobals();
});

const PROFILE = {
  ...{ name: "Rohit Malhotra", mobile: "+91 98xxx x4417", consents: [], number_change_decided: null },
  ...{ deletion: null, deletion_rejected: null, address: null, care_person: null },
  care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
  ...{ address_given_to_ops: null, address_pinned: true, grievances: [], number_change: null },
};

describe("an account's deletion", () => {
  const copy = profile.deletion;
  const card = (onRequested = vi.fn()) =>
    createElement(DeletionCard, {
      ...{ deletion: null, rejected: null, law: null, onRequested },
      read: () => readAndDraw(vi.fn()),
    });

  it("is asked for once, on Yes, and stays asked where it was refused", async () => {
    const onRequested = vi.fn();
    await draw(card(onRequested));
    await press(copy.request);
    expect(question()?.textContent).toContain(copy.asks);
    expect(question()?.textContent).toContain(copy.confirm);
    await press(copy.no);
    expect(question()).toBeUndefined();
    expect(sent).toEqual([]);

    await press(copy.request);
    answers = [FAILED(), Response.json(PROFILE)];
    await press(copy.yes);
    expect(question()?.textContent).toContain(copy.failed);
    expect(onRequested).not.toHaveBeenCalled();
    answers = [Response.json({ state: "requested", requested_at: "2027-03-01T08:00:00.000Z" }, { status: 202 })];
    await press(copy.yes);
    expect(question()).toBeUndefined();
    expect(onRequested).toHaveBeenCalledOnce();
    expect(writes()).toEqual(["POST /api/deletion-request", "POST /api/deletion-request"]);
  });
});

it("signs every other device out once, on Yes, and says in the question why it did not", async () => {
  const copy = profile.sessions;
  const phones = (...at: number[]) =>
    Response.json({
      sessions: at.map((each) => ({
        ...{ id: `d4000000-0000-4000-8000-00000000000${String(each)}`, device: `Phone ${String(each)}` },
        ...{ signed_in_at: "2027-03-01T08:00:00.000Z", last_used_at: "2027-03-02T08:00:00.000Z" },
        this_device: each === 1,
      })),
    });
  answers = [phones(1, 2, 3)];
  await draw(createElement(SessionsCard));
  await press(copy.signOutOthers);
  expect(question()?.textContent).toContain(copy.confirmOthers);
  await press(copy.no);
  expect(writes()).toEqual([]);
  await press(copy.signOutOthers);
  answers = [FAILED(), phones(1, 2, 3)];
  await press(copy.yes);
  expect(question()?.textContent).toContain(copy.failed);
  answers = [new Response(null, { status: 204 }), phones(1)];
  await press(copy.yes);
  expect(question()).toBeUndefined();
  expect(button(copy.signOutOthers)).toBeUndefined();
  expect(writes()).toEqual(["DELETE /api/sessions/others", "DELETE /api/sessions/others"]);
});

it("sends a hair patch back on Yes, and reads Home again where that was refused", async () => {
  const copy = live.fitApproval;
  const price = { amount: 100, amount_ex_gst: 100, gst_percent: 0 };
  const approval = {
    ...{
      state: "asked",
      asks: 1,
      price,
      list_price: price,
      parts: null,
      list_parts: null,
      add_ons: [],
      code: null,
      advance: null,
    },
    ...{ product: "natural", product_name: "Natural" },
  };
  const visit = { id: VISIT, type: "first_fit", fit_approval: approval } as never;
  await draw(createElement(FitApprovalPanel, { visit, technician: "Imran" }));
  await press(copy.notThisOne);
  expect(question()?.textContent).toContain("Not this one?");
  expect(question()?.textContent).toContain(copy.sent("Imran"));
  expect(writes().filter((each) => each.includes("fit-approval"))).toEqual([]);
  answers = [refusal("fit_not_asked", 409)];
  await press(copy.notThisOne);
  expect(question()?.textContent).toContain(copy.failed);
  expect(refresh).toHaveBeenCalledOnce();
});

describe("a visit cancelled", () => {
  const terms = (over: object = {}) => ({
    ...{ visit_id: VISIT, type: "service", notice: "free", notice_hours: 24, free_until: minutesFromNow(60) },
    ...{ paid: 200_000, credit: null, refund: 200_000, kept: 0, destination: "upi", cancelled: false },
    ...{ refund_pending: false, ...over },
  });
  const LATE = { notice: "late", refund: 0, kept: 200_000 };
  const sheet = (onClose = vi.fn(), start: "move" | "cancel" = "cancel") =>
    createElement(ChangeSheet, {
      visit: { id: VISIT, type: "service", name: "Service visit", date: "2027-03-05", message: "" },
      start,
      onClose,
    });
  /** What the app says at the foot of the window. */
  const message = () => document.querySelector("[role=status]")?.textContent;
  const DONE = change.cancel.doneLine(change.visit("Friday"));
  const cancels = () => writes().filter((each) => each.endsWith("/cancel")).length;

  it("is kept by No, and by Escape", async () => {
    const onClose = vi.fn();
    answers = [Response.json(terms())];
    await draw(sheet(onClose));
    const before = cancels();
    act(() => {
      question()?.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await press(change.cancel.keep);
    expect(onClose.mock.calls).toEqual([[null], [null]]);
    expect(cancels()).toBe(before);
  });

  it("is asked again on new terms, which a second tap does not answer", async () => {
    const onClose = vi.fn();
    answers = [Response.json(terms())];
    await draw(sheet(onClose));
    const before = cancels();
    answers = [refusal("terms_changed", 409), Response.json(terms(LATE))];
    await press(change.cancel.confirm);
    expect(question()?.textContent).toContain(change.termsChanged);
    const asked = cancels();
    expect(asked).toBeGreaterThan(before);
    act(() => {
      button(change.cancel.accept)?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
      );
    });
    await answered();
    expect(cancels()).toBe(asked);

    answers = [FAILED(), Response.json(terms(LATE))];
    await press(change.cancel.accept);
    expect(question()?.textContent).toContain(change.failed);
    answers = [Response.json(terms({ ...LATE, cancelled: true }), { status: 202 })];
    expect(homes).toBe(0);
    await press(change.cancel.accept);
    // The phone keeps Home as it is now.
    expect(homes).toBe(1);
    expect(onClose).toHaveBeenCalledExactlyOnceWith("cancelled");
    expect(message()).toBe(`${DONE} ${change.cancel.charged("Rs. 2,000")}`);
  });

  it.each([
    ["what comes back", {}, change.cancel.refund("Rs. 2,000", "UPI")],
    ["a refund on its way", { refund_pending: true }, change.cancel.refundPending("Rs. 2,000")],
    ["a free service visit back", { paid: 0, refund: 0, credit: "restored" }, change.cancel.creditBack],
  ])("says %s after it, in one message", async (_what, over, line) => {
    answers = [Response.json(terms(over))];
    await draw(sheet());
    answers = [Response.json(terms({ ...over, cancelled: true }))];
    await press(change.cancel.confirm);
    expect(message()).toBe(`${DONE} ${line}`);
  });

  it("says that alone where nothing was paid", async () => {
    const nothing = { paid: 0, refund: 0, destination: null };
    answers = [Response.json(terms(nothing))];
    await draw(sheet());
    answers = [Response.json(terms({ ...nothing, cancelled: true }))];
    await press(change.cancel.confirm);
    expect(message()).toBe(DONE);
  });

  it("has what it costs in a notice, and what is free in plain words", async () => {
    const notice = () => question()?.querySelector("[class*=notice]")?.textContent;
    answers = [Response.json(terms())];
    await draw(sheet());
    expect(notice()).toBeUndefined();
    act(() => {
      root.render(null);
    });
    answers = [Response.json(terms(LATE))];
    await draw(sheet());
    expect(notice()).toBe(change.cancel.charged("Rs. 2,000"));
  });

  it("refused as no longer to be changed, says so, and has the page read again as it closes", async () => {
    const onClose = vi.fn();
    answers = [Response.json(terms())];
    await draw(sheet(onClose));
    answers = [refusal("not_changeable", 409)];
    await press(change.cancel.confirm);
    expect(question()?.textContent).toContain(change.notChangeable);
    act(() => {
      document.querySelector<HTMLElement>(`[aria-label="${booking.close}"]`)?.click();
    });
    await answered();
    expect(onClose).toHaveBeenCalledExactlyOnceWith("unsure");
  });

  it("closes on a visit moved to another day, says so, and has the page read again", async () => {
    const onClose = vi.fn();
    answers = [Response.json(terms())];
    await draw(sheet(onClose));
    answers = [refusal("visit_day_changed", 409)];
    await press(change.cancel.confirm);
    expect(onClose).toHaveBeenCalledExactlyOnceWith("unsure");
    expect(message()).toBe(change.cancel.moved);
  });

  it("asks again, saying no more than that it is not done, where only its hour moved", async () => {
    answers = [Response.json(terms())];
    await draw(sheet());
    answers = [refusal("terms_changed", 409), Response.json(terms())];
    await press(change.cancel.confirm);
    expect(question()?.textContent).toContain(change.failed);
    expect(question()?.textContent).not.toContain(change.termsChanged);
  });

  it("reads its terms again on Try again, where they did not load", async () => {
    const onClose = vi.fn();
    answers = [FAILED()];
    await draw(sheet(onClose));
    expect(question()?.textContent).toContain(change.failed);
    answers = [Response.json(terms())];
    await press(errors.retry);
    expect(button(change.cancel.confirm)).toBeDefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  describe("asked from the two rows", () => {
    const MOVE = {
      ...{ visit_id: VISIT, type: "service", notice: "free", notice_hours: 24, free_until: minutesFromNow(60) },
      ...{ paid: 200_000, credit: null, cost: "free", price: { amount: 0, amount_ex_gst: 0, gst_percent: 0 } },
    };
    const fromRows = async (onClose = vi.fn()) => {
      answers = [Response.json(MOVE)];
      await draw(sheet(onClose, "move"));
      answers = [Response.json(terms())];
      await press(change.move.cancelInstead);
      return onClose;
    };
    const back = async () => {
      window.history.back();
      await vi.waitFor(() => {
        expect(button(change.move.pick)).toBeDefined();
      });
    };

    it("goes back to them, their terms read again, and closes on Keep it", async () => {
      const onClose = await fromRows();
      answers = [Response.json({ ...MOVE, paid: 300_000 })];
      await back();
      expect(question()?.textContent).toContain(change.move.free("Rs. 3,000"));
      expect(onClose).not.toHaveBeenCalled();
      answers = [Response.json(terms())];
      await press(change.move.cancelInstead);
      await press(change.cancel.keep);
      expect(onClose).toHaveBeenCalledExactlyOnceWith(null);
    });

    it("still has the page read again after a cancel with no answer, Back, and a time not picked", async () => {
      const onClose = await fromRows();
      answers = [FAILED(), Response.json(terms())];
      await press(change.cancel.confirm);
      expect(question()?.textContent).toContain(change.failed);
      answers = [Response.json(MOVE)];
      await back();
      await press(change.move.pick);
      act(() => {
        document.querySelector<HTMLElement>(`[aria-label="${booking.close}"]`)?.click();
      });
      await answered();
      expect(onClose).toHaveBeenCalledExactlyOnceWith("unsure");
    });
  });

  it("whose answer was lost, closes for the page to be read again where it went", async () => {
    const onClose = vi.fn();
    answers = [Response.json(terms())];
    await draw(sheet(onClose));
    answers = [FAILED(), refusal("not_changeable", 409)];
    await press(change.cancel.confirm);
    expect(onClose).toHaveBeenCalledExactlyOnceWith("unsure");
  });

  it("whose answer was lost, is said not to have gone where the visit still stands, and the page is read again as it closes", async () => {
    const onClose = vi.fn();
    answers = [Response.json(terms())];
    await draw(sheet(onClose));
    answers = [FAILED(), Response.json(terms())];
    await press(change.cancel.confirm);
    expect(question()?.textContent).toContain(change.failed);
    await press(change.cancel.keep);
    // It may land after the visit was asked about.
    expect(onClose).toHaveBeenCalledExactlyOnceWith("unsure");
  });

  it("whose answer was lost, and the question after it, has the page read again as it closes", async () => {
    const onClose = vi.fn();
    answers = [Response.json(terms())];
    await draw(sheet(onClose));
    answers = [FAILED(), FAILED()];
    await press(change.cancel.confirm);
    expect(question()?.textContent).toContain(change.failed);
    // Pressed again, it is found gone already.
    answers = [refusal("not_changeable", 409)];
    await press(change.cancel.confirm);
    expect(onClose).toHaveBeenCalledExactlyOnceWith("unsure");
  });
});

describe("a time held", () => {
  const copy = booking.letGo;
  const tell = (event: BookingEvent) => {
    act(() => {
      (booker.dispatch as Dispatch<BookingEvent>)(event);
    });
  };
  const toReview = async (hold = holdOf()) => {
    const onClose = vi.fn();
    await draw(createElement(BookingSheet, { type: "service", onClose }));
    tell({ kind: "answered", picking: false, addressMissing: false });
    tell({ kind: "held", hold });
    await answered();
    return onClose;
  };
  const cross = async () => {
    act(() => {
      document.querySelector<HTMLElement>(`[aria-label="${booking.close}"]`)?.click();
    });
    await answered();
  };
  const outer = () => document.querySelector("dialog");
  const asks = () => document.body.textContent.includes(copy.title);
  const LETS_GO = `DELETE /api/holds/${holdOf().id}`;

  it("is let go on Yes, and kept by No, from the cross, Escape, Back and a tap outside", async () => {
    const onClose = await toReview();
    const back = async () => {
      window.history.back();
      await vi.waitFor(() => {
        expect(asks()).toBe(true);
      });
    };
    const escape = () => {
      act(() => {
        outer()?.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
    };
    const ways: (() => unknown)[] = [back, cross, escape, pressBeside];
    for (const way of ways) {
      await way();
      expect(asks()).toBe(true);
      await press(copy.no);
      expect(asks()).toBe(false);
      expect(outer()?.open).toBe(true);
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(sent).toEqual([]);

    await cross();
    answers = [new Response(null, { status: 204 })];
    await press(copy.yes);
    expect(sent).toEqual([LETS_GO]);
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("takes its question with it as it runs out, and the next time held is not asked about", async () => {
    await toReview();
    await cross();
    expect(asks()).toBe(true);
    tell({ kind: "lapsed" });
    expect(asks()).toBe(false);
    tell({ kind: "asking" });
    tell({ kind: "answered", picking: false, addressMissing: false });
    tell({ kind: "held", hold: holdOf({ id: "a1b2c3d4-0000-4000-8000-000000000002" }) });
    expect(asks()).toBe(false);
  });

  it("is not asked about on a step that holds none", async () => {
    const onClose = vi.fn();
    await draw(createElement(BookingSheet, { type: "service", onClose }));
    await cross();
    expect(asks()).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("a change of number withdrawn", () => {
  const copy = profile.change;
  const NOW = { state: "awaiting_ops", request_id: CHANGE, new_mobile: "+91 98xxx x0002", asked_here: true };
  const card = (onRead = vi.fn(), change: object = NOW) =>
    createElement(NumberChangeCard, {
      ...{ mobile: PROFILE.mobile, decided: null, change: change as never },
      read: () => readAndDraw(onRead),
      onWithdrawn: () => undefined,
    });
  const GONE = () => Response.json(PROFILE);
  const STANDS = () => Response.json({ ...PROFILE, number_change: { ...NOW, old_verified: true, new_verified: true } });
  /** Its message goes a moment after what it says is read again. */
  const goes = (words: string) =>
    vi.waitFor(() => {
      expect(document.body.textContent).not.toContain(words);
    });
  const RESTORE = "POST /api/number-change/restore";
  const withdraw = async () => {
    const onRead = vi.fn();
    await draw(card(onRead));
    answers = [new Response(null, { status: 204 }), GONE()];
    await press(copy.withdraw);
    expect(document.body.textContent).toContain(copy.withdrawn);
    expect(question()).toBeUndefined();
    expect(onRead).toHaveBeenCalledOnce();
  };

  it("is put back by Undo", async () => {
    await withdraw();
    answers = [new Response(null, { status: 204 })];
    await press(SAID.undo);
    expect(writes()).toEqual(["DELETE /api/number-change", RESTORE]);
    await goes(copy.withdrawn);
  });

  it("says that it cannot be, where another has been asked for since", async () => {
    await withdraw();
    answers = [refusal("not_changeable", 409)];
    await press(SAID.undo);
    expect(document.body.textContent).toContain(copy.tooLate);
    expect(button(SAID.undo)).toBeUndefined();
  });

  it("is not said where ops decided it first: the card is read again", async () => {
    const onRead = vi.fn();
    await draw(card(onRead));
    answers = [refusal("not_changeable", 409), GONE()];
    await press(copy.withdraw);
    expect(onRead).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain(copy.withdrawn);
    expect(document.body.textContent).not.toContain(copy.failed);
  });

  it.each([
    ["gone, is withdrawn", [GONE()], copy.withdrawn],
    ["there still, did not go through", [STANDS()], copy.failed],
    ["and nobody can say, could not be checked", [FAILED()], booking.notChecked],
  ])("with no answer, is looked for: %s", async (_, then, words) => {
    await draw(card());
    answers = [FAILED(), ...then];
    await press(copy.withdraw);
    expect(document.body.textContent).toContain(words);
    expect(document.body.textContent.includes(copy.withdrawn)).toBe(words === copy.withdrawn);
  });

  it("is asked first on a device that did not ask for it, then withdrawn once, with no Undo", async () => {
    const onRead = vi.fn();
    const change = { ...NOW, asked_here: false };
    await draw(card(onRead, change));
    await press(copy.withdraw);
    expect(question()?.textContent).toContain(`${copy.withdraw}?`);
    expect(sent).toEqual([]);
    await press(copy.keep);
    expect(question()).toBeUndefined();
    expect(sent).toEqual([]);

    await press(copy.withdraw);
    answers = [FAILED(), STANDS()];
    await press(copy.withdraw);
    expect(question()?.textContent).toContain(copy.failed);
    onRead.mockClear();
    answers = [new Response(null, { status: 204 }), GONE()];
    await press(copy.withdraw);
    expect(writes()).toEqual(["DELETE /api/number-change", "DELETE /api/number-change"]);
    expect(question()).toBeUndefined();
    expect(onRead).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain(copy.withdrawn);
    expect(button(SAID.undo)).toBeUndefined();
  });

  it("asked first, closes its question once a newer change stands in its place", async () => {
    const asked = (request_id: string) => card(vi.fn(), { ...NOW, request_id, asked_here: false });
    await draw(asked(CHANGE));
    await press(copy.withdraw);
    expect(question()).toBeDefined();
    await draw(asked("c4000000-0000-4000-8000-000000000099"));
    expect(question()).toBeUndefined();
    expect(sent).toEqual([]);
  });

  it("asked first, closes its question where ops decided it meanwhile", async () => {
    const onRead = vi.fn();
    const change = { ...NOW, asked_here: false };
    await draw(card(onRead, change));
    await press(copy.withdraw);
    answers = [refusal("not_changeable", 409), GONE()];
    await press(copy.withdraw);
    expect(question()).toBeUndefined();
    expect(onRead).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain(copy.withdrawn);
  });

  it("is tried again where no answer came, unless that same change is under way", async () => {
    await withdraw();
    answers = [FAILED(), Response.json(PROFILE)];
    await press(SAID.undo);
    expect(document.body.textContent).toContain("Try again");
    // It had landed the first time: the API finds nothing withdrawn, and the profile shows that same change.
    answers = [refusal("not_found", 404), STANDS()];
    await press("Try again");
    await goes("Try again");
    expect(document.body.textContent).not.toContain(copy.tooLate);
    expect(sent.filter((each) => each === RESTORE)).toHaveLength(2);
  });
});
