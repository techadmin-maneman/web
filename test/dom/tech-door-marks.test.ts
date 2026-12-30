// At the door opened with everything a no-show needs already done (apps/tech/src/job/DoorScreen.tsx): the phone's own
// notes of the call and the photograph are read a moment after the screen is drawn, and their ticks stand whole, as
// nothing was done just now. A call made from there draws its tick in. The door stands still beneath its own question and
// a Safety sheet, whatever its visit becomes meanwhile.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { job as jobCopy, notHome as copy } from "../../apps/tech/src/content.ts";
import { sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import { apiNow, startFrom } from "../../packages/web-kit/clock.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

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
const phone = {
  calledAt: null as number | null,
  loaded: { state: "loaded", value: JOB } as object,
  endsAt: null as number | null,
  isEarly: false,
};

vi.mock("../../apps/tech/src/lib/useOutbox.ts", () => ({
  useOutbox: () => ({ events: QUEUED, frames: QUEUED, read: true, lost: false, landed: 0 }),
  signatureOf: () => "",
}));
vi.mock("../../apps/tech/src/lib/useDay.ts", () => ({
  useJob: () => [phone.loaded, () => undefined],
}));
vi.mock("../../apps/tech/src/session.ts", () => ({ useSession: () => ({ offline: false }) }));
vi.mock("../../apps/tech/src/lib/progress.ts", () => ({
  closed: () => false,
  done: () => new Set(),
  outcomeOf: () => null,
  stageOf: () => "door",
  theWait: () => ({ confirmed: true, endsAt: phone.endsAt }),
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
  refusedAsEarly: () => phone.isEarly,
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

describe("a no-show refused as early", () => {
  afterEach(() => {
    Object.assign(phone, { endsAt: null, isEarly: false });
    startFrom(0);
  });
  const said = () => page.textContent.includes(copy.door.early);
  const close = () => [...page.querySelectorAll("button")].find((each) => each.textContent === copy.door.close);

  it("says so while the wait runs on, the phone's clock put right, and no longer once it has ended", async () => {
    Object.assign(phone, { endsAt: apiNow() - 1000, isEarly: true });
    await open();
    expect(said()).toBe(true);
    expect(close()?.disabled).toBe(false);
    // Nor does the timer say it is over, for as long as the clock is not put right.
    expect(page.textContent).not.toContain(copy.door.over);

    startFrom(-3000);
    await vi.waitFor(() => {
      expect(close()?.disabled).toBe(true);
    }, 2500);
    expect(said()).toBe(true);
    await vi.waitFor(() => {
      expect(close()?.disabled).toBe(false);
    }, 5000);
    expect(said()).toBe(false);
    expect(page.textContent).toContain(copy.door.over);
  });
});

describe("the door beneath a sheet, as its visit is given to another", () => {
  const button = (words: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent.trim() === words);
  const title = () => document.querySelector("dialog")?.textContent;

  beforeEach(() => {
    phone.calledAt = Date.parse("2026-01-05T04:40:00.000Z");
    phone.endsAt = Date.parse("2026-01-05T04:50:00.000Z");
    phone.loaded = { state: "loaded", value: JOB };
  });

  it("keeps its question until that is answered, and a Safety sheet over it is closed", async () => {
    await open();
    await vi.waitFor(() => {
      expect(ticks().all).toBe(3);
    });
    act(() => button(copy.door.close)?.click());
    expect(title()).toContain(copy.confirm.title);

    phone.loaded = { state: "failed", requestId: null, gone: true };
    const closes: (() => void)[] = [];
    act(() => void closes.push(sheetDrawn()));
    await open();
    expect(title()).toContain(copy.confirm.title);
    expect(page.textContent).toContain(copy.door.needed);

    act(() => closes[0]?.());
    expect(title()).toContain(copy.confirm.title);
    // A press on the question counts once it could be read (@maneman/ui/useRead).
    await act(() => new Promise((read) => setTimeout(read, 700)));
    act(() => button(copy.confirm.no)?.click());
    await vi.waitFor(() => {
      expect(page.textContent).toContain(jobCopy.gone);
    });
  });
});
