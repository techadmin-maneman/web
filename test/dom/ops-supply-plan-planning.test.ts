// The Supply plan's other two views in the console (apps/ops/src/supply-plan/; docs/decisions/0182-the-events-calendar.md):
// the forecast one city at a time, opening to what makes it, with how right it was (docs/decisions/0183-forecast-accuracy.md), and the events
// calendar, an event added and one taken off. Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SupplyPlanScreen } from "../../apps/ops/src/supply-plan/SupplyPlanScreen.tsx";
import { supplyPlan as copy } from "../../apps/ops/src/content/supply-plan.ts";
import { answered } from "./render-hook.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { contractChecked } from "./contract-fetch.ts";
import { chooseDays } from "./pickers.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

const WEDDINGS = {
  id: "ev-1",
  name: "Wedding season",
  city: "Gurgaon",
  starts_on: "2026-11-01",
  ends_on: "2026-11-30",
  uplift_percent: 25,
};
const CALENDAR = { events: [WEDDINGS], cities: ["Gurgaon", "Delhi"] };
const RUN = { run_on: "2026-09-21", period_days: 7, horizon_periods: 2, due_rate: 0.8, fit_rate: 0.5 };
const line = (city: string, period: number, expected: number, high: number) => ({
  consumable_code: "solvent",
  name: "Solvent",
  unit: "ml",
  city,
  period,
  booked: expected,
  due: 0,
  pipeline: 0,
  baseline: 0,
  expected,
  high,
});

const ACCURACY = {
  periods: [
    {
      period_start: "2026-09-14",
      period_days: 7,
      expected: 13,
      actual: 14,
      error_percent: 50,
      bias_percent: -7,
      within_high_percent: 67,
    },
  ],
  items: [{ consumable_code: "gel", name: "Gel", expected: 3, actual: 0, error_percent: 0, bias_percent: 0 }],
};

let page: HTMLDivElement;
let root: Root;
let posted: { path: string; body: unknown }[];
let asked: string[];
let next: unknown;

// Add an event opens its form in a drawer, drawn over the page: buttons and boxes are looked for in the document.
const button = (text: string) =>
  [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === text);

async function settle() {
  await answered();
}

function type(input: HTMLInputElement | HTMLSelectElement | null | undefined, value: string) {
  act(() => {
    if (input === null || input === undefined) return;
    const prototype = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

const box = (label: string) => {
  const id =
    [...document.body.querySelectorAll("label")].find((each) => each.textContent.trim() === label)?.htmlFor ?? "";
  return document.body.querySelector<HTMLInputElement>(`[id="${id}"]`);
};

beforeEach(() => {
  openDialogsAsJsdomCan();
  // The forecast's first week, so neither of its periods is over.
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-22T06:00:00.000Z"));
  posted = [];
  asked = [];
  next = CALENDAR;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (init?.method === "POST") {
        posted.push({ path: address.pathname, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
        return Promise.resolve(
          Response.json(next, { status: typeof next === "object" && next !== null && "error" in next ? 400 : 200 }),
        );
      }
      if (address.pathname === "/api/demand-events") return Promise.resolve(Response.json(CALENDAR));
      if (address.pathname === "/api/stock/forecast-accuracy") {
        const measured = address.searchParams.get("city") === "Gurgaon" ? ACCURACY : { periods: [], items: [] };
        return Promise.resolve(Response.json(measured));
      }
      if (address.pathname === "/api/stock/forecast") {
        const city = address.searchParams.get("city") ?? "";
        asked.push(city);
        const lines = city === "Gurgaon" ? [line(city, 0, 12, 15), line(city, 1, 4.25, 4.25)] : [];
        return Promise.resolve(Response.json({ run: RUN, lines }));
      }
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The page, turned to one of its views. The plan's own read fails here, and the other two views stand without it. */
async function show(view: string) {
  act(() => {
    root.render(createElement(SupplyPlanScreen));
  });
  await settle();
  act(() => {
    [...page.querySelectorAll("button")].find((each) => each.textContent.startsWith(view))?.click();
  });
  await settle();
}

describe("the forecast and the events calendar", () => {
  it("shows the first city’s forecast with each high case, and another city’s when picked", async () => {
    await show(copy.forecast.title);
    expect(asked).toEqual(["Gurgaon"]);
    const forecast = page.querySelector('section[aria-labelledby="plan-forecast"]');
    expect(forecast?.textContent).toContain("Solvent");
    expect(forecast?.textContent).toContain(copy.forecast.high("15"));
    expect(forecast?.textContent).toContain("4.3");
    expect(forecast?.textContent).toContain(copy.accuracy.bias(-7));
    expect(forecast?.textContent).not.toContain("+0%");
    expect(forecast?.textContent).toContain("Gel");
    // Half a bar for a period 50% off: a full one stands for 100%, not for the furthest off.
    const bar = forecast?.querySelector<HTMLElement>('figure [aria-hidden="true"] > span');
    expect(bar?.style.getPropertyValue("--local-share")).toBe("50%");
    act(() => {
      button("Solvent")?.click();
    });
    const layers = [...(forecast?.querySelectorAll("tbody tr") ?? [])].slice(1, 5);
    expect(layers.map((row) => row.querySelector("th")?.textContent)).toEqual(Object.values(copy.forecast.layers));
    type(page.querySelector("select"), "Delhi");
    await settle();
    expect(asked).toEqual(["Gurgaon", "Delhi"]);
    expect(page.textContent).toContain(copy.forecast.empty("Delhi"));
    expect(page.textContent).toContain(copy.accuracy.none);
  });

  it("adds an event, refuses one that ends first, and takes one off", async () => {
    await show(copy.eventsView);
    expect(page.textContent).toContain("Wedding season");
    expect(page.textContent).toContain(copy.events.change(25));
    act(() => {
      button(copy.events.add)?.click();
    });
    type(box(copy.events.name), "Diwali");
    await chooseDays("Dates", { from: "2026-11-08", to: "2026-11-12" });
    type(box(copy.events.percent), "-10");
    next = { error: { code: "invalid_request", fields: ["ends_on"], request_id: "r-2" } };
    await act(async () => {
      button(copy.events.save)?.click();
      await answered();
    });
    expect(document.body.textContent).toContain(copy.events.errors.ends_on);

    const diwali = { ...WEDDINGS, id: "ev-2", name: "Diwali", city: null, uplift_percent: -10 };
    next = { ...CALENDAR, events: [WEDDINGS, diwali] };
    await act(async () => {
      button(copy.events.save)?.click();
      await answered();
    });
    expect(posted[1]).toEqual({
      path: "/api/demand-events",
      body: { name: "Diwali", city: null, starts_on: "2026-11-08", ends_on: "2026-11-12", uplift_percent: -10 },
    });
    expect(document.body.textContent).toContain(copy.events.added);
    expect(page.textContent).toContain(copy.events.change(-10));

    next = { ...CALENDAR, events: [diwali] };
    await act(async () => {
      page.querySelector<HTMLButtonElement>(`button[aria-label="${copy.events.remove("Wedding season")}"]`)?.click();
      await answered();
    });
    expect(posted[2]?.path).toBe("/api/demand-events/ev-1/remove");
    expect(page.textContent).not.toContain("Wedding season");
    expect(document.body.textContent).toContain(copy.events.removed);
  });
});
