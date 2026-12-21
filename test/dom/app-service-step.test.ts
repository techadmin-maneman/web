// The booking sheet's hair systems (apps/app/src/booking/steps/ServiceStep.tsx): the one the consultation recommended
// is marked beside its name, with who recommended it, and no other is; each price in its parts, and GST said once
// (docs/decisions/0361-prices-after-the-consultation.md).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OfferedService } from "../../apps/app/src/api.ts";
import {
  oneVisitService,
  ServiceStep,
  type Recommended,
  type SheetService,
} from "../../apps/app/src/booking/steps/ServiceStep.tsx";
import { booking, home, missing, pricesIncludeGst } from "../../apps/app/src/content.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const withGst = (rupees: number) => ({
  amount: rupees * 100,
  amount_ex_gst: Math.round((rupees * 100) / 1.18),
  gst_percent: 18,
});
const price = withGst(26_200);
const parts = { hair_system: withGst(25_000), service_visit: withGst(1_200) };
const SERVICES: OfferedService[] = [
  { type: "first_fit", tier: "essential", name: "Essential", description: null, minutes: 180, price, parts, dye: null },
  { type: "first_fit", tier: "premium", name: "Premium", description: null, minutes: 180, price, parts, dye: null },
];

const page = (
  recommended?: Recommended,
  services: readonly SheetService[] = SERVICES,
  chosen: { readonly service: SheetService; readonly dyed: boolean } | null = null,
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
      dye: { checked: chosen?.dyed ?? false, onChange: () => undefined },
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
      dye: null,
    };
    const shown = page(undefined, [consultation, oneVisitService({ minutes: 120, dye_minutes: null })]);
    expect([...shown.querySelectorAll("h3")].map((heading) => heading.textContent)).toEqual(["Demo"]);
    const [alone, both] = [...shown.querySelectorAll("label")].map((label) => label.textContent);
    expect(alone).toContain("Free");
    expect(both).toContain("Demo and fit");
    expect(both).toContain(home.oneVisit.unpriced);
    expect(both).not.toMatch(/Free|Rs\./);
    expect(shown.textContent).not.toContain(pricesIncludeGst);
    // Nothing chosen yet: Continue waits for a visit, the step's own word.
    expect(shown.textContent).toContain(missing.pickVisit);
  });
});

describe("dye under the visit chosen (docs/decisions/0428-dye.md)", () => {
  const dye = { minutes: 30, price: withGst(800) };
  const [essential, premium] = SERVICES as [OfferedService, OfferedService];
  const dyeBox = (shown: HTMLElement) =>
    [...shown.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((box) =>
      box.closest("label")?.textContent.includes(booking.service.dye),
    );

  it("is offered once a visit offered with dye is chosen, its minutes and price beside it, unticked", () => {
    const withDye = { ...essential, dye };
    expect(dyeBox(page(undefined, [withDye, premium]))).toBeUndefined();
    const shown = page(undefined, [withDye, premium], { service: withDye, dyed: false });
    expect(shown.textContent).toContain(booking.service.addToVisit);
    expect(dyeBox(shown)?.closest("label")?.textContent).toBe(
      `${booking.service.dye}${booking.service.dyeMinutes(30)}Rs. 800`,
    );
    expect(dyeBox(shown)?.checked).toBe(false);
    expect(dyeBox(page(undefined, [withDye, premium], { service: withDye, dyed: true }))?.checked).toBe(true);
  });

  it("is not offered with a visit that has none", () => {
    const shown = page(undefined, [{ ...essential, dye }, premium], { service: premium, dyed: true });
    expect(shown.textContent).not.toContain(booking.service.addToVisit);
    expect(dyeBox(shown)).toBeUndefined();
  });
});
