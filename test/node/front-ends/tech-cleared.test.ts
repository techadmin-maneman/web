// A technician's phone once it has been cleared, at a sign-out or as ops switch them off (apps/tech/src/store/db.ts,
// sameHands): what was begun before is not put back on it by an answer, or a write asked again, that comes after.

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job, JobSummary, Me } from "../../../apps/tech/src/api.ts";
import { keepCards, loadDay, loadJob } from "../../../apps/tech/src/lib/useDay.ts";
import { all, clearing, sameHands, wipe } from "../../../apps/tech/src/store/db.ts";
import { deviceId, enrolled, keepMe } from "../../../apps/tech/src/store/device.ts";
import { keepFinishAsk } from "../../../apps/tech/src/store/finish-asks.ts";
import {
  keepDay,
  keepJob,
  keptDay,
  keptJob,
  keptJobs,
  keptStates,
  keptToFix,
} from "../../../apps/tech/src/store/jobs.ts";
import { frames, keepDoorFrame, keepFrame, queue, replay } from "../../../apps/tech/src/store/outbox.ts";
import { leaveSignedOut, settleSetAside } from "../../../apps/tech/src/store/set-aside.ts";
import { noOnes, settleFirst } from "../../../apps/tech/src/store/settled.ts";
import { accepted, TAKE } from "./tech-outbox-replay-fixtures.ts";

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await wipe();
  await settleFirst(() => Promise.resolve());
});

const JOB = "a0000000-0000-4000-8000-000000000001";
const DAY = "2030-09-02";
const CARD = { id: JOB, one_visit: false, client: { name: "Rohit Malhotra" } } as unknown as Job;
const ROW = { id: JOB, date: DAY, unlocked: true } as JobSummary;

/** The API, the phone cleared before its last answer comes: each call answered by its path's end. */
function clearedBefore(last: string, answers: Readonly<Record<string, { status: number; json: unknown }>>): void {
  vi.stubGlobal("fetch", async (url: string) => {
    const path = url.split("?")[0] ?? url;
    const given = Object.entries(answers).find(([end]) => path.endsWith(end))?.[1] ?? accepted;
    if (path.endsWith(last)) await wipe();
    const headers = { "Content-Type": "application/json" };
    return new Response(JSON.stringify(given.json), { status: given.status, headers });
  });
}

describe("a phone cleared while the API was answering", () => {
  it("keeps none of the day, nor the visits ops sent back", async () => {
    const day = { jobs: [ROW], settled: true, sent_back: [{ id: JOB, steps: ["checklist"] }] };
    clearedBefore("/jobs", { "/jobs": { status: 200, json: day } });
    expect(await loadDay(DAY)).toMatchObject({ state: "loaded" });
    expect(await keptDay(DAY)).toBeNull();
    expect(await keptToFix()).toEqual([]);
  });

  it("keeps no client’s card, opened or fetched ahead", async () => {
    clearedBefore(JOB, { [JOB]: { status: 200, json: CARD } });
    expect(await loadJob(JOB)).toMatchObject({ state: "loaded" });
    await keepCards([ROW]);
    expect(await keptJob(JOB)).toBeNull();
  });

  it("is not given back the photograph of a client’s door, or where the visit stands", async () => {
    await keepDoorFrame(JOB, new Blob(["door"]));
    await queue("no_show", JOB, {});
    clearedBefore("/door-photos/t", {
      "/door-photo/upload-url": { status: 201, json: { upload_url: "/api/tech/door-photos/t", expires_at: "" } },
      "/door-photos/t": { status: 200, json: { take: TAKE } },
    });
    expect(await replay()).toMatchObject({ sent: 0 });
    expect(await frames()).toEqual([]);

    await queue("check_in", JOB, { lat: 28, lng: 77, accuracy_m: 5, at: "2030-09-02T04:00:00.000Z" });
    clearedBefore("/checkin", {});
    expect(await replay()).toMatchObject({ sent: 0 });
    expect(await all("arrivals")).toEqual([]);
  });

  it("is not given back a photograph the API refused, nor the card of a visit ops moved", async () => {
    await keepFrame({ jobId: JOB, angle: "front", phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", JOB, { phase: "before" });
    const links = { upload_url: "/api/tech/photos/t", small_upload_url: "/api/tech/photos/t/small", expires_at: "" };
    clearedBefore("/photos/t", {
      "/upload-url": { status: 201, json: links },
      "/photos/t": { status: 422, json: { error: { code: "photo_invalid_file", request_id: "t" } } },
    });
    await replay();
    expect(await frames()).toEqual([]);

    await queue("start", JOB, null);
    const moved = { error: { code: "superseded", request_id: "t", fields: ["time"] } };
    clearedBefore(JOB, { "/start": { status: 409, json: moved }, [JOB]: { status: 200, json: CARD } });
    await replay();
    expect(await keptJob(JOB)).toBeNull();
  });
});

describe("an answer to one technician’s work, come once another has the phone", () => {
  const OTHER = "a0000000-0000-4000-8000-000000000002";

  /** The phone cleared, and the next technician signed in and at work on it, before the answer to the first one's. */
  async function handedOver(atWork: () => Promise<unknown>): Promise<void> {
    await wipe();
    noOnes();
    await settleFirst(() => Promise.resolve());
    await atWork();
  }

  const refusals = [
    ["refused", 400, { code: "invalid_request" }],
    ["too early", 409, { code: "too_early_to_close" }],
    ["stale", 409, { code: "superseded", fields: [] }],
    ["failed", 500, { code: "internal_error" }],
  ] as const;
  it.each(refusals)("marks no step of theirs as %s, and theirs is sent in its turn", async (_, status, error) => {
    const steps: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      steps.push(url);
      const headers = { "Content-Type": "application/json" };
      if (url.includes(OTHER)) return new Response(JSON.stringify(accepted.json), { status: 202, headers });
      await handedOver(() => queue("start", OTHER, null));
      return new Response(JSON.stringify({ error: { ...error, request_id: "t" } }), { status, headers });
    });
    await queue("no_show", JOB, {});
    expect(await replay()).toEqual({ sent: 1, superseded: 0, refused: 0, stopped: null, notUp: false });
    expect(steps).toEqual([expect.stringContaining(JOB), expect.stringContaining(OTHER)]);
    expect(await all("outbox")).toEqual([]);
  });

  it.each([
    ["taken", { status: 200, json: { take: TAKE } }],
    ["refused", { status: 422, json: { error: { code: "photo_invalid_file", request_id: "t" } } }],
  ])("takes no photograph of theirs, the first one's own %s", async (_, answer) => {
    const answers = (url: string) => {
      const headers = { "Content-Type": "application/json" };
      if (!url.endsWith("/upload-url"))
        return new Response(JSON.stringify(answer.json), { status: answer.status, headers });
      const upload = url.includes("door") ? "/api/tech/door-photos/t" : "/api/tech/photos/t";
      const links = { upload_url: upload, small_upload_url: `${upload}/small`, expires_at: "" };
      return new Response(JSON.stringify(links), { status: 201, headers });
    };
    const photograph = () => keepFrame({ jobId: JOB, angle: "front", phase: "before", frame: new Blob(["front"]) });
    const door = () => keepDoorFrame(JOB, new Blob(["door"]));
    for (const [keep, step] of [
      [photograph, () => queue("before_photos", JOB, { phase: "before" })],
      [door, () => queue("no_show", JOB, {})],
    ] as const) {
      await keep();
      await step();
      vi.stubGlobal("fetch", async (url: string) => {
        if (url.endsWith("/t")) await handedOver(keep);
        return answers(url);
      });
      await replay();
      const [left, ...more] = await all("frames");
      expect(left).toMatchObject({ job_id: JOB });
      expect(left).not.toHaveProperty("take");
      expect(left).not.toHaveProperty("refused");
      expect(more).toEqual([]);
      await wipe();
    }
  });
});

/** Time gone by, with the turns the store itself needs to answer between. */
async function after(ms: number): Promise<void> {
  const turns = async () => {
    for (let at = 0; at < 40; at += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  await turns();
  await vi.advanceTimersByTimeAsync(ms);
  await turns();
}

describe("a phone cleared while a tap was being kept", () => {
  const checkIn = () =>
    queue("check_in", JOB, { lat: 28, lng: 77, accuracy_m: 5, at: "2030-09-02T04:00:00.000Z" }, "t");
  it.each([
    ["a check-in", checkIn],
    ["a step", () => queue("start", JOB, null)],
    ["a photograph", () => keepFrame({ jobId: JOB, angle: "front", phase: "before", frame: new Blob(["front"]) })],
    ["the photograph of a door", () => keepDoorFrame(JOB, new Blob(["door"]))],
    ["a way to finish the visit", () => keepFinishAsk(JOB, "ops_call", sameHands())],
  ])("keeps none of it: %s", async (_, tap) => {
    // Whose the work is, still being settled as they sign out.
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const settling = settleFirst(() => promise);
    const kept = expect(tap()).rejects.toThrow("cleared before this could be kept");
    await wipe();
    resolve(undefined);
    await settling;
    await kept;
    for (const name of ["outbox", "frames", "starts", "device"] as const) expect(await all(name), name).toEqual([]);
  });

  it("keeps no step the store was still being read for", async () => {
    const real = Reflect.get(IDBIndex.prototype, "get") as (query: unknown) => IDBRequest<unknown>;
    const wiped: Promise<boolean>[] = [];
    vi.spyOn(IDBIndex.prototype, "get").mockImplementationOnce(function (this: IDBIndex, query) {
      wiped.push(wipe());
      return real.call(this, query);
    });
    await expect(queue("start", JOB, null)).rejects.toThrow("cleared before this could be kept");
    await Promise.all(wiped);
    expect(await all("outbox")).toEqual([]);
  });

  it("does not settle whose the work is for a session that has ended", async () => {
    await keepMe({ id: "imran" } as Me);
    await queue("start", JOB, null);
    await leaveSignedOut("technician_inactive");
    const settling = settleSetAside("imran");
    clearing();
    await expect(settling).rejects.toThrow("the session ended");
    expect((await all("device")).map((record) => record.key)).toContain("set_aside");
  });
});

/** The phone's store, refusing every read from here. */
function unreadable(): void {
  for (const name of ["get", "getAll"] as const)
    vi.spyOn(IDBObjectStore.prototype, name).mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
}

/** The phone cleared as its store is asked for something, before it answers. */
function clearedAsAsked(method: "get" | "getAll" | "put", store: "days" | "cards"): void {
  const real = Reflect.get(IDBObjectStore.prototype, method) as (of: unknown) => IDBRequest;
  const spy = vi.spyOn(IDBObjectStore.prototype, method) as unknown as {
    mockImplementation: (as: (this: IDBObjectStore, of: unknown) => IDBRequest) => void;
  };
  spy.mockImplementation(function (of) {
    if (this.name === store) clearing();
    return real.call(this, of);
  });
}

describe("what the app has in its own memory", () => {
  it.each([
    ["kept", "put", "cards", () => keepJob(CARD)],
    ["read", "get", "cards", () => keptJob(JOB)],
    ["read with the rest", "getAll", "days", () => keptStates()],
  ] as const)("holds nothing that was being %s as the phone was cleared", async (_, method, store, ask) => {
    await keepJob(CARD);
    await keepDay(DAY, [ROW]);
    clearing();
    clearedAsAsked(method, store);
    await ask();
    unreadable();
    await expect(keptJob(JOB)).rejects.toThrow("the store is gone");
    await expect(keptDay(DAY)).rejects.toThrow("the store is gone");
  });

  it("is shown where the phone never said whose its store is, and not once nobody is signed in", async () => {
    await expect(settleFirst(() => Promise.reject(new Error("the store is gone")))).rejects.toThrow("gone");
    await keepJob(CARD);
    await keepDay(DAY, [ROW]);
    expect(await keptJob(JOB)).toEqual(CARD);
    expect(await keptDay(DAY)).toEqual([ROW]);
    expect([...(await keptJobs()).keys()]).toEqual([JOB]);
    const toNobody = async () => {
      noOnes();
      await expect(keptJob(JOB)).rejects.toThrow("nobody is signed in");
      await expect(keptDay(DAY)).rejects.toThrow("nobody is signed in");
      await expect(keptJobs()).rejects.toThrow("nobody is signed in");
    };
    await toNobody();

    // Nor where the store was known to have stopped, when it is shown without being asked for.
    await settleFirst(() => Promise.resolve());
    unreadable();
    expect(await keptJob(JOB)).toEqual(CARD);
    expect([...(await keptJobs()).keys()]).toEqual([JOB]);
    await toNobody();
  });
});

describe("a phone cleared while its own store was silent", () => {
  it("is not asked again to keep a client’s card once ops switch the technician off", async () => {
    await keepMe({ id: "imran" } as Me);
    await queue("start", JOB, null);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const unkept = () => new EventTarget() as unknown as IDBRequest<IDBValidKey>;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(unkept);
    const kept = expect(keepJob(CARD)).rejects.toThrow("did not answer");
    await after(0);
    const left = leaveSignedOut("technician_inactive");
    await after(3_000);
    await kept;
    expect(await left).toBe(true);
    expect(await keptJob(JOB)).toBeNull();
  });

  it("does not bring back a phone’s old ID, which ops may have revoked", async () => {
    const old = await deviceId();
    const recorded = enrolled();
    const wiped = wipe();
    await Promise.all([recorded, wiped]);
    expect(await deviceId()).not.toBe(old);
  });
});
