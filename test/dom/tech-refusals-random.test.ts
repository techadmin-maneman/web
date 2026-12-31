// A visit given and taken as calls about it cross, are lost, or are answered after a sign-out, in any order: once every
// answer is in, the phone holds it only if the API's newest word heard is that it is this technician's (store/refused.ts).

import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../apps/tech/src/api.ts";
import { wipe } from "../../apps/tech/src/store/db.ts";
import { keepDay, keepJob, keptDay, keptJob } from "../../apps/tech/src/store/jobs.ts";
import { isRefused } from "../../apps/tech/src/store/refused.ts";
import { card, JOB_ID, jobsToday, NOTHING_DONE, todayInIndia } from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const TODAY = todayInIndia();
const THEIRS = card(TODAY, NOTHING_DONE);
const DAY = jobsToday(TODAY);

/** A call the API has: what it says of the visit, once it has read it, and in whose hands the phone was as it was sent. */
interface Sent {
  readonly url: string;
  readonly hands: number;
  readonly land: (answer: Response) => void;
  word: { readonly answer: Response; readonly isTheirs: boolean | null; readonly at: number } | null;
}

const server = { isTheirs: true, reads: 0, hands: 0, out: [] as Sent[] };
/** The newest word heard of whose the visit is; null for none. */
let newest: { readonly isTheirs: boolean; readonly at: number } | null = null;
/** When the API last gave a refusal, heard since, that leaves it open whose the visit is: a newer word is owed. */
let open = 0;

const refusal = (status: number, code: string) =>
  Response.json({ error: { code, request_id: "r", fields: [] } }, { status });

/** The API reads the visit as it is now. A word on whose it is comes of its card, a list that has it, and a sure refusal. */
function read(sent: Sent): void {
  const { isTheirs } = server;
  const at = (server.reads += 1);
  if (sent.url.endsWith(`/jobs/${JOB_ID}`))
    sent.word = { answer: isTheirs ? Response.json(THEIRS) : refusal(404, "not_found"), isTheirs, at };
  else if (sent.url.includes("/jobs?")) {
    const jobs = DAY.filter(({ id }) => isTheirs || id !== JOB_ID);
    const answer = Response.json({ date: TODAY, jobs, settled: true, sent_back: [] });
    sent.word = { answer, isTheirs: isTheirs ? true : null, at };
  } else if (sent.url.endsWith("/client-history"))
    sent.word = { answer: refusal(404, "not_found"), isTheirs: null, at };
  else if (sent.url.endsWith("/position") && !isTheirs) sent.word = { answer: refusal(404, "not_found"), isTheirs, at };
  else sent.word = { answer: new Response(null, { status: 204 }), isTheirs: null, at };
}

async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await answered();
}

async function land(sent: Sent, isLost = false): Promise<void> {
  server.out.splice(server.out.indexOf(sent), 1);
  if (sent.word === null) read(sent);
  const { word } = sent;
  if (word === null) return;
  if (!isLost && sent.hands === server.hands) {
    if (word.isTheirs !== null && word.at > (newest?.at ?? 0)) newest = { isTheirs: word.isTheirs, at: word.at };
    if (sent.url.endsWith("/client-history")) open = Math.max(open, word.at);
  }
  sent.land(isLost ? refusal(503, "unavailable") : word.answer);
  await turns(2);
}

const write = (path: string) => api.send(path, {}, { eventId: "e", startsAt: null });
const CALLS = [
  () => api.job(JOB_ID),
  () => api.jobs(TODAY),
  () => api.clientHistory(JOB_ID),
  () => write(`/tech/jobs/${JOB_ID}/position`),
];

async function keepBoth(): Promise<void> {
  await keepDay(TODAY, DAY);
  await keepJob(THEIRS);
}

async function isHeld(): Promise<boolean> {
  const isListed = (await keptDay(TODAY))?.some(({ id }) => id === JOB_ID) ?? false;
  return isListed || (await keptJob(JOB_ID)) !== null;
}

beforeEach(async () => {
  Object.assign(server, { isTheirs: true, reads: 0, hands: 0, out: [] });
  newest = null;
  open = 0;
  const wait = (url: string) =>
    new Promise<Response>((resolve) => {
      server.out.push({ url, hands: server.hands, land: resolve, word: null });
    });
  vi.stubGlobal("fetch", contractChecked("tech", wait));
  await keepBoth();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await wipe();
});

/** A number from 0 up to 1 at each call, the same ones for the same seed. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Every answer in, in any order, and signal again: a good answer has any card still owed asked for. */
async function quiet(one: <T>(from: readonly T[]) => T | undefined): Promise<void> {
  for (let round = 0; round < 2; round += 1) {
    for (let sent = one(server.out); sent !== undefined; sent = one(server.out)) await land(sent);
    void write("/tech/auth/logout");
    await turns(1);
  }
  for (let sent = one(server.out); sent !== undefined; sent = one(server.out)) await land(sent);
  await turns(2);
}

it.each(Array.from({ length: 60 }, (_, at) => at + 1))("holds what was last said, seed %i", async (seed) => {
  const next = numbers(seed);
  const one = <T>(from: readonly T[]): T | undefined => from[Math.floor(next() * from.length)];
  for (let step = 1; step <= 96; step += 1) {
    const chance = next();
    if (chance < 0.15) server.isTheirs = !server.isTheirs;
    else if (chance < 0.45) {
      void one(CALLS)?.();
      await turns(1);
    } else if (chance < 0.65) {
      const unread = one(server.out.filter(({ word }) => word === null));
      if (unread !== undefined) read(unread);
    } else if (chance < 0.95) {
      const sent = one(server.out);
      if (sent !== undefined) await land(sent, next() < 0.25);
    } else {
      server.hands += 1;
      newest = null;
      open = 0;
      await wipe();
      await keepBoth();
    }
    if (isRefused(JOB_ID)) expect(await isHeld(), `the copies at step ${String(step)}`).toBe(false);
    if (step % 8 > 0) continue;

    await quiet(one);
    const isTheirs = newest?.isTheirs ?? true;
    expect(newest?.at ?? 0, `a newer word than what left it open, step ${String(step)}`).toBeGreaterThanOrEqual(open);
    expect(isRefused(JOB_ID), `refused at step ${String(step)}`).toBe(!isTheirs);
    await keepBoth();
    expect(await isHeld(), `kept late at step ${String(step)}`).toBe(isTheirs);
  }
});
