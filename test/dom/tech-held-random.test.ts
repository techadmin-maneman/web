// What Today and Schedule remember, in random orders of what may happen to it, the same for a seed each time: the sheet of
// words opened for one client (apps/tech/src/job/TellNext.tsx), the page held beneath a Safety sheet (lib/still.ts), and a
// part of the app that is fetched as it is wanted (lib/parts.ts); and Today itself (today/TodayScreen.tsx), with the phone's
// own store and the API's answers. Every name and number is made up.

import "fake-indexeddb/auto";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { job as copy, today } from "../../apps/tech/src/content.ts";
import { sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import { useStill } from "../../apps/tech/src/lib/still.ts";
import { SessionContext } from "../../apps/tech/src/session.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import type { Telling } from "../../apps/tech/src/job/TellNext.tsx";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { card, jobsToday, NOTHING_DONE, todayInIndia } from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered, renderHook } from "./render-hook.ts";

openDialogsAsJsdomCan();

const JOB_ID = "22222222-2222-4222-8222-222222222221";
const ON_MY_WAY = { preset: "on_the_way", minutes: 20 };
const WORD = {
  id: "word",
  job_id: JOB_ID,
  kind: "update",
  state: "waiting",
  body: ON_MY_WAY,
  queued_at: Infinity,
} as unknown as Queued;

/** What became of the word pressed: sent, skipped by the API, kept for want of signal, or refused. */
type Became = "sent" | "skipped" | "no signal" | "refused";
let became: Became = "sent";

const queue = vi.fn(() => Promise.resolve(WORD));
vi.mock("../../apps/tech/src/store/outbox.ts", async (original) => ({
  ...(await original<object>()),
  queue: () => queue(),
  replay: () => Promise.resolve({ stopped: became === "no signal" ? "offline" : null }),
  events: () => Promise.resolve(became === "no signal" || became === "refused" ? [WORD] : []),
  wordSent: () => (became === "sent" ? true : became === "skipped" ? false : undefined),
}));
vi.mock("@maneman/web-kit/sw-update", async (original) => ({
  ...(await original<object>()),
  tookNewBuild: () => Promise.resolve(false),
}));
vi.mock("@maneman/web-kit/load-or-reload", () => ({ loadOrReload: (load: () => Promise<unknown>) => load() }));

const { TellNext, heard } = await import("../../apps/tech/src/job/TellNext.tsx");
const { TodayScreen } = await import("../../apps/tech/src/today/TodayScreen.tsx");
const { wipe } = await import("../../apps/tech/src/store/db.ts");
const { forgetTold } = await import("../../apps/tech/src/store/told.ts");
const { onlinePart } = await import("../../apps/tech/src/lib/parts.ts");

const SEEDS = Array.from({ length: 40 }, (_, seed) => seed + 1);
const STEPS = 25;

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
const oneOf = <T>(next: () => number, all: readonly T[]): T => all[Math.floor(next() * all.length)] as T;

const STARTS_AT = "2030-07-01T05:00:00.000Z";
const JOB = {
  id: JOB_ID,
  client: { name: "Rohit Malhotra", mobile: "+919810000001", note: null, whatsapp: true },
  progress: { checked_in_at: null, started_at: null, outcome: null },
} as unknown as Job;

type Tell = Parameters<typeof TellNext>[0];
type Newest = Parameters<typeof heard>[1] & Pick<Tell, "events" | "offline">;
type Told = Pick<Tell, "sent" | "onWent" | "onClose"> & { readonly telling: Telling };

/** The sheet as Today draws it: a change is heard from the newest list, and shown once no Safety sheet is open. */
function Sheet({ newest, ...tell }: Told & { readonly newest: Newest }) {
  const [telling, setTelling] = useState<Told["telling"] | null>(tell.telling);
  const told = heard(telling, newest);
  if (told !== telling) setTelling(told);
  const now = { events: newest.events, offline: newest.offline, isChanged: told?.isChanged === true };
  return createElement(TellNext, { ...tell, ...useStill(now, now) });
}

/** What the list may say of the visit, and whether that is a change to it. */
const LISTS = [
  { rows: [{ id: JOB_ID, starts_at: STARTS_AT }], changed: false },
  { rows: [{ id: "another" }, { id: JOB_ID, starts_at: STARTS_AT }], changed: false },
  { rows: [{ id: JOB_ID, starts_at: "2030-07-01T06:00:00.000Z" }], changed: true },
  { rows: [{ id: "another" }], changed: true },
  { rows: [], changed: true },
];

describe("what Today and Schedule remember, in any order", () => {
  it.each(SEEDS)("the sheet of words is its own client's, live only where a word can go, seed %i", async (seed) => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const next = numbers(seed);
    const page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    forgetSaid();
    hearSaid();
    let marks = 0;
    // Once a list has said so it stays said, whatever is read after, until the sheet closes.
    let isTold = false;
    const telling = { job: JOB, who: "Rohit", startsAt: STARTS_AT, isChanged: false };
    const safety: (() => void)[] = [];
    let drawn = { isTold: false, stopped: false, waits: false, offline: false };
    for (let step = 0; step < STEPS; step += 1) {
      // What was sent before is another test's (tech-tell-next.test.ts): here every word may be pressed again.
      forgetTold();
      const list = oneOf(next, LISTS);
      const [state, fromPhone] = oneOf(next, [
        ["loaded", false],
        ["loaded", true],
        ["failed", false],
      ] as const);
      const [closed, waits, stopped, offline] = [next() < 0.2, next() < 0.3, next() < 0.2, next() < 0.4];
      const events = [
        ...(stopped ? [{ ...WORD, id: "step", kind: "check_in", state: oneOf(next, ["refused", "superseded"]) }] : []),
        ...(waits ? [WORD] : []),
        ...(next() < 0.3 ? [{ ...WORD, id: "other", job_id: "another" }] : []),
      ];
      const props = {
        telling,
        newest: {
          day: { state, fromPhone, value: list.rows },
          states: new Map(closed ? [[JOB_ID, "closed"]] : []),
          events,
          offline,
        },
        sent: {},
        onWent: () => (marks += 1),
        onClose: () => undefined,
      } as unknown as Parameters<typeof Sheet>[0];
      act(() => {
        root.render(createElement(Sheet, props));
      });
      isTold ||= state === "loaded" && (list.changed || closed);
      if (safety.length === 0) drawn = { isTold, stopped, waits, offline };
      if (next() < 0.3) {
        act(() => {
          const close = safety.pop();
          if (close === undefined) safety.push(sheetDrawn());
          else {
            close();
            drawn = { isTold, stopped, waits, offline };
          }
        });
      }
      const sheet = document.querySelector("dialog");
      const button = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find(
        (each) => each.textContent.trim() === copy.tell.onTheWay(20),
      );
      expect(sheet?.textContent).toContain(copy.tell.title("Rohit"));
      expect(button?.disabled).toBe(drawn.isTold || drawn.stopped || drawn.waits);
      if (drawn.isTold) expect(sheet?.textContent).toContain(copy.changed.title);
      else if (drawn.stopped) expect(sheet?.textContent).toContain(copy.tell.unsent);
      else if (drawn.waits) expect(sheet?.textContent).toContain(drawn.offline ? today.offline.bar : copy.tell.unsent);
      // Nothing beneath a Safety sheet can be pressed.
      if (safety.length > 0) continue;

      became = oneOf(next, ["sent", "skipped", "no signal", "refused"]);
      const [marked, said] = [marks, saidNow()?.nth];
      await act(async () => {
        button?.click();
        await answered();
      });
      const isSent = button?.disabled === false && became === "sent";
      expect(marks - marked).toBe(isSent ? 1 : 0);
      if (isSent) expect(saidNow()?.words).toBe(copy.tell.sent(copy.tell.onTheWay(20)));
      if (button?.disabled === true || became === "refused") expect(saidNow()?.nth).toBe(said);
    }
    act(() => {
      safety.pop()?.();
      root.unmount();
    });
    page.remove();
  });

  it.each(SEEDS)("the page beneath a Safety sheet is what it was as the first one opened, seed %i", (seed) => {
    const next = numbers(seed);
    const page = renderHook((now: number) => useStill(now, -1), 0);
    const open: (() => void)[] = [];
    let [now, drawn] = [0, 0];
    for (let step = 0; step < STEPS; step += 1) {
      const turn = next();
      if (turn < 0.5) {
        now += 1;
        page.rerender(now);
      } else if (turn < 0.75) {
        act(() => void open.push(sheetDrawn()));
      } else {
        act(() => open.splice(Math.floor(next() * open.length), 1)[0]?.());
      }
      if (open.length === 0) drawn = now;
      expect(page.current()).toBe(drawn);
    }
    act(() => {
      for (const close of open) close();
    });
    expect(page.current()).toBe(now);
    page.unmount();
  });

  it.each(SEEDS)("a part once here stays, and one that did not come is asked for again, seed %i", async (seed) => {
    const next = numbers(seed);
    let comes = false;
    let asked = 0;
    const part = onlinePart(() => {
      asked += 1;
      return comes ? Promise.resolve("part") : Promise.reject(new TypeError("Failed to fetch"));
    });
    let isHere = false;
    for (let step = 0; step < STEPS; step += 1) {
      comes = next() < 0.2;
      const before = asked;
      const brought = await Promise.all(Array.from({ length: 1 + Math.floor(next() * 3) }, () => part.bring()));
      expect(asked === before).toBe(isHere);
      isHere ||= comes;
      expect(new Set(brought)).toEqual(new Set([isHere]));
      expect(part.here()).toBe(isHere ? "part" : null);
    }
  });
});

const TODAY = todayInIndia();
const [FIRST, ...REST] = jobsToday(TODAY);
if (FIRST === undefined) throw new Error("the day has no visit");
const AS_IT_WAS = [FIRST, ...REST];

/** What the API may answer for the day while the sheet of words is open on its first visit, and whether that changes it. */
const READS = [
  { day: AS_IT_WAS, changed: false },
  { day: REST, changed: true },
  { day: [{ ...FIRST, starts_at: FIRST.arrives_by }, ...REST], changed: true },
  { day: "no signal", changed: false },
  { day: "fails", changed: false },
] as const;

/** The API with one answer for today's list, and Rohit's card; `asked` counts today's reads. */
function theApi() {
  const api = { day: READS[0].day as (typeof READS)[number]["day"], asked: 0 };
  const reply = (url: string) => {
    if (url.includes("/alerts")) return Promise.reject(new TypeError("Failed to fetch"));
    if (!url.includes("/jobs?")) return Response.json(card(TODAY, NOTHING_DONE));
    const isToday = url.includes(TODAY);
    if (isToday) api.asked += 1;
    if (isToday && api.day === "no signal") return Promise.reject(new TypeError("Failed to fetch"));
    if (isToday && api.day === "fails")
      return Response.json({ error: { code: "unavailable", request_id: "r", fields: [] } }, { status: 503 });
    return Response.json({ date: TODAY, jobs: isToday ? api.day : [], settled: true, sent_back: [] });
  };
  vi.stubGlobal("fetch", contractChecked("tech", reply));
  return api;
}

/** Time for the API and the phone's store to answer, and for the page to hear. */
async function turns(): Promise<void> {
  for (let turn = 0; turn < 25; turn += 1) await answered();
}

/** The app comes back to the front, which reads the day again. */
const readAgain = () => {
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};

const buttonOf = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent).trim() === name,
  );

describe("Today, its sheet of words open while the day is read again and Safety sheets come and go", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await wipe();
  });

  it.each(SEEDS)("sends no word for a visit the API has said is not as it was, seed %i", async (seed) => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const next = numbers(seed);
    const api = theApi();
    queue.mockClear();
    became = "sent";
    const page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    const session = { offline: false, atRisk: false } as Parameters<typeof SessionContext.Provider>[0]["value"];
    act(() => {
      root.render(createElement(SessionContext.Provider, { value: session }, createElement(TodayScreen)));
    });
    await turns();
    act(() => buttonOf(today.message("Rohit"))?.click());
    expect(document.querySelector("dialog")?.textContent).toContain(copy.tell.title("Rohit"));

    const word = () => buttonOf(copy.tell.onTheWay(20));
    const safety: (() => void)[] = [];
    let [isTold, isDrawnTold] = [false, false];
    for (let step = 0; step < 12; step += 1) {
      if (next() < 0.35) {
        act(() => {
          const close = safety.pop();
          if (close === undefined) safety.push(sheetDrawn());
          else close();
        });
      } else {
        // As it was, more often than not: changed at once, it stays so, and the orders after it say nothing.
        const read = oneOf(next, [READS[0], READS[0], READS[0], ...READS]);
        const before = api.asked;
        api.day = read.day;
        readAgain();
        // Read again, with the signal gone, while the phone keeps that answer: the phone's own list has it alone.
        if (next() < 0.4) {
          for (let turn = Math.floor(next() * 4); turn >= 0; turn -= 1) await answered();
          expect(api.asked).toBe(before + 1);
          api.day = "no signal";
          readAgain();
        }
        await turns();
        expect(api.asked).toBeGreaterThan(before);
        isTold ||= read.changed;
      }
      if (safety.length === 0) isDrawnTold = isTold;
      expect(word()?.disabled).toBe(isDrawnTold);
    }
    act(() => safety.pop()?.());
    await act(async () => {
      word()?.click();
      await answered();
    });
    expect(queue).toHaveBeenCalledTimes(isTold ? 0 : 1);
    act(() => {
      root.unmount();
    });
    page.remove();
  });
});
