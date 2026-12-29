// A technician's Hours tab (apps/ops/src/technicians/TechnicianHours.tsx; docs/decisions/0210-booking-by-start-time.md):
// their week in lines, changed where it reads: the days and hours ops set sent as one week, the city's hours sent as
// none; and where their day starts. Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hours, weekLines } from "../../apps/ops/src/technicians/TechnicianHours.tsx";
import type { Technician } from "../../apps/ops/src/api.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { answered } from "./render-hook.ts";
import { timesOffered } from "./pickers.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const copy = technicians.hours;

const IMRAN: Technician = {
  id: "33333333-3333-4333-8333-333333333331",
  name: "Imran Qureshi",
  initials: "IQ",
  zone: null,
  city: "Gurgaon",
  mobile: "+919810000009",
  fits_trained: true,
  training_end_date: null,
  start_date: null,
  visits_to_come: 0,
  sign_in_stopped_at: null,
  out_of_codes: false,
  devices: [],
  leave: [],
  hours: [],
  home: null,
  radius_km: null,
  frappe_url: null,
};

let page: HTMLDivElement;
let root: Root;
let sent: { method: string; url: string; body: unknown }[];
let changed: number;

const button = (text: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === text);
const label = (text: string) =>
  [...document.querySelectorAll("label")].find((each) => each.textContent.trim() === text);
const opened = () => {
  act(() => {
    page.querySelector<HTMLButtonElement>(`button[aria-label="${EDITING.change} ${copy.title}"]`)?.click();
  });
};

function show(technician: Technician) {
  act(() => {
    root.render(
      createElement(Hours, {
        technician,
        onChange: () => {
          changed += 1;
          return Promise.resolve();
        },
      }),
    );
  });
}

beforeEach(() => {
  openDialogsAsJsdomCan();
  sent = [];
  changed = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      // Who is signed in is read as the page opens; nobody, here.
      if (url.endsWith("/api/whoami")) {
        return Promise.resolve(Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 }));
      }
      const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : null;
      sent.push({ method: init?.method ?? "GET", url, body });
      // The radius answers with what was set, as the route does; the week with its days.
      if (url.endsWith("/home")) return Promise.resolve(Response.json({ home: { label: "Sunrise Greens" } }));
      if (url.endsWith("/suggestions")) {
        const place = { place_id: "made-up-place", primary: "Sunrise Greens", secondary: "Sector 65, Gurugram" };
        return Promise.resolve(Response.json({ suggestions: [place], attribution: "Google Maps" }));
      }
      if (url.endsWith("/reach")) return Promise.resolve(Response.json(body));
      return Promise.resolve(Response.json({ days: [] }));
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
});

describe("a technician's week", () => {
  it("reads as runs of days with the same hours, Monday first, then the days off", () => {
    const days = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts: "09:00", ends: "18:00" }));
    expect(plain(weekLines([...days, { weekday: 6, starts: "10:00", ends: "14:30" }]))).toEqual([
      "Monday to Friday · 9:00 am to 6:00 pm",
      "Saturday · 10:00 am to 2:30 pm",
      "Off Sunday",
    ]);
    expect(weekLines([])).toEqual([copy.city]);
  });

  it("is sent as the days ticked, each at the hours chosen", async () => {
    show(IMRAN);
    expect(page.textContent).toContain(copy.city);
    opened();
    act(() => {
      label(copy.useCity)?.click();
    });
    act(() => {
      label("Sunday")?.click();
    });
    await act(async () => {
      button(EDITING.save)?.click();
      await answered();
    });
    expect(sent).toEqual([
      {
        method: "POST",
        url: `/api/technicians/${IMRAN.id}/hours`,
        body: { days: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00", ends: "20:00" })) },
      },
    ]);
    expect(changed).toBe(1);
  });

  it("is sent with the start picked from the grid and the end typed, on the quarter hour", async () => {
    show(IMRAN);
    opened();
    act(() => {
      label("Sunday")?.click();
    });
    const starts = label(copy.starts)?.control;
    const ends = label(copy.ends)?.control;
    if (!(starts instanceof HTMLInputElement) || !(ends instanceof HTMLInputElement)) throw new Error("no times");
    const offered = await timesOffered(starts);
    const quarterPastTen = offered.find((each) => each.getAttribute("aria-label") === "10:15 am");
    if (quarterPastTen === undefined) throw new Error("10:15 am is not offered");
    act(() => {
      quarterPastTen.click();
    });
    act(() => {
      ends.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(ends, "6:40 pm");
      ends.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      ends.blur();
    });
    await act(async () => {
      button(EDITING.save)?.click();
      await answered();
    });
    expect(sent.map((each) => each.body)).toEqual([
      { days: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "10:15", ends: "18:45" })) },
    ]);
  });

  // Every day and time is in view from the start: a day changed is their own week, with no box to untick first.
  it("shows their own week beneath the city's hours, and makes a day changed their own week", async () => {
    show(IMRAN);
    opened();
    const [city, own] = document.querySelectorAll<HTMLInputElement>(`input[type="radio"]`);
    expect(city?.checked).toBe(true);
    expect(own?.checked).toBe(false);
    expect(label("Sunday")).not.toBeNull();
    act(() => {
      label("Sunday")?.click();
    });
    expect(own?.checked).toBe(true);
    await act(async () => {
      button(EDITING.save)?.click();
      await answered();
    });
    expect(sent.map((each) => each.body)).toEqual([
      { days: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00", ends: "20:00" })) },
    ]);
  });

  it("marks what was refused, the days or when they end, and takes the keyboard there", async () => {
    show(IMRAN);
    opened();
    const save = () =>
      act(async () => {
        button(EDITING.save)?.click();
        await answered();
      });
    const days = () => document.querySelector(`[role="group"][aria-label="${copy.worksOn}"]`);
    const why = () => document.querySelector('[role="alert"]');
    const isMarked = (box: Element | null | undefined) =>
      box?.getAttribute("aria-invalid") === "true" &&
      box
        .getAttribute("aria-describedby")
        ?.split(" ")
        .includes(why()?.id ?? "") === true;
    const week = copy.weekdays.map((name) => label(name));
    act(() => {
      for (const day of week) day?.click();
    });
    await save();
    const ends = () => label(copy.ends)?.control;
    expect([why()?.textContent, isMarked(days()), isMarked(ends())]).toEqual([copy.errors.no_days, true, false]);
    expect(days()?.contains(document.activeElement)).toBe(true);
    act(() => {
      week[1]?.click();
    });
    const box = ends();
    if (!(box instanceof HTMLInputElement)) throw new Error("no end");
    act(() => {
      box.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "8:00 am");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      box.blur();
    });
    await save();
    expect([why()?.textContent, isMarked(days()), isMarked(ends())]).toEqual([copy.errors.ends, false, true]);
    expect(document.activeElement).toBe(ends());
    expect(sent.filter(({ method }) => method === "POST")).toEqual([]);
  });

  it("goes back to the city's hours as a week of no days", async () => {
    show({ ...IMRAN, hours: [{ weekday: 1, starts: "09:00", ends: "18:00" }] });
    opened();
    act(() => {
      label(copy.useCity)?.click();
    });
    await act(async () => {
      button(EDITING.save)?.click();
      await answered();
    });
    expect(sent.map((each) => each.body)).toEqual([{ days: [] }]);
  });
});

describe("how far they go from home", () => {
  const openReach = () => {
    act(() => {
      page.querySelector<HTMLButtonElement>(`button[aria-label="${EDITING.change} ${copy.reach}"]`)?.click();
    });
  };
  /** Types into the radius, as a person does, and saves. */
  const saveReach = async (typed: string) => {
    const input = document.querySelector<HTMLInputElement>("input[inputmode='numeric']");
    act(() => {
      if (input === null) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, typed);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      button(EDITING.save)?.click();
      await answered();
    });
  };

  it("sends their own radius, or none to go back to everyone's", async () => {
    show(IMRAN);
    openReach();
    await saveReach("12");
    show({ ...IMRAN, radius_km: 12 });
    openReach();
    await saveReach("");
    expect(sent.map((each) => [each.url, each.body])).toEqual([
      [`/api/technicians/${IMRAN.id}/reach`, { radius_km: 12 }],
      [`/api/technicians/${IMRAN.id}/reach`, { radius_km: null }],
    ]);
  });

  it("says what it takes, and sends nothing, for a radius past 60 km", async () => {
    show(IMRAN);
    openReach();
    await saveReach("61");
    expect(document.body.textContent).toContain(copy.errors.reach);
    expect(sent).toEqual([]);
  });
});

describe("where the day starts", () => {
  it("says where it is, or that it is not set", () => {
    show(IMRAN);
    expect(page.textContent).toContain(copy.noHome);
    show({ ...IMRAN, home: { label: "Sunrise Greens, Sector 65, Gurugram" } });
    expect(page.textContent).toContain("Sunrise Greens, Sector 65, Gurugram");
    expect(page.querySelector(`button[aria-label="${EDITING.change} ${copy.home}"]`)).not.toBeNull();
  });

  it("is searched for by name, and sent on Save alone, never what was typed after a place was chosen", async () => {
    vi.useFakeTimers();
    show(IMRAN);
    act(() => {
      page.querySelector<HTMLButtonElement>(`button[aria-label="${EDITING.change} ${copy.home}"]`)?.click();
    });
    const box = document.querySelector<HTMLInputElement>('input[role="combobox"]');
    if (box === null) throw new Error("no search");
    const type = (text: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        await vi.advanceTimersByTimeAsync(1000);
      });
    const choose = () => {
      act(() => {
        document
          .querySelector('[role="option"]')
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      });
    };
    const save = () =>
      act(async () => {
        button(EDITING.save)?.click();
        await vi.advanceTimersByTimeAsync(0);
      });
    const homes = () => sent.filter(({ url }) => url.endsWith("/home"));
    await type("Sunrise");
    choose();
    expect([box.value, homes()]).toEqual(["Sunrise Greens", []]);
    await type("Sunrise Gr");
    // Typed and not chosen: the box is marked, and asks for a place.
    await save();
    expect(box.getAttribute("aria-invalid")).toBe("true");
    const alert = document.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(copy.errors.place);
    const said = (box.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id));
    expect(said.some((each) => each !== null && (each === alert || each.contains(alert)))).toBe(true);
    expect(homes()).toEqual([]);
    choose();
    await save();
    expect(homes()).toMatchObject([{ body: { place_id: "made-up-place" } }]);
    expect(changed).toBe(1);
    vi.useRealTimers();
  });
});
