// A technician's phone once it has been cleared, at a sign-out or as ops switch them off (apps/tech/src/store/db.ts,
// sameHands): what was begun before is not put back on it by an answer, or a write asked again, that comes after.

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job, JobSummary, Me } from "../../../apps/tech/src/api.ts";
import { keepCards, loadDay, loadJob } from "../../../apps/tech/src/lib/useDay.ts";
import { all, wipe } from "../../../apps/tech/src/store/db.ts";
import { deviceId, enrolled, keepMe } from "../../../apps/tech/src/store/device.ts";
import { keepJob, keptDay, keptJob, keptToFix } from "../../../apps/tech/src/store/jobs.ts";
import { frames, keepDoorFrame, keepFrame, queue, replay } from "../../../apps/tech/src/store/outbox.ts";
import { leaveSignedOut } from "../../../apps/tech/src/store/set-aside.ts";
import { accepted, TAKE } from "./tech-outbox-replay-fixtures.ts";

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await wipe();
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
    expect(await replay()).toMatchObject({ stopped: "signed-out" });
    expect(await frames()).toEqual([]);

    await queue("check_in", JOB, { lat: 28, lng: 77, accuracy_m: 5, at: "2030-09-02T04:00:00.000Z" });
    clearedBefore("/checkin", {});
    expect(await replay()).toMatchObject({ stopped: "signed-out" });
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

/** Time gone by, with the turns the store itself needs to answer between. */
async function after(ms: number): Promise<void> {
  const turns = async () => {
    for (let at = 0; at < 40; at += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  await turns();
  await vi.advanceTimersByTimeAsync(ms);
  await turns();
}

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
