// The booking sheet's hair systems (apps/app/src/booking/steps/ServiceStep.tsx): the one the consultation recommended
// is marked beside its name, with who recommended it, and no other is; each price in its parts, and GST said once
// (docs/decisions/0361-prices-after-the-consultation.md).

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { OfferedService } from "../../apps/app/src/api.ts";
import {
  oneVisitService,
  ServiceStep,
  type Recommended,
  type SheetService,
  wantedOf,
} from "../../apps/app/src/booking/steps/ServiceStep.tsx";
import { booking, home, missing, pricesIncludeGst } from "../../apps/app/src/content.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const withGst = (rupees: number) => ({
  amount: rupees * 100,
  amount_ex_gst: Math.round((rupees * 100) / 1.18),
  gst_percent: 18,
});
const price = withGst(26_200);
const parts = { hair_system: withGst(25_000), service_visit: withGst(1_200) };
const SERVICES: OfferedService[] = [
  {
    type: "first_fit",
    tier: "essential",
    name: "Essential",
    description: null,
    minutes: 180,
    price,
    parts,
    add_ons: [],
  },
  { type: "first_fit", tier: "premium", name: "Premium", description: null, minutes: 180, price, parts, add_ons: [] },
];

const page = (
  recommended?: Recommended,
  services: readonly SheetService[] = SERVICES,
  chosen: { readonly service: SheetService; readonly ticked: readonly string[] } | null = null,
) => {
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(
    createElement(ServiceStep, {
      step: { at: 1, of: 2 },
      onClose: () => undefined,
      services,
      chosen: chosen?.service ?? null,
      recommended,
      onChoose: () => undefined,
      addOns: { ticked: chosen?.ticked ?? [], onChange: () => undefined },
      onNext: () => undefined,
    }),
  );
  return page;
};

const rows = (recommended?: Recommended) =>
  [...page(recommended).querySelectorAll("label")].map((label) => label.textContent);

describe("the hair systems a first fit is booked as", () => {
  it("marks the one the consultation recommended, with who recommended it", () => {
    const [essential, premium] = rows({ tier: "premium", by: "Imran" });
    expect(essential).not.toContain("Recommended");
    expect(premium).toContain("Recommended by Imran");
  });

  it("marks it without a name where the technician is not known, and marks none without a recommendation", () => {
    expect(rows({ tier: "essential", by: null })[0]).toContain("Recommended");
    expect(rows().join(" ")).not.toContain("Recommended");
  });

  it("gives each price with its hair system and service visit beneath it, and no GST beside it", () => {
    for (const row of rows()) {
      expect(plain(row)).toContain("Rs. 26,200Hair patch Rs. 25,000Service visit Rs. 1,200");
      expect(row).not.toContain("GST");
    }
  });

  it("says once, above the choices, that prices include GST", () => {
    const text = page().textContent;
    expect(text.split(pricesIncludeGst)).toHaveLength(2);
    expect(text.indexOf(pricesIncludeGst)).toBeLessThan(text.indexOf("Rs. 26,200"));
  });
});

describe("the consultation and fit in one visit (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md)", () => {
  it("is offered under the consultation, beside it, with no price and nothing said of GST", () => {
    const free = { amount: 0, amount_ex_gst: 0, gst_percent: 0 };
    const consultation: SheetService = {
      type: "consultation",
      tier: "standard",
      name: "Demo",
      description: null,
      minutes: 60,
      price: free,
      parts: null,
      add_ons: [],
    };
    const shown = page(undefined, [consultation, oneVisitService({ minutes: 120, add_ons: [] })]);
    expect([...shown.querySelectorAll("h3")].map((heading) => heading.textContent)).toEqual(["Demo"]);
    const [alone, both] = [...shown.querySelectorAll("label")].map((label) => label.textContent);
    expect(alone).toContain("Free");
    expect(both).toContain("Demo and fit");
    expect(both).toContain(home.oneVisit.unpriced);
    expect(both).not.toMatch(/Free|Rs\./);
    expect(shown.textContent).not.toContain(pricesIncludeGst);
  });

  it("goes nowhere with nothing chosen: Continue asks for a visit, the step's own word, and goes to the first", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    openDialogsAsJsdomCan();
    const shown = document.createElement("div");
    document.body.append(shown);
    const root = createRoot(shown);
    const onNext = vi.fn();
    const step = {
      ...{ step: { at: 1, of: 2 }, services: SERVICES, chosen: null, addOns: { ticked: [], onChange: vi.fn() } },
      ...{ onClose: vi.fn(), onChoose: vi.fn(), onNext },
    };
    act(() => {
      root.render(createElement(ServiceStep, step));
    });
    act(() => {
      [...shown.querySelectorAll("button")].find((each) => each.textContent === booking.service.continue)?.click();
    });
    expect(onNext).not.toHaveBeenCalled();
    expect(shown.textContent).toContain(missing.pickHairSystem);
    expect(document.activeElement).toBe(shown.querySelector('input[type="radio"]'));
    act(() => {
      root.unmount();
    });
    shown.remove();
    vi.unstubAllGlobals();
  });
});

describe("add-ons under the visit chosen (docs/decisions/0431-add-ons.md)", () => {
  const addOns = [
    { code: "dye", name: "Dye", minutes: 30, price: withGst(800) },
    { code: "scalp_care", name: "Scalp care", minutes: 20, price: withGst(500) },
  ];
  const [essential, premium] = SERVICES as [OfferedService, OfferedService];
  const boxOf = (shown: HTMLElement, name: string) =>
    [...shown.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((box) =>
      box.closest("label")?.textContent.startsWith(name),
    );

  it("are offered once a visit offered with them is chosen, each with its minutes and price, unticked", () => {
    const withAddOns = { ...essential, add_ons: addOns };
    expect(boxOf(page(undefined, [withAddOns, premium]), "Dye")).toBeUndefined();
    const shown = page(undefined, [withAddOns, premium], { service: withAddOns, ticked: [] });
    expect(shown.textContent).toContain(booking.service.addToVisit);
    expect(boxOf(shown, "Dye")?.closest("label")?.textContent).toBe(
      `Dye${booking.service.addOnMinutes(30)}${keptWhole("Rs. 800")}`,
    );
    expect(boxOf(shown, "Scalp care")?.closest("label")?.textContent).toBe(
      `Scalp care${booking.service.addOnMinutes(20)}${keptWhole("Rs. 500")}`,
    );
    expect(boxOf(shown, "Dye")?.checked).toBe(false);
    const ticked = page(undefined, [withAddOns, premium], { service: withAddOns, ticked: ["scalp_care"] });
    expect(boxOf(ticked, "Dye")?.checked).toBe(false);
    expect(boxOf(ticked, "Scalp care")?.checked).toBe(true);
  });

  it("are not offered with a visit that has none", () => {
    const shown = page(undefined, [{ ...essential, add_ons: addOns }, premium], { service: premium, ticked: ["dye"] });
    expect(shown.textContent).not.toContain(booking.service.addToVisit);
    expect(boxOf(shown, "Dye")).toBeUndefined();
  });

  it("send only those ticked that the visit offers", () => {
    const withAddOns = { ...essential, add_ons: addOns };
    expect(wantedOf(withAddOns, ["scalp_care", "gone"])).toEqual({
      type: "first_fit",
      tier: "essential",
      addOns: ["scalp_care"],
    });
    expect(wantedOf(premium, ["dye"])).toEqual({ type: "first_fit", tier: "premium" });
  });
});
