// A visit the API has refused, given to another technician or gone: the phone's copies of it go at once
// (apps/tech/src/store/jobs.ts, heedRefusal), so no page draws its client again, with no signal or the app opened again,
// until the API gives the visit again. What waits to be sent of it still goes. The real pages, over the phone's real store.

import "fake-indexeddb/auto";
import { act, createElement, type FunctionComponent } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Angle } from "../../apps/tech/src/api.ts";
import { removeFrame } from "../../apps/tech/src/camera/remove-frame.ts";
import { capture, job as jobCopy } from "../../apps/tech/src/content.ts";
import { SharePosition } from "../../apps/tech/src/frame/SharePosition.tsx";
import { ClientHistoryScreen } from "../../apps/tech/src/job/ClientHistoryScreen.tsx";
import { raiseSos } from "../../apps/tech/src/lib/sos.ts";
import { keepCards, loadDay, loadJob } from "../../apps/tech/src/lib/useDay.ts";
import { ScheduleScreen } from "../../apps/tech/src/schedule/ScheduleScreen.tsx";
import { SessionContext } from "../../apps/tech/src/session.ts";
import { wipe } from "../../apps/tech/src/store/db.ts";
import {
  keepArrival,
  keepDay,
  keepJob,
  keepToFix,
  keptArrival,
  keptDay,
  keptJob,
  keptJobs,
  keptNames,
  keptToFix,
} from "../../apps/tech/src/store/jobs.ts";
import { events, frames, keepFrame, queue, replay } from "../../apps/tech/src/store/outbox.ts";
import { TodayScreen } from "../../apps/tech/src/today/TodayScreen.tsx";
import * as message from "@maneman/ui/say";
import {
  card,
  JOB_ID,
  jobsToday,
  NOTHING_DONE,
  SECOND_JOB_ID,
  secondCard,
  todayInIndia,
} from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const TODAY = todayInIndia();
const THEIRS = card(TODAY, NOTHING_DONE);
/** Rohit's visit, and what only its copies would say of it. */
const ROHIT = /Rohit/;
const TO_FIX = {
  id: JOB_ID,
  starts_at: THEIRS.starts_at,
  type: "service",
  client_name: "Rohit M.",
  steps: ["before_photos"],
};
const refusal = (status: number, code: string) =>
  Response.json({ error: { code, request_id: "r", fields: [] } }, { status });

/** The API: whether Rohit's visit is theirs, and whether there is signal. Held, each read is answered when told, as it stood when asked for. */
const api = {
  isTheirs: true,
  signal: true,
  isHeld: false,
  out: [] as (() => void)[],
  sent: [] as string[],
  sos: [] as unknown[],
};

function reply(url: string, init?: RequestInit): Promise<Response> | Response {
  const method = init?.method ?? "GET";
  if (!api.signal || url.includes("/alerts")) return Promise.reject(new TypeError("Failed to fetch"));
  if (method !== "GET") {
    api.sent.push(`${method} ${url.replace("/api/tech", "")}`);
    if (url.endsWith("/sos")) api.sos.push((JSON.parse(init?.body as string) as { job_id: unknown }).job_id);
    return url.endsWith("/checklist") ? refusal(404, "not_found") : Promise.reject(new TypeError("Failed to fetch"));
  }
  const answer = () => {
    if (url.includes("/jobs?")) {
      const isToday = url.includes(TODAY);
      const jobs = jobsToday(TODAY).filter(({ id }) => isToday && (api.isTheirs || id !== JOB_ID));
      return Response.json({ date: TODAY, jobs, settled: true, sent_back: api.isTheirs && isToday ? [TO_FIX] : [] });
    }
    if (url.includes(SECOND_JOB_ID)) return Response.json(secondCard(TODAY));
    if (!api.isTheirs) return refusal(404, "not_found");
    return Response.json(url.endsWith("/client-history") ? { alerts: [], visits: [] } : THEIRS);
  };
  const now = answer();
  if (!api.isHeld) return now;
  return new Promise((resolve) => {
    api.out.push(() => {
      resolve(now);
    });
  });
}

beforeEach(() => {
  Object.assign(api, { isTheirs: true, signal: true, isHeld: false, out: [], sent: [], sos: [] });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  vi.stubGlobal("fetch", contractChecked("tech", reply));
});
const pages: (() => void)[] = [];
afterEach(async () => {
  for (const close of pages.splice(0)) close();
  await turns();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await wipe();
});

/** Time for the API and the phone's store to answer, and for the page to hear. */
async function turns(): Promise<void> {
  for (let turn = 0; turn < 30; turn += 1) await answered();
}

/** A page opened as the app opens it; what it says. */
async function open<P extends object>(Screen: FunctionComponent<P>, props: P) {
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  const value = { offline: false, atRisk: false } as Parameters<typeof SessionContext.Provider>[0]["value"];
  act(() => {
    root.render(createElement(SessionContext.Provider, { value }, createElement(Screen, props)));
  });
  const close = () => {
    act(() => {
      root.unmount();
    });
    page.remove();
  };
  pages.push(close);
  await turns();
  return { says: () => page.textContent, links: () => [...page.querySelectorAll("a")].map(({ href }) => href) };
}

/** Today and its cards on the phone, then the visit given to another and its page opened: the API's 404, and no signal. */
async function refused(): Promise<void> {
  const day = await loadDay(TODAY);
  if (day.state === "loaded") await keepCards(day.value);
  expect(await keptJob(JOB_ID)).not.toBeNull();
  api.isTheirs = false;
  expect(await loadJob(JOB_ID)).toMatchObject({ state: "failed", gone: true });
  api.signal = false;
}

/** Everything the phone's store gives of the visit, by what gives it. */
async function copies() {
  const listed = async () => (await keptDay(TODAY))?.some(({ id }) => id === JOB_ID) ?? false;
  return {
    card: (await keptJob(JOB_ID)) !== null,
    day: await listed(),
    name: (await keptNames()).has(JOB_ID),
    job: (await keptJobs()).has(JOB_ID),
    toFix: (await keptToFix()).length > 0,
  };
}
const NONE = { card: false, day: false, name: false, job: false, toFix: false };
const ALL = { card: true, day: true, name: true, job: true, toFix: true };

describe("a visit the API has refused, with no signal after", () => {
  it("is not on Today, nor any way to call its client; the next visit is", async () => {
    await refused();
    const today = await open(TodayScreen, {});
    expect(today.says()).not.toMatch(ROHIT);
    expect(today.links().join(" ")).not.toContain(THEIRS.client?.mobile);
    expect(today.says()).toMatch(/Vikram/);
  });

  it("is not on Schedule", async () => {
    await refused();
    const week = await open(ScheduleScreen, { date: null });
    expect(week.says()).not.toMatch(ROHIT);
    expect(week.says()).toMatch(/Vikram/);
  });

  it("names no client over their history, opened since or open as it was refused", async () => {
    const history = await open(ClientHistoryScreen, { id: JOB_ID });
    expect(history.says()).toMatch(ROHIT);
    await refused();
    expect((await open(ClientHistoryScreen, { id: JOB_ID })).says()).not.toMatch(ROHIT);

    // Its own refusal is heard where the card's read is not answered.
    api.signal = true;
    vi.stubGlobal(
      "fetch",
      contractChecked("tech", (url) =>
        url.endsWith("/client-history") ? refusal(404, "not_found") : refusal(503, "unavailable"),
      ),
    );
    expect((await open(ClientHistoryScreen, { id: JOB_ID })).says()).not.toMatch(ROHIT);
  });

  it("is under way for nothing the phone shares, and an SOS goes all the same", async () => {
    await keepArrival(JOB_ID, { passed: true } as Parameters<typeof keepArrival>[1]);
    const day = jobsToday(TODAY, "service", { started_at: THEIRS.starts_at, outcome: null });
    await keepDay(TODAY, day);
    await open(SharePosition, {});
    api.isTheirs = false;
    await loadJob(JOB_ID);
    await open(SharePosition, {});
    await raiseSos({ on: "alarm", jobId: null });
    expect(api.sos).toEqual([null]);
  });

  it("brings no photograph back with Undo", async () => {
    const said = vi.spyOn(message, "say");
    const id = await keepFrame({ jobId: JOB_ID, angle: "front", phase: "before", frame: new Blob(["front"]) });
    await removeFrame(id);
    await refused();
    expect(said).toHaveBeenCalledWith(expect.objectContaining({ words: capture.removed }));
    expect(await said.mock.calls[0]?.[0].undo?.()).toBe(jobCopy.changed.title);
    expect(await frames()).toEqual([]);
  });
});

describe("the phone's copies of a visit the API has refused", () => {
  it("are gone for good, the app closed and opened too", async () => {
    await refused();
    await turns();
    vi.resetModules();
    const store = await import("../../apps/tech/src/store/jobs.ts");
    const load = await import("../../apps/tech/src/lib/useDay.ts");
    expect(await store.keptJob(JOB_ID)).toBeNull();
    expect((await store.keptNames()).has(JOB_ID)).toBe(false);
    expect(await store.keptToFix()).toEqual([]);
    const day = await load.loadDay(TODAY);
    expect(day).toMatchObject({ state: "loaded", fromPhone: true, value: [{ id: SECOND_JOB_ID }, {}] });
    expect(await load.loadJob(JOB_ID)).toMatchObject({ state: "failed" });
  });

  it("are not put back by what was asked for before, kept late", async () => {
    await refused();
    await Promise.all([keepJob(THEIRS), keepDay(TODAY, jobsToday(TODAY)), keepToFix([TO_FIX] as never)]);
    expect(await copies()).toEqual(NONE);

    // A list out as the visit is refused is asked for again; with no signal by then it stands, without that visit.
    Object.assign(api, { isTheirs: true, signal: true, isHeld: true });
    const list = loadDay(TODAY);
    Object.assign(api, { isTheirs: false, isHeld: false });
    await loadJob(JOB_ID);
    api.signal = false;
    for (const answer of api.out.splice(0)) answer();
    const day = await list;
    expect(day).toMatchObject({ state: "loaded", fromPhone: false, sentBack: [] });
    expect(day.state === "loaded" && day.value.map(({ id }) => id)).not.toContain(JOB_ID);
    expect(await copies()).toEqual(NONE);
  });

  it("are kept and drawn again once the API gives the visit again", async () => {
    await refused();
    Object.assign(api, { isTheirs: true, signal: true });
    const day = await loadDay(TODAY);
    if (day.state === "loaded") await keepCards(day.value);
    expect(await copies()).toEqual(ALL);
    api.signal = false;
    expect((await open(TodayScreen, {})).says()).toMatch(ROHIT);
  });

  it("go as a step of the visit is answered the same, and the step stays to be read", async () => {
    await loadDay(TODAY);
    await keepJob(THEIRS);
    await queue("checklist", JOB_ID, { done: [] });
    await replay();
    expect(await copies()).toEqual(NONE);
    expect(await events()).toMatchObject([{ job_id: JOB_ID, note: "not_found" }]);
  });

  it("go without what waits to be sent: its photographs and check-in stay, and are sent", async () => {
    await keepArrival(JOB_ID, { passed: true } as Parameters<typeof keepArrival>[1]);
    await keepFrame({ jobId: JOB_ID, angle: "front" satisfies Angle, phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", JOB_ID, { phase: "before" });
    await refused();
    await turns();
    expect(await copies()).toEqual(NONE);
    expect(await frames()).toHaveLength(1);
    expect(await keptArrival(JOB_ID)).toMatchObject({ passed: true });
    api.signal = true;
    await replay();
    expect(api.sent).toEqual([`POST /jobs/${JOB_ID}/photos/upload-url`]);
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

describe("a visit given, taken and given again, in any order of reads, signal and answers kept late", () => {
  it.each(Array.from({ length: 40 }, (_, at) => at + 1))(
    "is drawn only as the API last had it, seed %i",
    async (seed) => {
      const next = numbers(seed);
      let isRefused = false;
      for (let step = 0; step < 25; step += 1) {
        const chance = next();
        if (chance < 0.2) api.isTheirs = !api.isTheirs;
        else if (chance < 0.4) api.signal = !api.signal;
        else if (chance < 0.5) await keepJob(THEIRS);
        else if (chance < 0.6) await keepDay(TODAY, jobsToday(TODAY));
        else if (chance < 0.8) {
          const job = await loadJob(JOB_ID);
          if (api.signal) isRefused = !api.isTheirs;
          expect(job.state, `the card at step ${String(step)}`).toBe(isRefused ? "failed" : job.state);
          if (job.state === "failed") expect(job.gone).toBe(isRefused);
        } else {
          const day = await loadDay(TODAY);
          if (api.signal && api.isTheirs) isRefused = false;
          const isListed = day.state === "loaded" && day.value.some(({ id }) => id === JOB_ID);
          expect(isListed && isRefused, `the day at step ${String(step)}`).toBe(false);
        }
        if (isRefused) expect(await copies(), `the copies at step ${String(step)}`).toEqual(NONE);
      }
    },
  );
});
