// Launches, readiness, pauses and what stopping leaves, under Areas › Served (apps/ops/src/areas/Launches.tsx,
// apps/ops/src/areas/Chosen.tsx; ADR 0221). Every pincode is real only as a number.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PincodeLaunch, ServedPincode } from "../../apps/ops/src/api.ts";
import { areas } from "../../apps/ops/src/content/areas.ts";
import { LaunchList } from "../../apps/ops/src/areas/Launches.tsx";
import { ChosenPincodes } from "../../apps/ops/src/areas/Chosen.tsx";
import { review, states } from "../../apps/ops/src/content.ts";
import { shortDate } from "../../packages/web-kit/dates.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-02T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const row = (pincode: string, served: boolean, pausedUntil: string | null = null): ServedPincode => ({
  pincode,
  area: "Bandra West",
  neighbourhoods: [],
  city: "Mumbai",
  served,
  launch_on: null,
  waiting: 0,
  to_alert: 0,
  paused_until: pausedUntil,
  deletable: false,
});

const LAUNCH: PincodeLaunch = {
  id: "11111111-1111-4111-8111-111111111111",
  city: "Mumbai",
  go_live_on: "2026-11-05",
  state: "scheduled",
  pincodes: [{ pincode: "400050", area: "Bandra West" }],
  created_by: "ops@maneman.in",
  created_at: "2026-10-25T10:00:00.000Z",
  live_at: null,
  alerted: null,
  cancelled_at: null,
  held_because: null,
};

let page: HTMLDivElement;
let root: Root;
let sent: { path: string; body: unknown }[];
let listed: PincodeLaunch[] | null;

const button = (text: string) =>
  [...page.querySelectorAll("button")].find((each) => each.textContent.trim() === text) ?? null;

async function press(element: HTMLElement | null) {
  act(() => {
    element?.click();
  });
  await answered();
}

beforeEach(() => {
  sent = [];
  listed = [LAUNCH];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://fake.maneman.test").pathname;
      // Who is signed in is read as the bar opens; nobody, here, so the API decides.
      if (path === "/api/whoami") {
        return Promise.resolve(Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 }));
      }
      const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : null;
      if ((init?.method ?? "GET") === "POST") sent.push({ path, body });
      if (path === "/api/pincode-launches" && init?.method === "POST") {
        return Promise.resolve(Response.json(LAUNCH, { status: 201 }));
      }
      if (path === "/api/pincode-launches") {
        if (listed !== null) return Promise.resolve(Response.json({ launches: listed }));
        return Promise.resolve(Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 }));
      }
      if (path.endsWith("/cancel")) {
        const cancelled = { ...LAUNCH, state: "cancelled" as const, cancelled_at: LAUNCH.created_at };
        listed = [cancelled];
        return Promise.resolve(Response.json(cancelled));
      }
      if (path === "/api/pincode-launches/readiness") {
        return Promise.resolve(
          Response.json({
            checks: [
              { check: "technicians", ready: true, count: 2 },
              { check: "stockroom", ready: false, count: 0 },
            ],
          }),
        );
      }
      if (path === "/api/service-area/pause") return Promise.resolve(Response.json({ changed: 1 }));
      if (path === "/api/service-area/stop-impact") return Promise.resolve(Response.json({ visits: 3, clients: 2 }));
      return undefined;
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

describe("the launches", () => {
  it("says why a launch the cron held is not live: no technician, or a city not ready", async () => {
    listed = [
      { ...LAUNCH, held_because: "not_ready: 400050" },
      { ...LAUNCH, id: "22222222-2222-4222-8222-222222222222", city: "Pune", held_because: "no_technician: 411001" },
    ];
    act(() => {
      root.render(createElement(LaunchList));
    });
    await answered();
    expect(page.textContent).toContain(areas.launches.held.not_ready);
    expect(page.textContent).toContain(areas.launches.held.no_technician);
  });

  it("lists a launch scheduled, and cancels it once asked", async () => {
    act(() => {
      root.render(createElement(LaunchList));
    });
    await answered();
    expect(page.textContent).toContain(areas.launches.line("Mumbai", shortDate(LAUNCH.go_live_on), 1));
    await press(
      page.querySelector(`button[aria-label="${areas.launches.cancelLabel("Mumbai", shortDate(LAUNCH.go_live_on))}"]`),
    );
    expect(page.textContent).toContain(areas.launches.cancelCheck("Mumbai", shortDate(LAUNCH.go_live_on)));
    await press(button(review.send));
    expect(sent.map((each) => each.path)).toEqual([`/api/pincode-launches/${LAUNCH.id}/cancel`]);
    expect(page.textContent).toContain(areas.launches.states.cancelled);
    expect(page.textContent).not.toContain(areas.launches.states.scheduled);
  });

  it("says there are none only once it has read that there are", async () => {
    listed = null;
    act(() => {
      root.render(createElement(LaunchList));
    });
    expect(page.textContent).not.toContain(areas.launches.none);
    await answered();
    expect(page.textContent).not.toContain(areas.launches.none);
    listed = [];
    await press(button(states.retry));
    expect(page.textContent).toContain(areas.launches.none);
  });
});

describe("the chosen bar", () => {
  function bar(chosen: readonly ServedPincode[], onServe = vi.fn(), onPaused = vi.fn()) {
    act(() => {
      root.render(
        createElement(ChosenPincodes, {
          city: "Mumbai",
          chosen,
          shown: chosen,
          asking: false,
          onServe,
          onPaused,
          onDeleted: vi.fn(),
          onClear: vi.fn(),
        }),
      );
    });
    return { onServe, onPaused };
  }

  it("schedules unserved pincodes, saying what the city still needs first", async () => {
    bar([row("400050", false)]);
    await press(button(areas.launches.schedule));
    await answered();
    expect(page.textContent).toContain(areas.readiness.checks.stockroom(false));
    // Without a stockroom the city will not go live.
    expect(page.textContent).toContain(areas.readiness.blocks);
    expect(page.textContent).toContain(areas.readiness.checks.technicians(true, 2));
    await press(button(areas.launches.schedule));
    expect(sent[0]).toMatchObject({ path: "/api/pincode-launches", body: { city: "Mumbai", pincodes: ["400050"] } });
  });

  it("pauses served pincodes, and resumes one paused", async () => {
    const { onPaused } = bar([row("110001", true, "2026-11-01")]);
    expect(button(areas.launches.schedule)).toBeNull();
    await press(button(areas.pause.pause));
    await press(button(areas.pause.resume));
    expect(sent[0]).toEqual({ path: "/api/service-area/pause", body: { pincodes: ["110001"], until: null } });
    expect(onPaused).toHaveBeenCalledWith(["110001"], null);
  });

  it("pauses nothing with no day, and marks its box", async () => {
    bar([row("110001", true)]);
    await press(button(areas.pause.pause));
    const day = page.querySelector<HTMLInputElement>("input[role=combobox]");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(day, "");
      day?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      day?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await press(button(areas.pause.pause));
    expect(sent).toEqual([]);
    expect(day?.getAttribute("aria-invalid")).toBe("true");
  });

  it("says what stopping leaves booked before it asks", async () => {
    const { onServe } = bar([row("110001", true)]);
    await press(button(areas.served.chosen.stop));
    expect(onServe).toHaveBeenCalledWith(false, areas.served.chosen.stopLeaves(3, 2));
  });
});
