// Review in the whole booking sheet (apps/app/src/booking/BookingSheet.tsx), press by press: any press clears what the
// last one came to, so its own answer is what is said next, once; and while one is on its way no way out works, so that
// no time is let go under a booking, nor a code's late answer drawn over another time. Every name, number and code is
// made up.

import { act, createElement, type ContextType, type Dispatch } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import { BookingSheet } from "../../apps/app/src/booking/BookingSheet.tsx";
import type { BookingEvent } from "../../apps/app/src/booking/flow.ts";
import { booking, missing } from "../../apps/app/src/content.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { UNREAD_MS } from "../../packages/ui/standing.ts";
import { holdOf } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan, pressBeside } from "./dialogs.ts";
import { answered as turned } from "./render-hook.ts";

const ADDRESS = {
  ...{ line1: "Flat 4B, Sea Breeze", line2: null, locality: "Bandra West", city: "Mumbai", pincode: "400050" },
  access_notes: null,
};

/** One day, with one time to choose, for the step that a time released goes back to. */
const DAYS = {
  availability: {
    ...{ type: "service", service: { tier: "standard", name: "Service visit", minutes: 90 }, add_ons: [] },
    ...{ price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 }, change_notice_hours: 24 },
    ...{ opens: "2026-10-20", last: "2026-10-20" },
    days: [
      {
        ...{ date: "2026-10-20", price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 } },
        windows: [{ window: "morning", start: "09:00", end: "12:00", open: true, change_charged: false }],
        starts: [
          {
            ...{ time: "09:00", starts_at: "2026-10-20T03:30:00.000Z", arrives_by: "2026-10-20T04:00:00.000Z" },
            ...{ open: true, change_charged: false, recommended: false },
          },
        ],
      },
    ],
  },
  ...{ laterAsk: "idle", askingAgain: false, date: "2026-10-20", chosenStart: "2026-10-20T03:30:00.000Z" },
};

const booker = vi.hoisted((): { dispatch: Dispatch<never> } => ({ dispatch: () => undefined }));
vi.mock("../../apps/app/src/booking/useSheetData.ts", () => ({
  useSheetData: ({ dispatch }: { dispatch: Dispatch<never> }) => {
    booker.dispatch = dispatch;
    return {
      ...{ days: DAYS, address: ADDRESS, addressFirst: false },
      ...{ load: () => Promise.resolve(), pick: () => Promise.resolve() },
      addOns: { ticked: [], onTick: () => undefined },
    };
  },
}));
const checkout = vi.hoisted((): { opens: number; closes: () => void } => ({ opens: 0, closes: () => undefined }));
vi.mock("../../apps/app/src/booking/checkout.ts", () => ({
  loadCheckout: () => Promise.resolve(),
  pay: () => {
    checkout.opens += 1;
    return new Promise((resolve) => {
      checkout.closes = () => {
        resolve("dismissed");
      };
    });
  },
}));

const pay = booking.pay;
const errors = pay.code.errors;
const list = { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 };
const PLAIN = holdOf();
const CODED = holdOf({
  ...{ price: { ...list, amount_ex_gst: 180000, amount: 180000 }, total: 180000 },
  discount: { code: "WINTER10", amount_ex_gst: 20000, list_price: list },
});
const FREE = holdOf({ price: { ...list, amount_ex_gst: 0, amount: 0 }, total: 0 });

type Answer = () => Response | Promise<Response>;
const as =
  (hold: Hold): Answer =>
  () =>
    Response.json(hold);
const refused =
  (code: string, status: number): Answer =>
  () =>
    Response.json({ error: { code, request_id: "r-1" } }, { status });
const lost: Answer = () => Promise.reject(new TypeError("no network"));
const gone: Answer = () => new Response(null, { status: 204 });
const order =
  (hold: Hold, amount = hold.price.amount): Answer =>
  () =>
    Response.json(
      {
        hold_id: hold.id,
        checkout: {
          ...{ key_id: "k", order_id: "o", amount, currency: "INR", name: "Mane Man", description: "Service visit" },
          prefill: { name: "Rohit Malhotra", contact: "" },
        },
      },
      { status: 201 },
    );

/** Time on the test's own clock, which a hold's count runs on, and what it brings drawn. */
const passes = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const ownClock = () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
};
const answered = async () => {
  await (vi.isFakeTimers() ? passes(0) : turned());
};
/** What is left of a count that ends soon, once the sheet has been up long enough to take a press. */
const LEFT_MS = 400;
const endsSoon = () => new Date(Date.now() + UNREAD_MS + LEFT_MS).toISOString();

let page: HTMLDivElement;
let root: Root;
let sent: string[];
let answers: Answer[];
let onClose: ReturnType<typeof vi.fn<(changed: boolean) => void>>;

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
  [sent, answers, checkout.opens] = [[], [], 0];
  onClose = vi.fn();
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url, init) => {
      const { pathname } = new URL(url, "https://app.maneman.test");
      if (pathname === "/api/me")
        return Response.json({ error: { code: "unavailable", request_id: "r" } }, { status: 503 });
      sent.push(`${(init.method ?? "GET").toUpperCase()} ${pathname}`);
      return answers.shift()?.();
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(async () => {
  vi.useRealTimers();
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
  vi.unstubAllGlobals();
});

const tell = (event: BookingEvent) => {
  act(() => {
    (booker.dispatch as Dispatch<BookingEvent>)(event);
  });
};
async function review(hold: Hold) {
  const session = {
    ...{ me: { guarantee_days: 30, credits: null, hair_system: null }, refresh: vi.fn() },
  } as unknown as ContextType<typeof SessionContext>;
  act(() => {
    root.render(
      createElement(SessionContext, { value: session }, createElement(BookingSheet, { type: "service", onClose })),
    );
  });
  tell({ kind: "answered", picking: false, addressMissing: false });
  tell({ kind: "held", hold });
  await (vi.isFakeTimers() ? passes(UNREAD_MS) : answered());
}

function sheet(): HTMLDialogElement {
  const dialog = document.querySelector("dialog");
  if (dialog === null) throw new Error("no sheet");
  return dialog;
}
const named = (name: string) =>
  [...document.querySelectorAll("button")]
    .filter((each) => (each.getAttribute("aria-label") ?? each.textContent).trim().startsWith(name))
    .at(-1);
async function press(name: string, ...then: Answer[]) {
  const button = named(name);
  if (button === undefined) throw new Error(`no "${name}" to press`);
  answers = then;
  act(() => {
    button.click();
  });
  await answered();
  await answered();
}
const payIt = (hold: Hold) => (hold.price.amount === 0 ? pay.confirm : pay.pay(""));
const tick = () => {
  act(() => {
    sheet().querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
  });
};
async function type(code: string) {
  const box = document.querySelector<HTMLInputElement>('dialog input:not([type="checkbox"])');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, code);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await answered();
}
/** What is said over the buttons now: of the sheet, and of any sheet over it. */
const said = () => [...document.querySelectorAll('[role="alert"]')].map((each) => each.textContent);

/** What stood over Pay before the press, by how it came there; each leaves the review with a code on it, or none. */
const STOOD: Readonly<Record<string, readonly [string, (hold: Hold) => Promise<void>]>> = {
  "couldn’t check": [booking.notChecked, (hold) => press(payIt(hold), lost, lost)],
  "the price has changed": [booking.priceChanged, (hold) => press(payIt(hold), order(hold, 190000), as(hold))],
  "a code’s refusal": [
    errors.price_settled ?? "",
    (hold) => press(booking.priceTable.removeCode, refused("price_settled", 409), as(hold)),
  ],
};
const befores = Object.keys(STOOD);
async function stands(before: string, hold: Hold) {
  await review(hold);
  tick();
  const [words, comes] = STOOD[before] ?? ["", () => Promise.resolve()];
  await comes(hold);
  expect(said()).toEqual([words]);
}

describe("a press on Review says its own answer, once, and no more of the last one’s", () => {
  it.each(
    befores.flatMap((before) =>
      (
        [
          ["a code not taken off", [refused("price_settled", 409), as(CODED)], [errors.price_settled]],
          ["a code’s way off lost", [lost, as(CODED)], [errors.unknown]],
          ["a code taken off", [as(PLAIN)], []],
        ] as const
      ).map(([what, then, says]) => [before, what, then, says] as const),
    ),
  )("%s, then %s", async (before, _, then, says) => {
    await stands(before, CODED);
    const was = document.querySelector('[role="alert"]');
    await press(booking.priceTable.removeCode, ...then);
    expect(said()).toEqual(says);
    // Said anew, though the words be the same.
    if (says.length > 0) expect(document.querySelector('[role="alert"]')).not.toBe(was);
  });

  it.each(
    befores.slice(0, 2).flatMap((before) =>
      (
        [
          ["refused", [refused("code_not_applicable", 422)], [errors.code_not_applicable]],
          ["lost", [lost, as(PLAIN)], [errors.unknown]],
          ["on", [as(CODED)], []],
        ] as const
      ).map(([what, then, says]) => [before, what, then, says] as const),
    ),
  )("%s, then a code added: %s", async (before, _, then, says) => {
    await stands(before, PLAIN);
    await press(booking.priceTable.addCode);
    expect(said()).toEqual([]);
    await type("winter10");
    await press(pay.code.apply, ...then);
    expect(said()).toEqual(says);
  });

  it.each(befores)("%s, then the agreement’s tick, and Pay without it", async (before) => {
    await stands(before, CODED);
    tick();
    expect(said()).toEqual([]);
    await press(payIt(CODED));
    expect(sheet().textContent).toContain(missing.agreeTerms);
    expect(said()).not.toContain(STOOD[before]?.[0]);
  });

  it.each(befores)("%s, then Pay, lost", async (before) => {
    await stands(before, CODED);
    await press(payIt(CODED), lost, as(CODED));
    expect(said()).toEqual([booking.failedToStart]);
  });

  it.each([
    ["Back", booking.back],
    ["Change", pay.changeAddress],
  ])("a Confirm with no answer, then %s: why it stays, or gone", async (_, name) => {
    await review(FREE);
    tick();
    await press(pay.confirm, lost, as(FREE));
    expect(said()).toEqual([booking.failedToStart]);
    await press(name, gone, lost);
    expect(said()).toEqual([booking.notChecked]);
  });

  it("a Confirm with no answer, then the cross, No, and Yes: the question says why it stays", async () => {
    await review(FREE);
    tick();
    await press(pay.confirm, lost, as(FREE));
    await press(booking.close);
    expect(said()).toEqual([]);
    await press(booking.letGo.no);
    expect(said()).toEqual([]);
    await press(booking.close);
    await press(booking.letGo.yes, gone, as(FREE));
    expect(said()).toEqual([booking.failedToStart]);
  });
});

describe("a time over that is still being asked about", () => {
  beforeEach(ownClock);

  it("goes on saying so, whatever is pressed: the next look is what answers", async () => {
    const soon = holdOf({ ...FREE, expires_at: endsSoon() });
    await review(soon);
    tick();
    await press(pay.confirm, lost, as(soon));
    answers = [as(soon)];
    await passes(LEFT_MS);
    expect(said()).toEqual([booking.checkingAgain]);
    tick();
    expect(said()).toEqual([booking.checkingAgain]);
  });

  /** Checkout closed with nothing paid, and the count run to its end over an API that answers so. */
  async function runsOut(first: Answer) {
    const soon = holdOf({ expires_at: endsSoon() });
    await review(soon);
    tick();
    await press(payIt(soon), order(soon));
    act(() => {
      checkout.closes();
    });
    await answered();
    expect(sheet().textContent).toContain(pay.holding);
    answers = [first, as({ ...soon, state: "expired" })];
    await passes(LEFT_MS);
  }

  // A phone's clock may be a moment ahead of the API's, which holds the time still.
  it("says the time is released at once, where a payment was not made and the API still holds it", async () => {
    await runsOut(as(holdOf()));
    expect(sheet().textContent).toContain(booking.expired.title);
    expect(sent.filter((each) => each.startsWith("GET"))).toHaveLength(1);
  });

  it.each([
    ["is lost", true],
    ["is slow to come", false],
  ])("says it is asking, and counts no more, where the API's answer %s; then what became of it", async (_, isLost) => {
    let comes: (response: Response) => void = () => undefined;
    const slow = new Promise<Response>((resolve) => {
      comes = resolve;
    });
    await runsOut(isLost ? lost : () => slow);
    // A slow look goes unsaid for three seconds.
    if (!isLost) await passes(3_000);
    expect(sheet().textContent).toContain(booking.checkingAgain);
    // The count is drawn anew each quarter of a second.
    await passes(250);
    expect(sheet().textContent).not.toContain(pay.holding);
    comes(Response.json(holdOf({ state: "expired" })));
    // A lost one is asked for again in three seconds.
    await passes(isLost ? 3_000 : 0);
    expect(sheet().textContent).toContain(booking.expired.title);
    expect(said()).toEqual([`${booking.expired.title}${booking.expired.line}`]);
  });
});

describe("while a press is on its way", () => {
  /** Every way out there is, tried; none does anything. */
  async function triesEveryWayOut() {
    const before = sent.length;
    act(() => {
      named(booking.close)?.click();
      sheet().dispatchEvent(new Event("cancel", { cancelable: true }));
      pressBeside();
    });
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await answered();
    expect(document.body.textContent).not.toContain(booking.letGo.title);
    expect(sheet().open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(sent.slice(before)).toEqual([]);
    // Both keep their place, so no row moves, and wait.
    expect(named(booking.back)?.disabled).toBe(true);
    expect(named(pay.changeAddress)?.getAttribute("aria-disabled")).toBe("true");
    expect(named(booking.close)?.disabled).toBe(true);
    const agreed = () => sheet().querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked;
    const was = agreed();
    tick();
    expect(agreed()).toBe(was);
  }
  const waits = (answer: Answer) => {
    let lets: () => void = () => undefined;
    const waited = new Promise<void>((resolve) => {
      lets = resolve;
    });
    return {
      later: () => waited.then(answer),
      lets: () =>
        act(() => {
          lets();
          return waited;
        }),
    };
  };

  it("Pay: its order’s Checkout opens over the time still held, and the sheet rises again after", async () => {
    await review(PLAIN);
    tick();
    const { later, lets } = waits(order(PLAIN));
    await press(payIt(PLAIN), later);
    await triesEveryWayOut();
    await lets();
    await answered();
    expect([checkout.opens, sheet().open]).toEqual([1, false]);
    expect(onClose).not.toHaveBeenCalled();
    act(checkout.closes);
    await answered();
    expect(sheet().open).toBe(true);
    expect(named(booking.close)?.disabled).toBe(false);
    expect(sent).toEqual(["POST /api/bookings"]);
  });

  it("a free Confirm: what came of it is said", async () => {
    await review(FREE);
    tick();
    const { later, lets } = waits(() => Response.json({ hold_id: FREE.id, checkout: null }, { status: 201 }));
    await press(pay.confirm, later);
    await triesEveryWayOut();
    await lets();
    await answered();
    expect(sheet().textContent).toContain(booking.confirming.free);
    expect(sent).toEqual(["POST /api/bookings"]);
  });

  it("a code coming off: its price is drawn on the time it is of", async () => {
    await review(CODED);
    const { later, lets } = waits(as(PLAIN));
    await press(booking.priceTable.removeCode, later);
    await triesEveryWayOut();
    await lets();
    await answered();
    expect(named(booking.priceTable.addCode)).toBeDefined();
    expect(named(booking.back)).toBeDefined();
  });

  it("Change, after a Confirm with no answer: it shows the wait itself, and has the keyboard again where they stay", async () => {
    await review(FREE);
    tick();
    await press(pay.confirm, lost, as(FREE));
    const { later, lets } = waits(gone);
    named(pay.changeAddress)?.focus();
    await press(pay.changeAddress, later, as(FREE));
    expect(named(pay.changeAddress)?.getAttribute("aria-busy")).toBe("true");
    expect(named(pay.confirm)?.getAttribute("aria-busy")).toBeNull();
    act(() => {
      (document.activeElement as HTMLElement).blur();
    });
    await lets();
    await answered();
    expect(said()).toEqual([booking.failedToStart]);
    expect(document.activeElement).toBe(named(pay.changeAddress));
    // And Tab still reaches it after.
    expect(document.activeElement?.hasAttribute("tabindex")).toBe(false);
  });

  it("a code that would not come off is said no more behind the question of leaving, nor after No", async () => {
    await review(CODED);
    await press(booking.priceTable.removeCode, lost, as(CODED));
    expect(said()).toEqual([errors.unknown]);
    act(() => {
      sheet().dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await answered();
    expect(document.body.textContent).toContain(booking.letGo.title);
    expect(said()).toEqual([]);
  });

  it.each(["before", "after"])(
    "a code that would not come off, answered %s its time was released: said no more on the next time picked",
    async (when) => {
      await review(CODED);
      const { later, lets } = waits(() =>
        Response.json({ error: { code: "price_settled", request_id: "r" } }, { status: 409 }),
      );
      await press(
        booking.priceTable.removeCode,
        later,
        as({ ...CODED, state: when === "before" ? "held" : "expired" }),
      );
      if (when === "before") {
        await lets();
        await answered();
        expect(said()).toHaveLength(1);
      }
      tell({ kind: "lapsed" });
      await answered();
      expect(sheet().textContent).toContain(booking.expired.title);
      if (when === "after") await lets();
      await answered();
      tell({ kind: "asking" });
      tell({ kind: "answered", picking: false, addressMissing: false });
      tell({ kind: "held", hold: holdOf({ id: "a1b2c3d4-0000-4000-8000-000000000002" }) });
      await answered();
      expect(sheet().textContent).toContain(pay.holding);
      expect(said()).toEqual([]);
    },
  );

  const NEXT = holdOf({ id: "a1b2c3d4-0000-4000-8000-000000000002" });
  /** What is pressed, on which time, and what the API then answers: to the press, once let through, and after it. */
  const LATE: readonly (readonly [string, Hold, (first: Answer) => Promise<void>, Answer, Answer])[] = [
    ...(
      [
        ["its price settled", refused("price_settled", 409), as(CODED)],
        ["its time over", refused("hold_expired", 409), as({ ...CODED, state: "expired" })],
        ["no answer", lost, lost],
      ] as const
    ).map(
      ([how, first, then]) =>
        [
          `a code coming off, ${how}`,
          CODED,
          (later: Answer) => press(booking.priceTable.removeCode, later, then),
          ...([first, then] as const),
        ] as const,
    ),
    ...(
      [
        ["no answer", lost, lost],
        ["not started", lost, as(PLAIN)],
        ["another price", order(PLAIN, 190000), as(PLAIN)],
      ] as const
    ).map(
      ([how, first, then]) =>
        [
          `Pay, ${how}`,
          PLAIN,
          (later: Answer) => press(payIt(PLAIN), later, then),
          ...([first, then] as const),
        ] as const,
    ),
    ...(["Back", "Change", "Yes, let it go"] as const).flatMap((way) =>
      (
        [
          ["still held", as(FREE)],
          ["not to be read", lost],
          ["gone", as({ ...FREE, state: "released" })],
        ] as const
      ).map(
        ([how, then]) =>
          [
            `${way}, ${how}`,
            FREE,
            async (later: Answer) => {
              await press(pay.confirm, lost, as(FREE));
              if (way === "Yes, let it go") {
                await press(booking.close);
                await press(booking.letGo.yes, later, then);
              } else await press(way === "Back" ? booking.back : pay.changeAddress, later, then);
            },
            ...([gone, then] as const),
          ] as const,
      ),
    ),
  ];
  /** Where they have gone on to as it is heard, each after the last. */
  const ON: readonly (readonly [string, readonly BookingEvent[]])[] = [
    ["the time released", []],
    ["the day and time", [{ kind: "asking" }, { kind: "answered", picking: false, addressMissing: false }]],
    ["the next time held", [{ kind: "held", hold: NEXT }]],
  ];

  it.each(LATE.flatMap(([what, ...rest]) => ON.map(([where], at) => [what, where, at, ...rest] as const)))(
    "%s: heard on %s, it is said nowhere, and does nothing there",
    async (_, __, at, hold, begins, first) => {
      await review(hold);
      tick();
      const { later, lets } = waits(first);
      await begins(later);
      tell({ kind: "lapsed" });
      for (const [, events] of ON.slice(0, at + 1)) events.forEach(tell);
      await answered();
      const drawn = () => [sheet().open, sheet().querySelector("h2")?.textContent, ...said()];
      const was = drawn();
      expect(was).not.toContain(undefined);
      await lets();
      await answered();
      await answered();
      expect(drawn()).toEqual(was);
      expect(onClose).not.toHaveBeenCalled();
      for (const [, events] of ON.slice(at + 1)) events.forEach(tell);
      await answered();
      expect(sheet().textContent).toContain(pay.holding);
      expect(said()).toEqual([]);
      expect(sent.filter((each) => each.includes(NEXT.id))).toEqual([]);
    },
  );

  it.each(befores.flatMap((before) => [CODED, PLAIN].map((next) => [before, next] as const)))(
    "%s: said no more once its time is over, nor on the next one held",
    async (before, { discount }) => {
      await stands(before, CODED);
      tell({ kind: "lapsed" });
      expect(said()).toEqual([`${booking.expired.title}${booking.expired.line}`]);
      for (const [, events] of ON.slice(0, 2)) events.forEach(tell);
      expect(said()).toEqual([]);
      tell({ kind: "held", hold: { ...NEXT, discount } });
      expect(said()).toEqual([]);
    },
  );

  it("a time let go, heard once the next has its order: that one still cannot be left for another", async () => {
    await review(FREE);
    tick();
    await press(pay.confirm, lost, as(FREE));
    await press(booking.close);
    const { later, lets } = waits(gone);
    await press(booking.letGo.yes, later);
    tell({ kind: "lapsed" });
    for (const [, events] of ON) events.forEach(tell);
    await answered();
    tick();
    await press(payIt(NEXT), order(NEXT));
    act(checkout.closes);
    await answered();
    expect([named(booking.back), named(pay.changeAddress)]).toEqual([undefined, undefined]);
    answers = [as({ ...FREE, state: "released" })];
    await lets();
    await answered();
    tick();
    expect([named(booking.back), named(pay.changeAddress)]).toEqual([undefined, undefined]);
  });

  it("a code coming off as the count itself ends, refused for it: said nowhere", async () => {
    ownClock();
    const soon = { ...CODED, expires_at: endsSoon() };
    const over = as({ ...soon, state: "expired" });
    await review(soon);
    const { later, lets } = waits(refused("hold_expired", 409));
    await press(booking.priceTable.removeCode, later, over, gone, over);
    await passes(LEFT_MS);
    expect(sheet().textContent).toContain(booking.expired.title);
    await lets();
    await answered();
    for (const [, events] of ON) events.forEach(tell);
    await answered();
    expect(sheet().textContent).toContain(pay.holding);
    expect(said()).toEqual([]);
  });

  it("a code coming off as its time runs out: its price brings no review back", async () => {
    await review(CODED);
    const { later, lets } = waits(as(PLAIN));
    await press(booking.priceTable.removeCode, later);
    tell({ kind: "lapsed" });
    await lets();
    await answered();
    expect(sheet().textContent).toContain(booking.expired.title);
    // Another time held since is the one on Review.
    tell({ kind: "asking" });
    tell({ kind: "answered", picking: false, addressMissing: false });
    tell({ kind: "held", hold: holdOf({ id: "a1b2c3d4-0000-4000-8000-000000000002" }) });
    tell({ kind: "repriced", hold: CODED });
    expect(sheet().textContent).not.toContain("WINTER10");
  });
});
