// At the door opened with everything a no-show needs already done (apps/tech/src/job/DoorScreen.tsx): the phone's own
// notes of the call and the photograph are read a moment after the screen is drawn, and their ticks stand whole, as
// nothing was done just now. A call made from there draws its tick in.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { notHome as copy } from "../../apps/tech/src/content.ts";

const JOB = {
  id: "22222222-2222-4222-8222-222222222222",
  client: { name: "Dev Rana", mobile: "+910000000000" },
  no_show_wait_min: 20,
  starts_at: "2026-01-05T04:30:00.000Z",
  progress: { checked_in_at: "2026-01-05T04:30:00.000Z", outcome: null },
  reminder: null,
  badge: null,
} as unknown as Job;

const QUEUED: never[] = [];
const phone: { calledAt: number | null } = { calledAt: null };

vi.mock("../../apps/tech/src/lib/useOutbox.ts", () => ({
  useOutbox: () => ({ events: QUEUED, frames: QUEUED, read: true, lost: false, landed: 0 }),
  signatureOf: () => "",
}));
vi.mock("../../apps/tech/src/lib/useDay.ts", () => ({
  useJob: () => [{ state: "loaded", value: JOB }, () => undefined],
}));
vi.mock("../../apps/tech/src/session.ts", () => ({ useSession: () => ({ offline: false }) }));
vi.mock("../../apps/tech/src/lib/progress.ts", () => ({
  closed: () => false,
  done: () => new Set(),
  outcomeOf: () => null,
  stageOf: () => "door",
  theWait: () => ({ confirmed: true, endsAt: null }),
}));
vi.mock("../../apps/tech/src/job/CheckIn.tsx", () => ({
  takeArrived: () => null,
  useCheckIn: () => ({ here: true, known: true, failed: null }),
}));
vi.mock("../../apps/tech/src/job/receipt.ts", () => ({ whatsAppState: () => ({ done: true, state: "Delivered" }) }));
vi.mock("../../apps/tech/src/camera/index.ts", () => ({ OnePhoto: () => null }));
vi.mock("../../apps/tech/src/store/jobs.ts", () => ({
  keptArrival: () => Promise.resolve(null),
  keptCalled: () => Promise.resolve(phone.calledAt),
  keptPhotographed: () => Promise.resolve(Date.parse("2026-01-05T04:41:00.000Z")),
  keepCalled: () => {
    phone.calledAt = Date.parse("2026-01-05T04:42:00.000Z");
    return Promise.resolve();
  },
  keepClosed: () => Promise.resolve(),
  keepPhotographed: () => Promise.resolve(),
}));
vi.mock("../../apps/tech/src/store/outbox.ts", () => ({
  checkInRefusedAsEarly: () => false,
  events: () => Promise.resolve([]),
  frames: () => Promise.resolve([{ id: `${JOB.id}:door`, kept_at: 0 }]),
  keepDoorFrame: () => Promise.resolve(),
  queue: () => Promise.resolve(),
  refusedAsEarly: () => false,
  replay: () => Promise.resolve(),
}));
vi.mock("../../apps/tech/src/frame/CardFrame.tsx", async () => {
  const { createElement: draw } = await import("react");
  return {
    CardFrame: ({ children }: { children: ReactNode }) => draw("main", null, children),
    nameOf: () => "Dev Rana",
  };
});

const { DoorScreen } = await import("../../apps/tech/src/job/DoorScreen.tsx");

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const open = () =>
  act(async () => {
    root.render(createElement(DoorScreen, { id: JOB.id }));
    await Promise.resolve();
  });

const ticks = () => ({
  all: page.querySelectorAll("li svg").length,
  drawnIn: page.querySelectorAll("li [class*=drawnIn] svg").length,
});

describe("the door's marks", () => {
  it("stand whole where all was done before the screen opened", async () => {
    phone.calledAt = Date.parse("2026-01-05T04:40:00.000Z");
    await open();
    await vi.waitFor(() => {
      expect(ticks()).toEqual({ all: 3, drawnIn: 0 });
    });
  });

  it("draw a tick in for the call made from here, and no other", async () => {
    phone.calledAt = null;
    await open();
    await vi.waitFor(() => {
      expect(ticks()).toEqual({ all: 2, drawnIn: 0 });
    });
    await act(async () => {
      const call = page.querySelector<HTMLAnchorElement>(`a[aria-label="${copy.door.call("Dev")}"]`);
      call?.addEventListener("click", (event) => {
        event.preventDefault();
      });
      call?.click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(ticks()).toEqual({ all: 3, drawnIn: 1 });
    });
  });
});
