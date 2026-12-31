// What the phone lets go of besides a refused visit's copies (./tech-refused-visit.test.ts): the door's photograph no no-show
// will need, and the alerts on the lock screen that open the visit; and that whose work waits is written before any of it
// goes, and asked for at once (apps/tech/src/store/jobs.ts, store/shown-alerts.ts, lib/useDay.ts). Over the phone's real store.

import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useHeldJobs } from "../../apps/tech/src/lib/useDay.ts";
import { update, wipe } from "../../apps/tech/src/store/db.ts";
import { heedRefusal, keepDay, keepJob, keptLetGo } from "../../apps/tech/src/store/jobs.ts";
import { events, frames, keepDoorFrame, queue } from "../../apps/tech/src/store/outbox.ts";
import { markNow } from "../../apps/tech/src/store/refused.ts";
import { card, JOB_ID, jobsToday, NOTHING_DONE, SECOND_JOB_ID, todayInIndia } from "../../e2e/tech/fixtures.ts";
import { answered, renderHook } from "./render-hook.ts";

const TODAY = todayInIndia();

/** Time for the phone's store to answer. */
async function turns(): Promise<void> {
  for (let turn = 0; turn < 30; turn += 1) await answered();
}

/** The API refuses Rohit's visit. */
async function refuse(): Promise<void> {
  expect(heedRefusal(JOB_ID, markNow())).toBe(true);
  await turns();
}

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  await keepDay(TODAY, jobsToday(TODAY));
  await keepJob(card(TODAY, NOTHING_DONE));
});
afterEach(async () => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
  await wipe();
});

/** A photograph of the door of each of two visits. */
async function twoDoors(): Promise<void> {
  await keepDoorFrame(JOB_ID, new Blob(["door"]));
  await keepDoorFrame(SECOND_JOB_ID, new Blob(["another door"]));
}
const doors = async () => (await frames()).map(({ job_id }) => job_id);

it("the door's photograph goes with a refused visit no no-show waits of, which is then not said to have work", async () => {
  await twoDoors();
  await refuse();
  expect(await doors()).toEqual([SECOND_JOB_ID]);
  expect((await keptLetGo()).has(JOB_ID)).toBe(false);
});

it.each([
  ["waiting", true],
  ["refused", true],
  ["early", false],
] as const)("the door's photograph stays with a no-show still to go, and with none: %s", async (state, stays) => {
  await keepDoorFrame(JOB_ID, new Blob(["door"]));
  const { seq } = await queue("no_show", JOB_ID, {});
  await update("outbox", seq, (event) => (event === null ? null : { ...event, state }));
  await refuse();
  expect(await doors()).toEqual(stays ? [JOB_ID] : []);
});

it("the door's photograph goes as the visit is started, and no other visit's", async () => {
  await twoDoors();
  await queue("start", JOB_ID, null);
  expect(await doors()).toEqual([SECOND_JOB_ID]);
});

it("whose work waits is written before the card goes, so an app shut between the two still says it", async () => {
  await queue("checklist", JOB_ID, { done: [] });
  const steps: string[] = [];
  const { prototype } = IDBObjectStore;
  const real = { put: Reflect.get(prototype, "put"), delete: Reflect.get(prototype, "delete") };
  vi.spyOn(prototype, "put").mockImplementation(function (this: IDBObjectStore, value: unknown) {
    if ((value as { key?: unknown }).key === "let_go") steps.push("named");
    return real.put.call(this, value);
  });
  vi.spyOn(prototype, "delete").mockImplementation(function (this: IDBObjectStore, key) {
    if (this.name === "cards") steps.push("card gone");
    return real.delete.call(this, key);
  });
  await refuse();
  expect(steps).toEqual(["named", "card gone"]);
});

it("the alerts that open the visit are closed, and no other visit's nor the one that says it went", async () => {
  const closed: string[] = [];
  const shown = [`/jobs/${JOB_ID}`, `/jobs/${SECOND_JOB_ID}`, "/alerts"].map((page) => ({
    data: { open: page },
    close: () => closed.push(page),
  }));
  const getRegistration = () => Promise.resolve({ getNotifications: () => Promise.resolve(shown) });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration } });
  await refuse();
  expect(closed).toEqual([`/jobs/${JOB_ID}`]);
});

it("a refused visit's work is named without waiting for the days and cards", async () => {
  await queue("checklist", JOB_ID, { done: [] });
  await refuse();
  const waiting = { events: await events(), frames: [], read: true, lost: false, landed: 0 };
  const { prototype } = IDBObjectStore;
  const getAll = Reflect.get(prototype, "getAll");
  vi.spyOn(prototype, "getAll").mockImplementation(function (this: IDBObjectStore) {
    // The days never answer.
    return this.name === "days" ? (new EventTarget() as unknown as IDBRequest) : getAll.call(this);
  });
  const page = renderHook(useHeldJobs, waiting);
  await turns();
  expect(page.current().get(JOB_ID)?.sector).toBe("Sector 65");
  page.unmount();
});
