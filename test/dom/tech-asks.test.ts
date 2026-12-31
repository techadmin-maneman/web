// The technician's asks of ops on the phone (docs/decisions/0249-schedule-kit-and-me.md): when an ask was made, today's
// time or an earlier day's date and time; the job's line follows the card, open while the ask is, gone once ops settle
// it; and how to finish a visit, asked as the phone was signed out, is not kept for whoever has it next.

import "fake-indexeddb/auto";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { closeOut, reschedule as copy } from "../../apps/tech/src/content.ts";
import { stamp } from "../../apps/tech/src/lib/when.ts";
import { deviceRecord, wipe } from "../../apps/tech/src/store/db.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-12T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const { Reschedule } = await import("../../apps/tech/src/job/Reschedule.tsx");
const { FinishTheWork } = await import("../../apps/tech/src/steps/ClosedParts.tsx");

describe("when an ask was made", () => {
  const now = new Date("2026-11-12T06:30:00.000Z");

  it("says today's time alone", () => {
    expect(stamp("2026-11-12T03:35:00.000Z", now)).toBe("9:05 am");
  });

  it("says an earlier day's date beside the time", () => {
    expect(stamp("2026-11-10T03:35:00.000Z", now)).toBe("Tue 10 Nov, 9:05 am");
  });
});

describe("the technician's asks on the job", () => {
  let host: HTMLElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  const job = (asked: Job["reschedule_asked"]) =>
    ({ id: "job-1", progress: { outcome: null }, reschedule_asked: asked }) as unknown as Job;

  const nothing = () => undefined;
  const sheets = { change: null, isBegun: false, events: [], offline: false, onSheet: nothing, readAgain: nothing };
  const draw = (asked: Job["reschedule_asked"]) => {
    act(() => {
      root.render(createElement(Reschedule, { job: job(asked), sheets }));
    });
  };

  it("says the ask stands while the card does, and offers it again once ops settle it", () => {
    draw({ asked_at: new Date().toISOString(), reason: "client_asked" });
    expect(host.querySelector('[role="status"]')?.textContent).toContain(copy.reasonsAfter.client_asked);
    expect(host.textContent).not.toContain(copy.open);

    // The card read again: ops have settled it.
    draw(null);
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(host.textContent).toContain(copy.open);
  });

  it("keeps no way to finish the visit that was tapped before the phone was cleared", async () => {
    const cleared = async () => {
      await wipe();
      throw new TypeError("Failed to fetch");
    };
    vi.stubGlobal("fetch", contractChecked("tech", cleared));
    act(() => {
      root.render(createElement(FinishTheWork, { job: job(null), closing: false }));
    });
    act(() => {
      host.querySelector("button")?.click();
    });
    for (let turn = 0; turn < 20; turn += 1) await answered();
    expect(host.querySelector('[role="status"]')?.textContent).toBe(closeOut.finish.failed);
    expect(await deviceRecord("finish_asks")).toBeNull();
  });
});
