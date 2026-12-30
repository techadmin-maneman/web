// What the job's page and the door are drawn from (apps/tech/src/job/useJobPage.ts): they stand still beneath a sheet of
// their own while the visit is read again, the sheet hears that it has changed, and a read that fails takes no card away.

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import type { KeptLoad } from "../../apps/tech/src/lib/useDay.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { renderHook } from "./render-hook.ts";

const ID = "22222222-2222-4222-8222-222222222221";
const NOTHING = { checked_in_at: null, started_at: null, outcome: null, steps_done: [] } as unknown as Job["progress"];
const JOB = {
  id: ID,
  status: "dispatched",
  starts_at: "2030-07-01T05:00:00.000Z",
  sent_back: [],
  sign_off: null,
  progress: NOTHING,
} as unknown as Job;
const AT = "2030-07-01T05:05:00.000Z";
const STOPPED = { id: "step", job_id: ID, kind: "check_in", state: "superseded" } as unknown as Queued;

const as = (job: Partial<Job>): KeptLoad<Job> => ({
  state: "loaded",
  value: { ...JOB, ...job },
  fromPhone: false,
});
const failed = (gone: boolean): KeptLoad<Job> => ({ state: "failed", requestId: null, gone });

const phone: { loaded: KeptLoad<Job>; events: Queued[] } = { loaded: as({}), events: [] };
vi.mock("../../apps/tech/src/lib/useDay.ts", () => ({ useJob: () => [phone.loaded, () => undefined] }));
vi.mock("../../apps/tech/src/lib/useOutbox.ts", () => ({
  useOutbox: () => ({ events: phone.events }),
  signatureOf: () => "",
}));
vi.mock("../../apps/tech/src/session.ts", () => ({ useSession: () => ({ offline: false }) }));
const { useJobPage } = await import("../../apps/tech/src/job/useJobPage.ts");

const open = () => {
  const page = renderHook(() => useJobPage(ID), undefined);
  const hear = (loaded: KeptLoad<Job>, events: Queued[] = []) => {
    phone.loaded = loaded;
    phone.events = events;
    page.rerender(undefined);
  };
  const sheet = (isOpen: boolean) => {
    act(() => {
      page.current().sheets.onSheet(isOpen);
    });
  };
  return { now: page.current, hear, sheet, leave: page.unmount };
};

beforeEach(() => {
  phone.loaded = as({});
  phone.events = [];
});

describe("a job's page as its visit is read again", () => {
  it.each([
    ["moved", as({ starts_at: "2030-07-01T07:00:00.000Z" }), [], "changed"],
    ["given to another", failed(true), [], "changed"],
    ["cancelled", as({ status: "cancelled" }), [], "changed"],
    ["closed from another window", as({ progress: { ...NOTHING, outcome: "done" } }), [], "changed"],
    ["stopped at a step", as({}), [STOPPED], "changed"],
    ["begun from another window", as({ progress: { ...NOTHING, started_at: AT } }), [], "begun"],
    ["checked in", as({ progress: { ...NOTHING, checked_in_at: AT } }), [], "begun"],
    ["read as it was", as({}), [], null],
    ["not read, for a fault at our end", failed(false), [], null],
  ] as const)("stands still beneath its sheet, which hears of a visit %s", (_what, loaded, events, change) => {
    const page = open();
    const was = page.now().drawn;
    page.sheet(true);
    page.hear(loaded, [...events]);
    expect(page.now().drawn).toBe(was);
    expect(page.now().sheets.change).toBe(change);

    // Read as it was after that, it is not unsaid; and the next sheet opens on the visit as it is then.
    page.hear(as({}));
    expect(page.now().sheets.change).toBe(change);
    page.sheet(false);
    expect(page.now().sheets.change).toBeNull();
    page.leave();
  });

  it("tells a sheet nothing beneath a Safety sheet until that closes", () => {
    const page = open();
    page.sheet(true);
    const closes: (() => void)[] = [];
    act(() => void closes.push(sheetDrawn()));
    page.hear(failed(true));
    expect(page.now().sheets.change).toBeNull();
    act(() => closes[0]?.());
    expect(page.now().sheets.change).toBe("changed");
    page.sheet(false);
    expect(page.now().drawn.loaded).toEqual(failed(true));
    page.leave();
  });

  it("takes a card off the page only for an answer that the visit is not theirs", () => {
    const page = open();
    page.hear(failed(false));
    expect(page.now().drawn.loaded).toEqual(as({}));
    page.hear(failed(true));
    expect(page.now().drawn.loaded).toEqual(failed(true));
    page.leave();
  });

  it("brings back no visit that is not theirs from the phone's own copy, only from the API", () => {
    const page = open();
    page.hear(failed(true));
    for (const unanswered of [{ ...as({}), fromPhone: true } as KeptLoad<Job>, failed(false)]) {
      page.hear(unanswered);
      expect(page.now().drawn.loaded).toEqual(failed(true));
      expect(page.now().newest.loaded).toEqual(failed(true));
    }
    page.hear(as({}));
    expect(page.now().drawn.loaded).toEqual(as({}));
    page.leave();
  });

  it("offers no word once their own check-in is made, landed or waiting, and not before as one lands beneath", () => {
    const waiting = { ...STOPPED, state: "waiting" } as unknown as Queued;
    const page = open();
    page.sheet(true);
    page.hear(as({}), [waiting]);
    expect(page.now().sheets).toMatchObject({ isBegun: false, change: "begun" });
    page.sheet(false);
    expect(page.now().sheets).toMatchObject({ isBegun: true, change: null });
    page.leave();
  });

  it("says a visit already called off is not as it was, as a sheet opens on it", () => {
    phone.loaded = as({ status: "cancelled" });
    const page = open();
    page.sheet(true);
    expect(page.now().sheets.change).toBe("changed");
    page.leave();
  });
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const STARTS = [JOB.starts_at, "2030-07-01T07:00:00.000Z", "2030-07-01T09:00:00.000Z"] as const;
/** What the API may answer, what it makes of any visit, and whether it takes a card's place: a fault at our end does not. */
const ANSWERS = [
  ...STARTS.map((starts_at) => ({ loaded: as({ starts_at }), makes: null, isHeard: true })),
  { loaded: as({ status: "cancelled" }), makes: "changed", isHeard: true },
  { loaded: as({ progress: { ...NOTHING, outcome: "done" } }), makes: "changed", isHeard: true },
  { loaded: as({ progress: { ...NOTHING, started_at: AT } }), makes: "begun", isHeard: true },
  { loaded: as({ progress: { ...NOTHING, checked_in_at: AT } }), makes: "begun", isHeard: true },
  { loaded: failed(true), makes: "changed", isHeard: true },
  { loaded: { ...as({}), fromPhone: true }, makes: null, isHeard: true },
  { loaded: failed(false), makes: null, isHeard: false },
] as const;
type Answer = (typeof ANSWERS)[number];
/** The Safety sheets open, each by what closes it. */
const safety: (() => void)[] = [];
afterEach(() => {
  for (const close of safety.splice(0)) act(close);
});
const startOf = ({ loaded }: Answer) => (loaded.state === "loaded" ? loaded.value.starts_at : null);

describe("a job's page in any order of reads and sheets", () => {
  it.each(Array.from({ length: 60 }, (_, at) => at + 1))(
    "draws what it had, and says each change once, seed %i",
    (seed) => {
      const next = numbers(seed);
      const page = open();
      // The model: the last answer heard, what is drawn of it, and what its own sheet has been told and may show.
      let known: { answer: Answer; isStopped: boolean } = { answer: ANSWERS[0], isStopped: false };
      let drawn = known;
      let [isOpen, told, shown] = [false, null as string | null, null as string | null];
      const safety: (() => void)[] = [];
      for (let step = 0; step < 40; step += 1) {
        const chance = next();
        if (chance < 0.6) {
          const answer = ANSWERS[Math.floor(next() * ANSWERS.length)] ?? ANSWERS[0];
          const isStopped = next() < 0.15;
          // A fault leaves what was there; and once the visit is not theirs, so does the phone's own copy of it.
          const isGone = known.answer.loaded.state === "failed";
          const isHeard = answer.isHeard && !(isGone && answer.loaded.state === "loaded" && answer.loaded.fromPhone);
          known = { answer: isHeard ? answer : known.answer, isStopped };
          page.hear(answer.loaded, isStopped ? [STOPPED] : []);
        } else if (chance < 0.8) {
          // A sheet of the page's own opens on a card alone, and neither opens nor closes beneath a Safety sheet.
          if (safety.length > 0 || (!isOpen && startOf(drawn.answer) === null)) continue;
          isOpen = !isOpen;
          page.sheet(isOpen);
        } else if (chance < 0.9 || safety.length === 0) act(() => void safety.push(sheetDrawn()));
        else act(() => safety.pop()?.());

        if (!isOpen) told = null;
        else if (told !== "changed") {
          const isMoved = startOf(known.answer) !== startOf(drawn.answer);
          const isStoppedSince = known.isStopped && !drawn.isStopped;
          told =
            isMoved || isStoppedSince || known.answer.makes === "changed" ? "changed" : (known.answer.makes ?? told);
        }
        if (safety.length === 0) shown = told;
        if (safety.length === 0 && !isOpen) drawn = known;

        const now = page.now();
        expect(now.drawn.loaded, `drawn at step ${String(step)}`).toEqual(drawn.answer.loaded);
        expect(now.drawn.queued, `queued at step ${String(step)}`).toEqual(drawn.isStopped ? [STOPPED] : []);
        expect(now.newest.loaded, `newest at step ${String(step)}`).toEqual(known.answer.loaded);
        expect(now.sheets.change, `told at step ${String(step)}`).toBe(shown);
        expect(now.isCovered, `covered at step ${String(step)}`).toBe(isOpen || safety.length > 0);
      }
      for (const close of safety) act(close);
      page.leave();
    },
  );
});
