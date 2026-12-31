// The booking sheet's review (apps/app/src/booking/steps/PayStep.tsx): what it says a visit costs, now and if it is
// changed later, a payment that failed, the ways back, and when Pay can be tapped.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Hold, MoveTerms } from "../../apps/app/src/api.ts";
import { PayStep } from "../../apps/app/src/booking/steps/PayStep.tsx";
import { booking, change, missing } from "../../apps/app/src/content.ts";
import { priceFigures } from "../../apps/app/src/lib/money.ts";
import { listDate, yearInIndia } from "../../packages/web-kit/dates.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { holdOf, minutesFromNow } from "./app-holds.ts";

const copy = booking.pay;
const names = booking.priceTable;
const PAID_ON = "2026-11-20";

let page: HTMLElement;
let root: Root;
let paid: number;
let tapped: string[];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // The DOM here draws nothing, so there is nothing to scroll; a failed payment's notice asks to be brought into view.
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  paid = 0;
  tapped = [];
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const ADDRESS = {
  line1: "Flat 4B, Sea Breeze",
  line2: null,
  locality: "Bandra West",
  city: "Mumbai",
  pincode: "400050",
  access_notes: null,
};

const draw = (
  hold: Hold,
  over: {
    busy?: boolean;
    problem?: string | null;
    failed?: boolean;
    unfinished?: boolean;
    leavable?: boolean;
    moving?: MoveTerms;
  } = {},
) => {
  act(() => {
    root.render(
      createElement(PayStep, {
        hold,
        moving: over.moving,
        address: ADDRESS,
        failed: over.failed ?? false,
        unfinished: over.unfinished ?? false,
        step: { at: 2, of: 2 },
        onBack: over.leavable === false ? undefined : () => tapped.push("back"),
        onClose: () => tapped.push("close"),
        onChangeAddress: over.leavable === false ? undefined : () => tapped.push("address"),
        busy: over.busy ?? false,
        problem: over.problem ?? null,
        asking: false,
        leavingBy: null,
        onPress: () => undefined,
        onSay: () => undefined,
        once: (work) => work(),
        onPay: () => (paid += 1),
        onHold: () => undefined,
      }),
    );
  });
};

/** The step's one primary button: Pay, or Confirm for a visit that costs nothing. */
const payButton = () => {
  const button = [...page.querySelectorAll("button")].find(
    (each) => each.textContent.startsWith(copy.pay("")) || each.textContent === copy.confirm,
  );
  if (button === undefined) throw new Error("no Pay button");
  return button;
};

/** Ticks the box that agrees to the terms and the privacy policy. */
const agree = () => {
  const box = [...page.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((each) =>
    each.closest("label")?.textContent.includes(copy.agree.terms),
  );
  if (box === undefined) throw new Error("no agreement");
  act(() => {
    box.click();
  });
};

describe("the review", () => {
  it("asks a visit's price, and pays at a tap once the terms are agreed to", () => {
    draw(holdOf());
    expect(payButton().textContent).toBe(copy.pay(rupees(200000)));
    agree();
    act(() => {
      payButton().click();
    });
    expect(paid).toBe(1);
  });

  // Counsel asks for a tick of the client's own wherever they pay, the terms and the privacy policy each a link.
  it("sends nothing until the client agrees to the terms and the privacy policy, each a link in a new tab", () => {
    draw(holdOf());
    const box = page.querySelector('input[type="checkbox"]');
    act(() => {
      payButton().click();
    });
    expect([paid, box?.getAttribute("aria-invalid"), document.activeElement]).toEqual([0, "true", box]);
    expect(page.textContent).toContain(missing.agreeTerms);
    const links = [...page.querySelectorAll("a")].filter((link) => /\/(terms|privacy)$/.test(link.href));
    expect(links.map((link) => [link.textContent.split("\u2060")[0], link.target])).toEqual([
      [copy.agree.terms, "_blank"],
      [copy.agree.privacy, "_blank"],
    ]);
    agree();
    expect(page.textContent).not.toContain(missing.agreeTerms);
  });

  it("names the agreement's box by its line alone, and leaves the new tab to its links", () => {
    draw(holdOf());
    const line = Object.values(copy.agree).join("");
    expect(page.querySelectorAll(`input[type="checkbox"][aria-label="${line}"]`)).toHaveLength(1);
  });

  it("confirms a visit a free service visit covers, with the credit it uses and no code box", () => {
    draw(holdOf({ credit: { remaining: 2 } }));
    expect(payButton().textContent).toBe(copy.confirm);
    expect(page.textContent).toContain(copy.credit.used);
    expect(page.textContent).toContain(copy.credit.remaining(2));
    expect(page.textContent).toContain(copy.credit.note(24));
    expect(page.querySelector(`[aria-label="${names.addCode}"]`)).toBeNull();
  });

  it("says when changes stop being free, and what is kept after that", () => {
    draw(holdOf());
    expect(page.textContent).toContain(copy.afterThat.trim());
    expect(page.textContent).not.toContain("hours away");
  });

  it("keeps a time on one line under the track, however narrow the phone", () => {
    draw(holdOf());
    const line = page.querySelector("#booking-changing + [aria-hidden]")?.textContent ?? "";
    expect(line).toMatch(/\d:\d\d\u00a0[ap]m/);
  });

  it("says at once what a change keeps for a visit already inside its notice", () => {
    draw(holdOf({ free_until: minutesFromNow(-5) }));
    expect(page.textContent).toContain(copy.insideNotice.payment(24, rupees(200000)));
  });

  it("says a change is free at any time where ops sold it so", () => {
    draw(holdOf({ late_change_charge: "nothing" }));
    expect(page.textContent).toContain(copy.freeAnyTime);
  });

  it("shows the problem it was given, as an alert", () => {
    draw(holdOf(), { problem: booking.creditGone });
    expect(page.querySelector('[role="alert"]')?.textContent).toBe(booking.creditGone);
  });

  it("holds Pay while the booking is starting, and once the hold has run out", () => {
    draw(holdOf(), { busy: true });
    agree();
    act(() => {
      payButton().click();
    });
    expect(paid).toBe(0);
    draw(holdOf({ expires_at: minutesFromNow(-1) }));
    expect(payButton().disabled).toBe(true);
    draw(holdOf());
    agree();
    expect(payButton().disabled).toBe(false);
  });

  it("lists the visit, when, who comes and where, with a way to change the address", () => {
    draw(holdOf());
    const facts = [...page.querySelectorAll("dt")].map((term) => term.textContent);
    expect(facts.slice(0, 4)).toEqual([copy.visit, copy.when, copy.technician, copy.address]);
    expect(page.textContent).toContain(copy.assigned);
    expect(page.textContent).toContain(ADDRESS.line1);
    const change = [...page.querySelectorAll("button")].find((button) => button.textContent === copy.changeAddress);
    act(() => {
      change?.click();
    });
    expect(tapped).toEqual(["address"]);
  });

  it("says a payment that failed at its head, Pay trying again", () => {
    draw(holdOf(), { failed: true });
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(booking.failed.title);
    agree();
    act(() => {
      payButton().click();
    });
    expect(paid).toBe(1);
  });

  it("steps back to the day and time", () => {
    draw(holdOf());
    const back = page.querySelector<HTMLButtonElement>(`button[aria-label="${booking.back}"]`);
    act(() => {
      back?.click();
    });
    expect(tapped).toEqual(["back"]);
  });

  it("offers no way back, nor a change of address, while the hold may not be left", () => {
    draw(holdOf(), { leavable: false });
    expect(page.querySelector(`button[aria-label="${booking.back}"]`)).toBeNull();
    expect([...page.querySelectorAll("button")].some((button) => button.textContent === copy.changeAddress)).toBe(
      false,
    );
  });

  it("says the time is still held once Checkout is closed unpaid", () => {
    draw(holdOf(), { unfinished: true });
    const said = [...page.querySelectorAll('[role="status"]')].map((status) => status.textContent);
    expect(said).toContain(copy.notCompleted);
  });

  // A move keeps its visit's own address, which the profile's may no longer be, free, late or charged alike.
  it("shows a move no address, and no way to change it", () => {
    const move = (cost: MoveTerms["cost"]): MoveTerms => ({
      visit_id: "visit-1",
      type: "service",
      notice: cost === "free" ? "free" : "late",
      notice_hours: 24,
      free_until: minutesFromNow(60),
      paid: 200000,
      credit: null,
      cost,
      price: { amount_ex_gst: 0, amount: 0, gst_percent: 0 },
    });
    for (const cost of ["free", "late_fee", "charged"] as const) {
      draw(holdOf(), { moving: move(cost) });
      expect(page.textContent).not.toContain(ADDRESS.line1);
      const terms = [...page.querySelectorAll("dt")].map((term) => term.textContent);
      expect(terms).not.toContain(copy.address);
      expect([...page.querySelectorAll("button")].some((button) => button.textContent === copy.changeAddress)).toBe(
        false,
      );
    }
  });
});

/** The price's rows, each its name and its amount as they are read. */
const rows = () =>
  [...page.querySelectorAll('[role="row"]')].map(
    (row) => [...row.children].map((cell) => cell.textContent) as [string, string],
  );

const money = (amount: number) => ({ amount, amount_ex_gst: amount, gst_percent: 0 });

describe("what the review says a visit costs", () => {
  const PARTS = { hair_system: money(2_800_000), service_visit: money(200_000) };
  const FIT = { type: "first_fit", list_parts: PARTS, price: money(3_000_000), total: 3_000_000 } as const;
  const parts = [
    [names.hairPatch, rupees(2_800_000)],
    [names.serviceVisit, rupees(200_000)],
  ];
  const coded = { code: "WINTER10", amount_ex_gst: 100_000, list_price: money(2_400_000) };
  const move = (over: Partial<MoveTerms>): MoveTerms => ({
    ...{ visit_id: "visit-1", type: "service", notice: "free", notice_hours: 24, free_until: minutesFromNow(60) },
    ...{ paid: 200_000, credit: null, cost: "free", price: money(0) },
    ...over,
  });

  it.each<[string, Partial<Hold>, MoveTerms | undefined, string[][]]>([
    ["a demo", { type: "consultation", price: money(0), total: 0 }, undefined, []],
    [
      "a service",
      {},
      undefined,
      [
        [names.code, names.add],
        [names.total, rupees(200_000)],
      ],
    ],
    ["a first fit", FIT, undefined, [...parts, [names.code, names.add], [names.total, rupees(3_000_000)]]],
    [
      "a first fit with a code and an advance",
      {
        ...FIT,
        price: money(2_300_000),
        total: 2_900_000,
        advance: 600_000,
        advance_paid_on: PAID_ON,
        discount: coded,
      },
      undefined,
      [
        ...parts,
        ["WINTER10", rupees(-100_000)],
        [names.total, rupees(2_900_000)],
        [names.advance(listDate(PAID_ON, yearInIndia(Date.now()))), rupees(-600_000)],
        [names.toPay, rupees(2_300_000)],
      ],
    ],
    [
      "a first fit its advance covers",
      { ...FIT, price: money(0), advance: 9_000_000, advance_paid_on: null },
      undefined,
      [
        ...parts,
        [names.code, names.add],
        [names.total, rupees(3_000_000)],
        [names.advance(null), rupees(-9_000_000)],
        [names.toPay, rupees(0)],
      ],
    ],
    [
      "a service a code covers",
      { price: money(0), total: 0, discount: { ...coded, list_price: money(200_000) } },
      undefined,
      [
        ["WINTER10", rupees(-200_000)],
        [names.total, rupees(0)],
      ],
    ],
    ["a move in place, free", { move_kind: "move", price: money(0), total: 0 }, move({}), []],
    [
      "a move in place for its late fee",
      { ...FIT, list_parts: null, move_kind: "move", price: money(118_000), total: 118_000 },
      move({ cost: "late_fee", price: money(118_000) }),
      [[names.total, rupees(118_000)]],
    ],
    [
      "a late move paid again, its code carried",
      {
        ...FIT,
        move_kind: "replace",
        price: money(2_900_000),
        total: 2_900_000,
        discount: { ...coded, list_price: money(3_000_000) },
      },
      move({ cost: "charged" }),
      [...parts, ["WINTER10", rupees(-100_000)], [names.total, rupees(2_900_000)]],
    ],
  ])("adds up for %s", (_, over, moving, expected) => {
    draw(holdOf(over), moving === undefined ? {} : { moving });
    expect(rows()).toEqual(expected);
    // The code a late move carries stays on it.
    const cross = page.querySelector(`[aria-label="${names.removeCode}"]`);
    expect(cross !== null).toBe(moving === undefined && over.discount !== undefined);
  });

  it("says at its head what a move costs now, where the hold charges what the sheet did not say", () => {
    const text = () => page.textContent;
    draw(holdOf({ move_kind: "replace" }), { moving: move({}) });
    expect(text()).toContain(change.move.charged(rupees(200_000)));
    expect(text()).not.toContain(change.move.carriesOver(rupees(200_000)));
    draw(holdOf({ move_kind: "move", price: money(0), total: 0 }), { moving: move({}) });
    expect(text()).not.toContain(change.move.charged(rupees(200_000)));
    expect(text()).toContain(change.move.carriesOver(rupees(200_000)));
  });
});

describe("a visit held with add-ons (docs/decisions/0431-add-ons.md)", () => {
  const DYE = {
    code: "dye",
    name: "Dye",
    minutes: 30,
    price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 },
  };
  const SCALP = {
    code: "scalp_care",
    name: "Scalp care",
    minutes: 20,
    price: { amount: 50_000, amount_ex_gst: 47_619, gst_percent: 5 },
  };
  const dyed = (over: Partial<Hold> = {}) =>
    holdOf({
      service: { tier: "standard", name: "Service visit", minutes: 140 },
      price: { amount: 250_000, amount_ex_gst: 233_809, gst_percent: 18 },
      total: 250_000,
      add_ons: [DYE, SCALP],
      ...over,
    });
  const DISCOUNT = {
    code: "WINTER10",
    amount_ex_gst: 23_381,
    list_price: { amount: 250_000, amount_ex_gst: 233_809, gst_percent: 18 },
  };
  const line = (name: string) => rows().find(([each]) => each === name)?.[1];
  const fact = (name: string) =>
    [...page.querySelectorAll("dt")].find((term) => term.textContent === name)?.nextElementSibling?.textContent;

  it("names the visit with its add-ons and its whole length, then each part's price on its line", () => {
    draw(dyed());
    expect(fact(copy.visit)).toBe(`Service visit, dye and scalp care${booking.length(140)}`);
    expect(rows()).toEqual([
      ["Service visit", rupees(120_000)],
      ["Dye", rupees(80_000)],
      ["Scalp care", rupees(50_000)],
      [names.code, names.add],
      [names.total, `${rupees(250_000)}${priceFigures(dyed().price).split ?? ""}`],
    ]);
    expect(payButton().textContent).toBe(copy.pay(rupees(250_000)));
  });

  it("names one add-on alone as the visit and it", () => {
    draw(dyed({ add_ons: [DYE], price: { amount: 200_000, amount_ex_gst: 186_190, gst_percent: 18 } }));
    expect(fact(copy.visit)).toBe(`${copy.withAddOns("Service visit", ["Dye"])}${booking.length(140)}`);
    expect(fact(copy.visit)).toContain("Service visit and dye");
    expect(line("Scalp care")).toBeUndefined();
  });

  it("says every part free where a free service visit covers the visit", () => {
    draw(dyed({ credit: { remaining: 2 } }));
    expect(fact("Service visit")).toBe(copy.free);
    expect(fact("Dye")).toBe(copy.free);
    expect(fact("Scalp care")).toBe(copy.free);
    expect(payButton().textContent).toBe(copy.confirm);
  });

  it("prices the parts before a code, the code coming off the whole", () => {
    const price = { amount: 225_000, amount_ex_gst: 210_428, gst_percent: 18 };
    draw(dyed({ price, total: 225_000, discount: DISCOUNT }));
    expect([line("Service visit"), line("Dye"), line("Scalp care"), line("WINTER10")]).toEqual(
      [120_000, 80_000, 50_000, -25_000].map(rupees),
    );
    expect(payButton().textContent).toBe(copy.pay(rupees(225_000)));
  });
});
