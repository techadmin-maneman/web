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

const FRAMES: never[] = [];
const phone = {
  calledAt: null as number | null,
  loaded: { state: "loaded", value: JOB } as object,
  endsAt: null as number | null,
  isEarly: false,
  isRefused: false,
  isShot: true,
  events: [] as { id: string; job_id: string; kind: string; state: string }[],
  /** What the round a close is sent in leaves of it, when told to end. */
  round: (): Promise<unknown> => Promise.resolve(),
  queued: vi.fn(() => Promise.resolve({ id: "close" })),
  framed: vi.fn(() => Promise.resolve()),
};

vi.mock("../../apps/tech/src/lib/useOutbox.ts", () => ({
  useOutbox: () => ({ events: phone.events, frames: FRAMES, read: true, lost: false, landed: 0 }),
  signatureOf: () => "",
}));
vi.mock("../../apps/tech/src/lib/useDay.ts", () => ({
  useJob: () => [phone.loaded, () => undefined],
}));
vi.mock("../../apps/tech/src/session.ts", () => ({ useSession: () => ({ offline: false }) }));
vi.mock("../../apps/tech/src/lib/progress.ts", () => ({
  closed: () => false,
  done: () => new Set(),
  isBegun: () => false,
  outcomeOf: () => null,
  stageOf: () => "door",
  theWait: () => ({ confirmed: true, endsAt: phone.endsAt }),
}));
vi.mock("../../apps/tech/src/job/CheckIn.tsx", () => ({
  takeArrived: () => null,
  useCheckIn: () => ({ here: true, known: true, failed: null }),
}));
vi.mock("../../apps/tech/src/job/receipt.ts", () => ({ whatsAppState: () => ({ done: true, state: "Delivered" }) }));
vi.mock("../../apps/tech/src/camera/index.ts", () => ({
  OnePhoto: ({ onTaken }: { onTaken: (taken: object) => Promise<void> }) =>
    createElement("button", { onClick: () => void onTaken({ photo: { blob: null } }) }, "Shutter"),
}));
vi.mock("../../apps/tech/src/store/refused.ts", () => ({ isRefused: () => phone.isRefused }));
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
  events: () => Promise.resolve(phone.events),
  frames: () => Promise.resolve(phone.isShot ? [{ id: `${JOB.id}:door`, kept_at: 0 }] : []),
  keepDoorFrame: () => phone.framed(),
  queue: () => phone.queued(),
  refusedAsEarly: () => phone.isEarly,
  replay: () => phone.round(),
}));
vi.mock("../../apps/tech/src/frame/CardFrame.tsx", async () => {
  const { createElement: draw } = await import("react");
  return {
    CardFrame: ({ children, foot }: { children: ReactNode; foot: ReactNode }) => draw("main", null, children, foot),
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

const button = (words: string, inside: ParentNode = document) =>
  [...inside.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent.trim() === words);
/** Close as no-show pressed, and its question once it could be read (@maneman/ui/useRead). */
const ask = async () => {
  await vi.waitFor(() => {
    expect(ticks().all).toBe(3);
  });
  act(() => button(copy.door.close)?.click());
  await act(() => new Promise((read) => setTimeout(read, 700)));
};
const answer = (words: string) =>
  act(async () => {
    button(words, document.querySelector("dialog") ?? document)?.click();
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  });

describe("a close tried again after one refused as early", () => {
  const FIRST = { id: "first", job_id: JOB.id, kind: "no_show", state: "early" };
  const SECOND = { ...FIRST, id: "close", state: "waiting" };
  let ended: (left: (typeof FIRST)[]) => Promise<void>;
  const early = () => page.textContent.includes(copy.door.early);
  const over = () => page.textContent.includes(copy.door.over);
  const isStartHeld = () => button(jobCopy.start)?.getAttribute("aria-disabled") === "true";

  beforeEach(() => {
    window.history.replaceState(null, "", `/jobs/${JOB.id}/door`);
    phone.calledAt = Date.parse("2026-01-05T04:40:00.000Z");
    Object.assign(phone, { endsAt: apiNow() - 1000, isEarly: true, events: [FIRST] });
    phone.round = () =>
      new Promise((end) => {
        ended = (left) =>
          act(async () => {
            phone.events = left;
            root.render(createElement(DoorScreen, { id: JOB.id }));
            end(null);
            for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
          });
      });
  });
  afterEach(() => {
    Object.assign(phone, { endsAt: null, isEarly: false, events: [], round: () => Promise.resolve() });
  });

  it("keeps the timer as it was and takes the red line alone, Start held, until it is answered", async () => {
    await open();
    expect([early(), over()]).toEqual([true, false]);
    await ask();
    await answer(copy.confirm.yes);
    expect([early(), over(), isStartHeld()]).toEqual([false, false, true]);
    await ended([{ ...SECOND, state: "early" }]);
    expect([early(), over(), isStartHeld()]).toEqual([true, false, false]);
    expect(window.location.pathname).toBe(`/jobs/${JOB.id}/door`);
  });

  it("goes on to the summary where it got no answer, as the first would", async () => {
    await open();
    await ask();
    await answer(copy.confirm.yes);
    await ended([FIRST, SECOND]);
    expect(window.location.pathname).toBe(`/jobs/${JOB.id}/done`);
  });

  it("says a second refusal, the wait having run out after the first", async () => {
    // The first refused with the wait still to run by the clock put right, which then ran out.
    phone.endsAt = apiNow() + 1200;
    await open();
    expect(early()).toBe(true);
    await vi.waitFor(() => {
      expect(early()).toBe(false);
    }, 4000);
    expect(over()).toBe(true);
    await ask();
    await answer(copy.confirm.yes);
    expect([early(), over()]).toEqual([false, true]);
    await ended([{ ...SECOND, state: "early" }]);
    expect(early()).toBe(true);
  });

  it("opened again with one still on its way, says nothing of the first and holds Start", async () => {
    phone.events = [FIRST, SECOND];
    await open();
    expect([early(), isStartHeld()]).toEqual([false, true]);
  });

  it("moves nothing beneath a Safety sheet as it is refused", async () => {
    await open();
    await ask();
    await answer(copy.confirm.yes);
    const closes: (() => void)[] = [];
    act(() => void closes.push(sheetDrawn()));
    await ended([{ ...SECOND, state: "early" }]);
    expect(early()).toBe(false);
    act(() => closes[0]?.());
    expect(early()).toBe(true);
  });
});

/** Numbers from 0 to 1 that are the same for a seed each time. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

describe("the word that the wait is not over, in any order of refusals, tries and clocks", () => {
  afterEach(() => {
    Object.assign(phone, { endsAt: null, isEarly: false, events: [] });
  });

  it.each(Array.from({ length: 30 }, (_, at) => at + 1))("is said as its whole story has it, seed %i", async (seed) => {
    const next = numbers(seed);
    const story: { isRefused: boolean; isOver: boolean; isWaiting: boolean; isEarly: boolean }[] = [];
    for (let step = 0; step < 25; step += 1) {
      const was = story.at(-1) ?? { isRefused: false, isOver: true, isWaiting: false };
      const chance = next();
      const now = { isRefused: was.isRefused, isOver: was.isOver, isWaiting: was.isWaiting };
      if (chance < 0.4) now.isOver = !was.isOver;
      else if (chance < 0.7 && !was.isWaiting) now.isWaiting = true;
      else if (was.isWaiting) Object.assign(now, { isWaiting: false, isRefused: chance < 0.95 });

      // Told from the start: what stood at Yes while a try is out; else since the last one ended, no wait seen to run out.
      const tried = story.findLastIndex((each) => each.isWaiting || !each.isRefused);
      const hasRunOut = now.isOver && story.slice(tried + 1).some((each) => !each.isOver);
      const isEarly = now.isWaiting ? (story.at(-1)?.isEarly ?? false) : now.isRefused && !hasRunOut;
      story.push({ ...now, isEarly });

      Object.assign(phone, {
        isEarly: now.isRefused,
        endsAt: apiNow() + (now.isOver ? -60_000 : 60_000),
        events: now.isWaiting ? [{ id: "close", job_id: JOB.id, kind: "no_show", state: "waiting" }] : [],
      });
      await open();
      const at = `step ${String(step)} of ${JSON.stringify(now)}`;
      expect(page.textContent.includes(copy.door.early), at).toBe(isEarly && !now.isWaiting);
      expect(page.textContent.includes(copy.door.over), at).toBe(now.isOver && !isEarly);
    }
  });
});

describe("the door beneath a sheet, as its visit is given to another", () => {
  const title = () => document.querySelector("dialog")?.textContent;

  beforeEach(() => {
    phone.calledAt = Date.parse("2026-01-05T04:40:00.000Z");
    phone.endsAt = Date.parse("2026-01-05T04:50:00.000Z");
    phone.loaded = { state: "loaded", value: JOB };
    phone.queued.mockClear();
    phone.framed.mockClear();
  });
  afterEach(() => {
    Object.assign(phone, { isRefused: false, isShot: true });
  });
  /** What main's hook answers once the API has refused the visit. */
  const refuse = () => {
    phone.isRefused = true;
    phone.loaded = { state: "failed", requestId: null, gone: true };
  };

  it("sends no close for it on Yes, and says whose it no longer is", async () => {
    await open();
    await ask();
    refuse();
    await open();
    expect(title()).toContain(copy.confirm.title);
    await answer(copy.confirm.yes);
    expect(phone.queued).not.toHaveBeenCalled();
    expect(page.textContent).toContain(jobCopy.gone);
  });

  it("keeps no photograph of its door, the camera closing on the same", async () => {
    phone.isShot = false;
    await open();
    act(() => button(copy.door.take)?.click());
    refuse();
    await open();
    expect(button("Shutter")).toBeDefined();
    await answer("Shutter");
    expect(phone.framed).not.toHaveBeenCalled();
    expect(page.textContent).toContain(jobCopy.gone);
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
