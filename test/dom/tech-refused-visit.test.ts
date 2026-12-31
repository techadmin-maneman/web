// A visit the API has refused, given to another technician or gone: the phone's copies of it go at once
// (apps/tech/src/store/jobs.ts, heedRefusal), so no page draws its client again, with no signal or the app opened again,
// until the API gives the visit again. What waits to be sent of it still goes. The real pages, over the phone's real store.

import "fake-indexeddb/auto";
import { act, createElement, type FunctionComponent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api as technicianApi, type Angle } from "../../apps/tech/src/api.ts";
import { removeFrame } from "../../apps/tech/src/camera/remove-frame.ts";
import { capture, clientRecord, job as jobCopy, reschedule, today as todayCopy } from "../../apps/tech/src/content.ts";
import { Stopped } from "../../apps/tech/src/frame/Banners.tsx";
import { Interrupted } from "../../apps/tech/src/frame/Interrupted.tsx";
import { SharePosition } from "../../apps/tech/src/frame/SharePosition.tsx";
import { ClientHistoryScreen } from "../../apps/tech/src/job/ClientHistoryScreen.tsx";
import { JobScreen } from "../../apps/tech/src/job/JobScreen.tsx";
import { raiseSos, sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import { keepCards, loadDay, loadJob } from "../../apps/tech/src/lib/useDay.ts";
import { OutboxContext, useOutboxSubscription } from "../../apps/tech/src/lib/useOutbox.ts";
import { ScheduleScreen } from "../../apps/tech/src/schedule/ScheduleScreen.tsx";
import { SessionContext } from "../../apps/tech/src/session.ts";
import { CloseOut } from "../../apps/tech/src/steps/CloseOut.tsx";
import { Profile } from "../../apps/tech/src/steps/Profile.tsx";
import { clear, deviceRecord, wipe } from "../../apps/tech/src/store/db.ts";
import {
  dropCards,
  forgetOld,
  keepArrival,
  keepClosed,
  keepDay,
  keepJob,
  keepToFix,
  keptArrival,
  keptDay,
  keptJob,
  keptJobs,
  keptLetGo,
  keptNames,
  keptToFix,
} from "../../apps/tech/src/store/jobs.ts";
import { events, frames, keepFrame, queue, replay } from "../../apps/tech/src/store/outbox.ts";
import { notRefused } from "../../apps/tech/src/store/refused.ts";
import { TodayScreen } from "../../apps/tech/src/today/TodayScreen.tsx";
import { WaitingScreen } from "../../apps/tech/src/waiting/WaitingScreen.tsx";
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
import { openDialogsAsJsdomCan } from "./dialogs.ts";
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

const movedToSameer = () =>
  Response.json(
    {
      error: { code: "superseded", request_id: "r", fields: ["technician"], moved: { technician: "Sameer", at: null } },
    },
    { status: 409 },
  );

/** The API: whether Rohit's visit is theirs, and whether there is signal. Held, each read is answered when told, as it stood when asked for. */
const api = {
  isTheirs: true,
  signal: true,
  isHeld: false,
  out: [] as (() => void)[],
  sent: [] as string[],
  sos: [] as unknown[],
  /** What a photograph's link is answered with; nothing for no answer. */
  photos: null as (() => Response) | null,
  /** Whether ops called the visit off: its card says so, and an ask to move it is refused as closed. */
  isOff: false,
};

function reply(url: string, init?: RequestInit): Promise<Response> | Response {
  const method = init?.method ?? "GET";
  if (!api.signal || url.includes("/alerts")) return Promise.reject(new TypeError("Failed to fetch"));
  if (method !== "GET") {
    api.sent.push(`${method} ${url.replace("/api/tech", "")}`);
    if (url.endsWith("/sos")) api.sos.push((JSON.parse(init?.body as string) as { job_id: unknown }).job_id);
    if (!api.isTheirs && url.endsWith("/checklist")) return movedToSameer();
    if (url.endsWith("/photos/upload-url") && api.photos !== null) return api.photos();
    if (url.endsWith("/reschedule-request") && api.isOff) return refusal(409, "not_changeable");
    if (url.endsWith("/updates") && !api.isTheirs) return refusal(404, "not_found");
    if (url.endsWith("/reschedule-request") || url.endsWith("/position") || url.endsWith("/checklist")) {
      return api.isTheirs ? refusal(503, "unavailable") : refusal(404, "not_found");
    }
    return Promise.reject(new TypeError("Failed to fetch"));
  }
  const answer = () => {
    if (url.includes("/jobs?")) {
      const isToday = url.includes(TODAY);
      const jobs = jobsToday(TODAY).filter(({ id }) => isToday && (api.isTheirs || id !== JOB_ID));
      return Response.json({ date: TODAY, jobs, settled: true, sent_back: api.isTheirs && isToday ? [TO_FIX] : [] });
    }
    if (url.includes(SECOND_JOB_ID)) return Response.json(secondCard(TODAY));
    if (!api.isTheirs) return refusal(404, "not_found");
    return Response.json(
      url.endsWith("/client-history")
        ? { alerts: [], visits: [] }
        : { ...THEIRS, ...(api.isOff ? { status: "cancelled" } : {}) },
    );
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
  Object.assign(api, {
    isTheirs: true,
    signal: true,
    isHeld: false,
    out: [],
    sent: [],
    sos: [],
    photos: null,
    isOff: false,
  });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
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

/** What App gives every page: the outbox, read as it changes. */
const Outbox = ({ children }: { readonly children: ReactNode }) =>
  createElement(OutboxContext.Provider, { value: useOutboxSubscription() }, children);

/** A page opened as the app opens it; what it says. */
async function open<P extends object>(Screen: FunctionComponent<P>, props: P) {
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  const value = { offline: false, atRisk: false } as Parameters<typeof SessionContext.Provider>[0]["value"];
  act(() => {
    root.render(
      createElement(SessionContext.Provider, { value }, createElement(Outbox, null, createElement(Screen, props))),
    );
  });
  const close = () => {
    act(() => {
      root.unmount();
    });
    page.remove();
  };
  pages.push(close);
  await turns();
  const press = async (name: string) => {
    const button = [...document.querySelectorAll("button")].find(
      (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
    );
    expect(button, name).toBeDefined();
    act(() => {
      button?.click();
    });
    await turns();
  };
  return {
    press,
    says: () => page.textContent.replaceAll("\u00a0", " "),
    links: () => [...page.querySelectorAll("a")].map(({ href }) => href),
  };
}

/** Today and its cards on the phone. */
async function loaded(): Promise<void> {
  const day = await loadDay(TODAY);
  if (day.state === "loaded") await keepCards(day.value);
  expect(await keptJob(JOB_ID)).not.toBeNull();
}

/** The same, then the visit given to another and its page opened: the API's 404, and no signal. */
async function refused(): Promise<void> {
  await loaded();
  api.isTheirs = false;
  expect(await loadJob(JOB_ID)).toMatchObject({ state: "failed", gone: true });
  api.signal = false;
}

/** Each visit the phone can say anything of, let go of or not, as `useHeldJobs` has them. */
const held = async (store = { keptJobs, keptLetGo }) =>
  new Map([...(await store.keptLetGo()), ...(await store.keptJobs())]);

/** Everything the phone's store gives of the visit, by what gives it. */
async function copies() {
  const listed = async () => (await keptDay(TODAY))?.some(({ id }) => id === JOB_ID) ?? false;
  return {
    card: (await keptJob(JOB_ID)) !== null,
    day: await listed(),
    name: (await keptNames()).has(JOB_ID),
    job: (await held()).has(JOB_ID),
    toFix: (await keptToFix()).length > 0,
  };
}
const NONE = { card: false, day: false, name: false, job: false, toFix: false };
/** What is left where work of it waits to be sent: when, what and where, to say which visit it is. */
const WAITING = { ...NONE, job: true };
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
    await loaded();
    const history = await open(ClientHistoryScreen, { id: JOB_ID });
    expect(history.says()).toMatch(ROHIT);
    await refused();
    await turns();
    expect(history.says()).not.toMatch(ROHIT);
    expect(history.says()).toContain(jobCopy.gone);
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

    // A list out as the visit is refused stands, without that visit on any page or kept.
    Object.assign(api, { isTheirs: true, signal: true, isHeld: true });
    const today = await open(TodayScreen, {});
    Object.assign(api, { isTheirs: false, isHeld: false });
    await loadJob(JOB_ID);
    api.signal = false;
    for (const answer of api.out.splice(0)) answer();
    await turns();
    expect(today.says()).not.toMatch(ROHIT);
    expect(today.says()).toMatch(/Vikram/);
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

  it("go as ops gave it to another under a step, which stays and is still said to be of it", async () => {
    await loaded();
    api.isTheirs = false;
    await queue("checklist", JOB_ID, { done: [] });
    await replay();
    await turns();
    expect(await copies()).toEqual(WAITING);
    expect(await events()).toMatchObject([{ job_id: JOB_ID, note: "superseded", moved: { technician: "Sameer" } }]);
    const { sector, starts_at, type } = THEIRS;
    const said = { sector, starts_at, type, one_visit: false, client: null };
    expect((await held()).get(JOB_ID)).toEqual(said);

    // The app closed and opened, and until nothing of it waits.
    vi.resetModules();
    const store = await import("../../apps/tech/src/store/jobs.ts");
    expect((await held(store)).get(JOB_ID)).toEqual(said);
    await forgetOld(TODAY, new Set([JOB_ID]));
    expect((await held()).has(JOB_ID)).toBe(true);
    await forgetOld(TODAY, new Set());
    expect((await held()).has(JOB_ID)).toBe(false);
  });

  it("leave nothing of the visit to the next technician, though its work is set aside", async () => {
    await loaded();
    api.isTheirs = false;
    await queue("checklist", JOB_ID, { done: [] });
    await replay();
    await turns();
    expect((await held()).has(JOB_ID)).toBe(true);
    await dropCards();
    expect((await held()).has(JOB_ID)).toBe(false);
    expect(await events()).toHaveLength(1);
  });

  it("go without what waits to be sent: its photographs and check-in stay, and are sent", async () => {
    await keepArrival(JOB_ID, { passed: true } as Parameters<typeof keepArrival>[1]);
    await keepFrame({ jobId: JOB_ID, angle: "front" satisfies Angle, phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", JOB_ID, { phase: "before" });
    await refused();
    await turns();
    expect(await copies()).toEqual(WAITING);
    expect(await frames()).toHaveLength(1);
    expect(await keptArrival(JOB_ID)).toMatchObject({ passed: true });
    api.signal = true;
    await replay();
    expect(api.sent).toEqual([`POST /jobs/${JOB_ID}/photos/upload-url`]);
  });
});

describe("a page open as the visit is refused", () => {
  /** Refused by a call no page draws from, with no signal after. */
  const refusedMeanwhile = async () => {
    api.isTheirs = false;
    await technicianApi.position(JOB_ID, { lat: 28.4, lng: 77, accuracy_m: 10, at: THEIRS.starts_at });
    api.signal = false;
    await turns();
  };

  it("Reschedule says so in its sheet, then the job is not on their list, nor on Today with no signal", async () => {
    await loaded();
    const job = await open(JobScreen, { id: JOB_ID });
    await job.press(reschedule.open);
    await job.press(reschedule.reasons.client_asked);
    api.isTheirs = false;
    await job.press(reschedule.send);
    expect(document.body.textContent).toContain(reschedule.gone);
    expect(await copies()).toEqual(NONE);
    api.signal = false;
    const today = await open(TodayScreen, {});
    expect(today.says()).not.toMatch(ROHIT);
    expect(today.links().join(" ")).not.toContain(THEIRS.client?.mobile);

    expect(job.says()).toMatch(ROHIT);
    await job.press(reschedule.close);
    // As a browser tells of a dialog that closed.
    act(() => void document.querySelector("dialog")?.dispatchEvent(new Event("close")));
    await turns();
    expect(job.says()).toContain(jobCopy.gone);
    expect(job.says()).not.toMatch(ROHIT);
  });

  const inSheet = () => document.querySelector("dialog")?.textContent.replaceAll("\u00a0", " ") ?? "";
  /** The open sheet closed by its cross, as a browser tells of it. */
  const closeSheet = async (job: { readonly press: (name: string) => Promise<void> }, cross: string) => {
    await job.press(cross);
    act(() => void document.querySelector("dialog")?.dispatchEvent(new Event("close")));
    await turns();
  };

  it("Reschedule gives its own ask's answer alone, not that the job changed as well", async () => {
    await loaded();
    const job = await open(JobScreen, { id: JOB_ID });
    await job.press(reschedule.open);
    await job.press(reschedule.reasons.client_asked);
    api.isTheirs = false;
    await job.press(reschedule.send);
    expect(inSheet()).toContain(reschedule.gone);
    expect(inSheet()).not.toContain(jobCopy.changed.title);
  });

  it.each([
    ["Reschedule", reschedule.open, reschedule.close],
    ["Message", jobCopy.message("Rohit"), jobCopy.tell.close],
  ])("the job's %s stands and says the job changed; closed, the job is not on their list", async (_, way, cross) => {
    await loaded();
    const job = await open(JobScreen, { id: JOB_ID });
    await job.press(way);
    await refusedMeanwhile();
    expect(inSheet()).toContain(jobCopy.changed.title);
    expect(document.querySelector('dialog [role="alert"]')?.textContent).toContain(jobCopy.changed.title);
    expect(job.says()).toMatch(ROHIT);
    await closeSheet(job, cross);
    expect(job.says()).toContain(jobCopy.gone);
    expect(job.says()).not.toMatch(ROHIT);
    expect(await events()).toEqual([]);
  });

  it("the job given back beneath its sheet is drawn as that closes, though the sheet says it changed", async () => {
    await loaded();
    const job = await open(JobScreen, { id: JOB_ID });
    await job.press(jobCopy.message("Rohit"));
    await refusedMeanwhile();
    Object.assign(api, { isTheirs: true, signal: true });
    await loadDay(TODAY);
    await turns();
    expect(inSheet()).toContain(jobCopy.changed.title);
    await closeSheet(job, jobCopy.tell.close);
    expect(job.says()).toMatch(ROHIT);
    expect(job.says()).not.toContain(jobCopy.gone);
  });

  it("a word its client is not sent, the visit another's by then, is said neither to have gone nor not", async () => {
    await loaded();
    const job = await open(JobScreen, { id: JOB_ID });
    await job.press(jobCopy.message("Rohit"));
    const said = vi.spyOn(message, "say");
    api.isTheirs = false;
    await job.press(jobCopy.tell.onTheWay(20));
    await turns();
    expect(api.sent.filter((each) => each.endsWith("/updates"))).toHaveLength(1);
    expect(said).not.toHaveBeenCalled();
    expect(job.says()).toContain(jobCopy.gone);
    expect(await copies()).toMatchObject({ card: false, name: false });
  });

  it("a visit called off, as an ask to move it hears, offers its client no word once that sheet closes", async () => {
    await loaded();
    const job = await open(JobScreen, { id: JOB_ID });
    await job.press(reschedule.open);
    await job.press(reschedule.reasons.client_asked);
    api.isOff = true;
    await job.press(reschedule.send);
    expect(inSheet()).toContain(reschedule.closed);
    expect(inSheet()).not.toContain(jobCopy.changed.title);
    await closeSheet(job, reschedule.close);
    await job.press(jobCopy.message("Rohit"));
    expect(inSheet()).toContain(jobCopy.changed.title);
  });

  it("the history that would not load names nobody, tried again too, and is not theirs once the card says", async () => {
    await loaded();
    let card = () => refusal(503, "unavailable");
    vi.stubGlobal(
      "fetch",
      contractChecked("tech", (url) => (url.endsWith("/client-history") ? refusal(404, "not_found") : card())),
    );
    const history = await open(ClientHistoryScreen, { id: JOB_ID });
    expect(history.says()).toContain(clientRecord.failed);
    expect(history.says()).not.toMatch(ROHIT);
    await history.press(clientRecord.retry);
    expect(history.says()).toContain(clientRecord.failed);
    expect(history.says()).not.toMatch(ROHIT);
    expect(await keptJob(JOB_ID)).not.toBeNull();
    card = () => refusal(404, "not_found");
    await history.press(clientRecord.retry);
    expect(history.says()).toContain(jobCopy.gone);
    expect(await keptJob(JOB_ID)).toBeNull();
  });

  it.each([
    ["Today", TodayScreen, {}],
    ["Schedule", ScheduleScreen, { date: null }],
  ])(
    "%s lets it go, waits beneath an SOS sheet, and has it again once Schedule is given it",
    async (_, Screen, props) => {
      await loaded();
      const page = await open(Screen as FunctionComponent<object>, props);
      expect(page.says()).toMatch(ROHIT);
      const closes: (() => void)[] = [];
      act(() => void closes.push(sheetDrawn()));
      await refusedMeanwhile();
      expect(page.says()).toMatch(ROHIT);
      act(() => {
        closes[0]?.();
      });
      expect(page.says()).not.toMatch(ROHIT);
      expect(page.says()).toMatch(/Vikram/);

      Object.assign(api, { isTheirs: true, signal: true });
      await open(ScheduleScreen, { date: null });
      expect(page.says()).toMatch(ROHIT);
    },
  );

  it("Today's Message sheet says the visit changed, and sends its client nothing", async () => {
    await loaded();
    const today = await open(TodayScreen, {});
    await today.press("Message Rohit");
    expect(document.querySelector("dialog")?.textContent).not.toContain(jobCopy.changed.title);
    await refusedMeanwhile();
    expect(document.querySelector("dialog")?.textContent).toContain(jobCopy.changed.title);
    expect(await events()).toEqual([]);
  });

  /** A set of Rohit's photographs waits; the visit is given away, and the outbox alone hears of it. */
  const setRefused = async (says: () => Response) => {
    Object.assign(api, { isTheirs: false, signal: true, photos: says });
    await replay();
    api.signal = false;
    await turns();
  };

  it.each([
    ["the API", true, movedToSameer],
    ["the API", true, () => refusal(404, "not_found")],
    ["the phone", false, movedToSameer],
    ["the phone", false, () => refusal(404, "not_found")],
  ])("Today, its day from %s, says whose photographs stopped by time, kind and area", async (_, signal, says) => {
    await loaded();
    await keepFrame({ jobId: JOB_ID, angle: "front" satisfies Angle, phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", JOB_ID, { phase: "before" }, THEIRS.starts_at);
    api.signal = signal;
    const today = await open(TodayScreen, {});
    expect(today.says()).toMatch(ROHIT);
    await setRefused(says);
    expect(today.says()).toContain(
      `${todayCopy.setFailed}9:30 am service visit · Sector 65 · ${todayCopy.toFixSteps.before_photos}`,
    );
    expect(today.says()).not.toMatch(ROHIT);
  });

  it("Today that would not load lets a step to fix go with its visit", async () => {
    await loaded();
    await clear("days");
    api.signal = false;
    const today = await open(TodayScreen, {});
    expect(today.says()).toContain(todayCopy.failed);
    expect(today.says()).toMatch(ROHIT);
    api.signal = true;
    await refusedMeanwhile();
    expect(today.says()).toContain(todayCopy.failed);
    expect(today.says()).not.toMatch(ROHIT);
    expect(today.says()).not.toContain(todayCopy.toFix(1));
  });

  it("a profile half filled in, begun from the client's own, goes with the page; another visit's stays", async () => {
    await loaded();
    await open(Profile, { id: JOB_ID });
    expect(await deviceRecord("profile_draft")).toMatchObject({ job_id: JOB_ID });
    await refusedMeanwhile();
    expect(await deviceRecord("profile_draft")).toBeNull();

    Object.assign(api, { isTheirs: true, signal: true });
    await open(Profile, { id: SECOND_JOB_ID });
    await refusedMeanwhile();
    expect(await deviceRecord("profile_draft")).toMatchObject({ job_id: SECOND_JOB_ID });
  });

  it("Today opened on a list asked for before leaves it out", async () => {
    await loaded();
    api.isHeld = true;
    const first = await open(TodayScreen, {});
    api.isHeld = false;
    await refusedMeanwhile();
    const today = await open(TodayScreen, {});
    for (const answer of api.out.splice(0)) answer();
    await turns();
    expect(first.says()).not.toMatch(ROHIT);
    expect(today.says()).not.toMatch(ROHIT);
    expect(today.says()).toMatch(/Vikram/);
  });

  it("the job itself waits beneath an SOS sheet, and is drawn again where it is given back", async () => {
    await loaded();
    const job = await open(JobScreen, { id: JOB_ID });
    const closes: (() => void)[] = [];
    act(() => void closes.push(sheetDrawn()));
    await refusedMeanwhile();
    expect(job.says()).toMatch(ROHIT);
    act(() => {
      closes[0]?.();
    });
    expect(job.says()).toContain(jobCopy.gone);
    Object.assign(api, { isTheirs: true, signal: true });
    await loadDay(TODAY);
    await turns();
    expect(job.says()).toMatch(ROHIT);
    expect(await keptJob(JOB_ID)).not.toBeNull();
  });

  it("another visit's summary names the refused one, left waiting at the door, as next no more", async () => {
    await keepArrival(JOB_ID, { passed: true } as Parameters<typeof keepArrival>[1]);
    await loaded();
    await keepClosed(SECOND_JOB_ID, Date.now(), { outcome: "done" });
    const summary = await open(CloseOut, { id: SECOND_JOB_ID });
    expect(summary.says()).toMatch(ROHIT);
    await refusedMeanwhile();
    expect(summary.says()).not.toMatch(ROHIT);
  });

  it("the strip goes on saying which visit stopped, by its time, kind and area", async () => {
    await loaded();
    api.isTheirs = false;
    await queue("checklist", JOB_ID, { done: [] });
    await replay();
    const strip = await open(Stopped, {});
    expect(strip.says()).toContain("9:30 am service visit · Sector 65");
    expect(strip.says()).toContain("Sameer");
    expect(strip.says()).not.toMatch(ROHIT);
  });

  it("the strip says which it was beneath an SOS sheet too, as the step stops", async () => {
    await loaded();
    await queue("checklist", JOB_ID, { done: [] });
    const strip = await open(Stopped, {});
    const closes: (() => void)[] = [];
    act(() => void closes.push(sheetDrawn()));
    api.isTheirs = false;
    await replay();
    await turns();
    expect(strip.says()).toContain("9:30 am service visit · Sector 65");
    act(() => {
      closes[0]?.();
    });
  });
});

describe("what was let go of", () => {
  /** Each ask of its record from here on, answered as none once told to be. */
  function asksHeld(): (() => void)[] {
    const asks: (() => void)[] = [];
    const { get } = IDBObjectStore.prototype as { get: (this: IDBObjectStore, key: IDBValidKey) => IDBRequest };
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
      if (key !== "let_go") return get.call(this, key as IDBValidKey);
      const request = Object.assign(new EventTarget(), { result: undefined });
      asks.push(() => request.dispatchEvent(new Event("success")));
      return request as unknown as IDBRequest;
    });
    return asks;
  }

  it("is asked for by no page while all that waits is of visits the phone can name", async () => {
    await loaded();
    api.signal = false;
    await queue("checklist", JOB_ID, { done: [] });
    const asks = asksHeld();
    for (const Screen of [Stopped, Interrupted, TodayScreen, WaitingScreen]) await open(Screen, {});
    expect(asks).toHaveLength(0);
  });

  it("holds back no other visit's name while the phone is asked for it", async () => {
    await loaded();
    api.isTheirs = false;
    await queue("checklist", JOB_ID, { done: [] });
    await replay();
    api.signal = false;
    await queue("checklist", SECOND_JOB_ID, { done: [] });
    await turns();
    const asks = asksHeld();
    const pending = await open(WaitingScreen, {});
    expect(asks.length).toBeGreaterThan(0);
    expect(pending.says()).toMatch(/Vikram/);
    for (const answer of asks.splice(0)) answer();
    await turns();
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
          const isListed = day.state === "loaded" && notRefused(day.value).some(({ id }) => id === JOB_ID);
          expect(isListed && isRefused, `the day at step ${String(step)}`).toBe(false);
        }
        if (isRefused) expect(await copies(), `the copies at step ${String(step)}`).toEqual(NONE);
      }
    },
  );
});
