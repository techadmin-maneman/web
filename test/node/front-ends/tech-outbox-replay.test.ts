// The outbox sending what the phone holds (apps/tech/src/store/outbox.ts), on
// an IndexedDB that runs in Node and an API faked at fetch. The ordering rules
// themselves are test/node/front-ends/tech-outbox.test.ts; this is the store and the
// sending around them.

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onSessionEnded } from "../../../apps/tech/src/api.ts";
import { put, update, wipe } from "../../../apps/tech/src/store/db.ts";
import type { Job } from "../../../apps/tech/src/api.ts";
import { keepJob, keptArrival, keptJob } from "../../../apps/tech/src/store/jobs.ts";
import {
  correct,
  events,
  frames,
  held,
  keepDoorFrame,
  keepFrame,
  queue,
  replay,
  STUCK,
  unsentJobs,
} from "../../../apps/tech/src/store/outbox.ts";
import { MOST_TRIES } from "../../../apps/tech/src/store/replay.ts";
import { noOnes, settleFirst } from "../../../apps/tech/src/store/settled.ts";
import { api, accepted, TAKE, answerPhotos } from "./tech-outbox-replay-fixtures.ts";

afterEach(async () => {
  vi.unstubAllGlobals();
  await wipe();
});

describe("sending what the phone holds", () => {
  it("sends each write oldest first, with its own event ID, and lets it go once it lands", async () => {
    const start = await queue("start", "a", null);
    const checklist = await queue("checklist", "a", { done: [] });
    const sent = api(() => accepted);

    expect(await replay()).toMatchObject({ sent: 2, stopped: null });
    expect(sent.map((call) => call.url)).toEqual(["/api/tech/jobs/a/start", "/api/tech/jobs/a/checklist"]);
    expect(sent.map((call) => call.eventId)).toEqual([start.id, checklist.id]);
    expect(await events()).toEqual([]);
  });

  it("waits longer after each failure at the API’s end while other jobs go on, and stops as stuck after its tries", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2030-09-01T04:00:00.000Z"));
    await queue("start", "a", null);
    await queue("start", "b", null);
    const failing = { status: 500, json: { error: { code: "internal_error", request_id: "r", fields: [] } } };
    const sent = api((_method, url) => (url.startsWith("/api/tech/jobs/a/") ? failing : accepted));

    await replay();
    let [waiting] = await events();
    expect(waiting).toMatchObject({ job_id: "a", attempts: 1, state: "waiting" });
    expect(waiting?.next_at ?? 0).toBeGreaterThan(Date.now());
    expect(sent.map((call) => call.url)).toContain("/api/tech/jobs/b/start");

    for (let tried = 2; tried <= MOST_TRIES; tried += 1) {
      vi.setSystemTime((waiting?.next_at ?? Date.now()) + 1);
      await replay();
      [waiting] = await events();
    }
    expect(waiting).toMatchObject({ job_id: "a", note: STUCK });
    expect(sent.filter((call) => call.url === "/api/tech/jobs/a/start")).toHaveLength(MOST_TRIES);
    vi.useRealTimers();
  });

  it("sends a stuck write again under its own event ID as it was, since it may be recorded, and else a new one", async () => {
    const close = { outcome: "partial", reason: "client_unwell" } as const;
    const { id, seq } = await queue("outcome", "a", close);
    const stick = () =>
      update("outbox", seq, (event) => event && { ...event, state: "refused", note: STUCK, attempts: MOST_TRIES });

    await stick();
    await correct(seq, { ...close });
    expect(await events()).toEqual([expect.objectContaining({ id, state: "waiting", note: null, attempts: 0 })]);

    await stick();
    await correct(seq, { outcome: "done" });
    const [changed] = await events();
    expect(changed).toMatchObject({ state: "waiting", body: { outcome: "done" } });
    expect(changed?.id).not.toBe(id);
  });

  it("sends a stuck set of photographs again under its own event ID too", async () => {
    const { id, seq } = await queue("before_photos", "a", { phase: "before" });
    await update("outbox", seq, (event) => event && { ...event, state: "refused", note: STUCK });
    await correct(seq, { phase: "before" });
    expect(await events()).toEqual([expect.objectContaining({ id, state: "waiting" })]);
  });

  it("keeps everything when there is no signal, to send later", async () => {
    await queue("start", "a", null);
    api(() => "offline");
    expect(await replay()).toMatchObject({ sent: 0, stopped: "offline" });
    expect(await events()).toHaveLength(1);
  });

  it("stops a job that was superseded and says what changed, and sends the other jobs", async () => {
    await queue("start", "a", null);
    await queue("start", "b", null);
    api((_method, url) =>
      url.includes("/a/")
        ? { status: 409, json: { error: { code: "superseded", request_id: "t", fields: ["technician"] } } }
        : accepted,
    );

    expect(await replay()).toMatchObject({ sent: 1, superseded: 1 });
    expect(await events()).toMatchObject([{ job_id: "a", state: "superseded", fields: ["technician"] }]);
  });

  // Open point 92: the API names the technician the job went to, by first name, and when ops moved it there.
  it("keeps whom a superseded job went to, and when, as the API said", async () => {
    await queue("start", "a", null);
    const moved = { technician: "Sameer", at: "2027-01-14T05:10:00.000Z" };
    api(() => ({
      status: 409,
      json: { error: { code: "superseded", request_id: "t", fields: ["technician"], moved } },
    }));

    await replay();
    expect(await events()).toMatchObject([{ job_id: "a", state: "superseded", fields: ["technician"], moved }]);
  });

  // The card read again is what says where the job went once it has locked again.
  it("reads a job moved to another time again, so the phone holds its new start", async () => {
    await queue("start", "a", null, "2030-09-20T10:30:00.000Z");
    const card = { id: "a", starts_at: "2030-09-21T03:30:00.000Z", client: null, partial_reasons: [] };
    const sent = api((method) =>
      method === "GET"
        ? { status: 200, json: card }
        : { status: 409, json: { error: { code: "superseded", request_id: "t", fields: ["time"] } } },
    );

    await replay();
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/start",
      // Once for whose it is (apps/tech/src/api.ts, askCard), and once for its new start.
      "GET /api/tech/jobs/a",
      "GET /api/tech/jobs/a",
    ]);
    expect(await keptJob("a")).toMatchObject({ starts_at: card.starts_at });
  });

  // The step left the outbox before the card was read again, and in between the checklist read the choice as unmade.
  it("keeps a one visit's choice on its card as its piece step lands, before the step leaves the outbox", async () => {
    await keepJob({ id: "a", one_visit: true, client_choice: null } as unknown as Job);
    await queue("piece", "a", { declined: true });
    api(() => accepted);

    await replay();
    expect(await events()).toEqual([]);
    expect(await keptJob("a")).toMatchObject({ client_choice: { declined: true } });
  });

  it("does not read again a job given to someone else", async () => {
    await queue("start", "a", null);
    const sent = api(() => ({
      status: 409,
      json: { error: { code: "superseded", request_id: "t", fields: ["technician"] } },
    }));
    await replay();
    expect(sent.map((call) => call.method)).toEqual(["POST"]);
  });

  it("keeps a no-show sent before the wait ran as early, sends it no more, and the countdown goes on", async () => {
    await queue("no_show", "a", {});
    const sent = api(() => ({ status: 409, json: { error: { code: "too_early_to_close", request_id: "t" } } }));
    await replay();
    await replay();

    expect(sent.filter(({ method }) => method === "POST")).toHaveLength(1);
    expect(await events()).toEqual([expect.objectContaining({ kind: "no_show", state: "early" })]);
    expect(await held()).toEqual([]);
    expect(await unsentJobs()).toEqual(new Set());
  });

  it("keeps what a check-in measured, which no later call gives back", async () => {
    await queue("check_in", "a", { lat: 28.39, lng: 77.07 });
    const measured = {
      passed: true,
      distance_m: 40,
      radius_m: 200,
      checked_in_at: "t",
      wait_ends_at: null,
      accepted: null,
    };
    api(() => ({ status: 200, json: measured }));
    await replay();
    expect(await keptArrival("a")).toEqual(measured);
  });

  it("puts each photograph up before the set, and lets each go as it lands", async () => {
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["front"]) });
    await keepFrame({ jobId: "a", angle: "top", phase: "before", frame: new Blob(["top"]) });
    await queue("before_photos", "a", { phase: "before" });
    const sent = api((method, url) => {
      if (url.endsWith("/upload-url"))
        return { status: 201, json: { upload_url: "/api/tech/photos/t", expires_at: "" } };
      if (method === "PUT") return { status: 204 };
      return accepted;
    });

    expect(await replay()).toMatchObject({ sent: 1, stopped: null });
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      "POST /api/tech/jobs/a/photos",
    ]);
    expect(await frames()).toEqual([]);
  });

  it("puts each photograph’s thumbnail up after the photograph, and lets the pair go together", async () => {
    await keepFrame({
      jobId: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["small"]),
    });
    await queue("before_photos", "a", { phase: "before" });
    const sent = api(answerPhotos(() => ({ status: 204 })));

    expect(await replay()).toMatchObject({ sent: 1, stopped: null });
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      `PUT /api/tech/photos/t/small?take=${TAKE}`,
      "POST /api/tech/jobs/a/photos",
    ]);
    expect(await frames()).toEqual([]);
  });

  it("lets a thumbnail that will not go up go, and the set and the steps behind it land", async () => {
    await keepFrame({
      jobId: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["small"]),
    });
    await queue("before_photos", "a", { phase: "before" });
    await queue("checklist", "a", { done: [] });
    const sent = api(answerPhotos(() => "offline"));

    expect(await replay()).toMatchObject({ sent: 2, stopped: null });
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      `PUT /api/tech/photos/t/small?take=${TAKE}`,
      "POST /api/tech/jobs/a/photos",
      "POST /api/tech/jobs/a/checklist",
    ]);
    expect(await frames()).toEqual([]);
  });

  it("stops at a thumbnail’s 401, as at any call’s", async () => {
    await keepFrame({
      jobId: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["small"]),
    });
    await queue("before_photos", "a", { phase: "before" });
    api(answerPhotos(() => ({ status: 401, json: { error: { code: "session_required", request_id: "t" } } })));

    expect(await replay()).toMatchObject({ sent: 0, stopped: "signed-out" });
    expect(await frames()).toHaveLength(1);
  });

  it("sends only the thumbnail of a frame whose photograph an earlier build sent", async () => {
    await put("frames", {
      id: "a:before:front",
      job_id: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["small"]),
      take: TAKE,
      kept_at: 1,
    });
    await queue("before_photos", "a", { phase: "before" });
    const sent = api(answerPhotos(() => ({ status: 204 })));

    await replay();
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/photos/upload-url",
      `PUT /api/tech/photos/t/small?take=${TAKE}`,
      "POST /api/tech/jobs/a/photos",
    ]);
  });

  // WebKit loses the files of a record kept a second time.
  it("never keeps a photograph’s record again while it is sent", async () => {
    await keepFrame({
      jobId: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["small"]),
    });
    await queue("before_photos", "a", { phase: "before" });
    const keeping = vi.spyOn(IDBObjectStore.prototype, "put");
    api(answerPhotos(() => ({ status: 204 })));
    expect(await replay()).toMatchObject({ sent: 1 });
    const keptIn = (keeping.mock.contexts as IDBObjectStore[]).map((store) => store.name);
    keeping.mockRestore();
    expect(keptIn).not.toContain("frames");
  });

  it("tries again by itself half a minute after a photograph would not go up, while the app is in front", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("document", { visibilityState: "visible", querySelector: () => null });
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", "a", { phase: "before" });
    const answer = answerPhotos(() => ({ status: 204 }));
    api((method, url) => (method === "PUT" ? "offline" : answer(method, url)));
    expect(await replay()).toMatchObject({ sent: 0, stopped: "offline" });
    const sent = api(answer);
    await vi.waitFor(() => {
      expect(vi.getTimerCount()).toBeGreaterThan(0);
    });

    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => {
      expect(sent.at(-1)?.url).toBe("/api/tech/jobs/a/photos");
    });
    vi.useRealTimers();
  });

  it("waits half a minute for signal, though a write that failed before may go again sooner", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubGlobal("document", { visibilityState: "visible", querySelector: () => null });
    await queue("start", "a", null);
    api(() => ({ status: 500, json: { error: { code: "internal_error", request_id: "r", fields: [] } } }));
    await replay();
    vi.setSystemTime(Date.now() + 60_000);
    const sent = api(() => "offline");
    expect(await replay()).toMatchObject({ stopped: "offline" });

    await vi.advanceTimersByTimeAsync(29_000);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    vi.useRealTimers();
  });

  it("waits half a minute where the phone could not let go of what it sent, though its time to go again is past", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubGlobal("document", { visibilityState: "visible", querySelector: () => null });
    await queue("start", "a", null);
    api(() => ({ status: 500, json: { error: { code: "internal_error", request_id: "r", fields: [] } } }));
    await replay();
    vi.setSystemTime(Date.now() + 60_000);
    const sent = api(() => accepted);
    const kept = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
    await expect(replay()).rejects.toThrow("the store is gone");
    kept.mockRestore();
    // Read after the round has read when to go again.
    expect(await events()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(29_000);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(async () => {
      expect(await events()).toEqual([]);
    });
    expect(sent).toHaveLength(2);
    vi.useRealTimers();
  });

  it("sends nothing while nobody is signed in", async () => {
    await queue("start", "a", null);
    noOnes();
    const sent = api(() => accepted);
    expect(await replay()).toMatchObject({ sent: 0, stopped: "signed-out" });
    expect(sent).toEqual([]);
    await settleFirst(() => Promise.resolve());
  });

  it("goes on with the other jobs while one’s photograph will not go up", async () => {
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", "a", { phase: "before" });
    await queue("checklist", "a", { done: [] });
    await queue("start", "b", null);
    const answer = answerPhotos(() => ({ status: 204 }));
    const sent = api((method, url) => (method === "PUT" ? "offline" : answer(method, url)));

    expect(await replay()).toMatchObject({ sent: 1, stopped: "offline" });
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      "POST /api/tech/jobs/b/start",
    ]);
    expect(await events()).toMatchObject([
      { job_id: "a", kind: "before_photos", state: "waiting" },
      { job_id: "a", kind: "checklist", state: "waiting" },
    ]);
  });

  it("goes on with the other jobs while one’s photograph of the door will not go up", async () => {
    await keepDoorFrame("a", new Blob(["door"]));
    await queue("no_show", "a", {});
    await queue("start", "b", null);
    const sent = api((method, url) => {
      if (method === "PUT") return "offline";
      return url.endsWith("/upload-url")
        ? { status: 201, json: { upload_url: "/api/tech/door-photos/t", expires_at: "" } }
        : accepted;
    });

    expect(await replay()).toMatchObject({ sent: 1, stopped: "offline" });
    expect(sent.at(-1)?.url).toBe("/api/tech/jobs/b/start");
    expect(await events()).toMatchObject([{ job_id: "a", kind: "no_show", state: "waiting" }]);
    expect(await frames()).toHaveLength(1);
  });

  it("asks nothing more of anyone once a photograph’s link finds no signal", async () => {
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", "a", { phase: "before" });
    await queue("start", "b", null);
    const sent = api(() => "offline");

    expect(await replay()).toMatchObject({ sent: 0, stopped: "offline" });
    expect(sent.map((call) => call.url)).toEqual(["/api/tech/jobs/a/photos/upload-url"]);
  });

  // A link lives a quarter of an hour; a phone that slept between asking for it and sending ran past it.
  it("asks for a fresh link when the photograph's ran out, and the set lands", async () => {
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", "a", { phase: "before" });
    let lapsed = 1;
    const sent = api((method, url) => {
      if (method === "PUT" && lapsed > 0) {
        lapsed -= 1;
        return { status: 404, json: { error: { code: "not_found", request_id: "t" } } };
      }
      return answerPhotos(() => ({ status: 204 }))(method, url);
    });
    expect(await replay()).toMatchObject({ sent: 1, superseded: 0, stopped: null });
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      "POST /api/tech/jobs/a/photos",
    ]);
    expect(await frames()).toEqual([]);
  });

  it("asks for a fresh link when the thumbnail's ran out, and never reads it as the job having changed", async () => {
    await keepFrame({
      jobId: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["small"]),
    });
    await queue("before_photos", "a", { phase: "before" });
    let lapsed = 1;
    const sent = api(
      answerPhotos(() => {
        if (lapsed === 0) return { status: 204 };
        lapsed -= 1;
        return { status: 404, json: { error: { code: "not_found", request_id: "t" } } };
      }),
    );
    expect(await replay()).toMatchObject({ sent: 1, superseded: 0, stopped: null });
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST /api/tech/jobs/a/photos/upload-url",
      "PUT /api/tech/photos/t",
      `PUT /api/tech/photos/t/small?take=${TAKE}`,
      "POST /api/tech/jobs/a/photos/upload-url",
      `PUT /api/tech/photos/t/small?take=${TAKE}`,
      "POST /api/tech/jobs/a/photos",
    ]);
  });

  it("lets a thumbnail the API refuses go, and the set lands: the client app shows the photograph itself", async () => {
    await keepFrame({
      jobId: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["not small"]),
    });
    await queue("before_photos", "a", { phase: "before" });
    api(answerPhotos(() => ({ status: 422, json: { error: { code: "photo_invalid_file", request_id: "t" } } })));

    expect(await replay()).toMatchObject({ sent: 1, refused: 0, stopped: null });
    expect(await frames()).toEqual([]);
  });

  it("sends a frame kept before the phone made thumbnails without one", async () => {
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["front"]) });
    await queue("before_photos", "a", { phase: "before" });
    const sent = api(answerPhotos(() => ({ status: 204 })));
    await replay();
    expect(sent.filter((call) => call.url.includes("/small"))).toEqual([]);
  });

  it("sends no thumbnail when the photograph’s answer names no take, as an API from before thumbnails answers", async () => {
    await keepFrame({
      jobId: "a",
      angle: "front",
      phase: "before",
      frame: new Blob(["front"]),
      small: new Blob(["small"]),
    });
    await queue("before_photos", "a", { phase: "before" });
    const sent = api((method, url) => {
      if (url.endsWith("/upload-url")) {
        return { status: 201, json: { upload_url: "/api/tech/photos/t", small_upload_url: "", expires_at: "" } };
      }
      return method === "PUT" ? { status: 204 } : accepted;
    });
    expect(await replay()).toMatchObject({ sent: 1, stopped: null });
    expect(sent.filter((call) => call.url.includes("/small"))).toEqual([]);
    expect(await frames()).toEqual([]);
  });

  it("stops at a 401, keeps the queue, and tells the app the session has ended", async () => {
    await queue("start", "a", null);
    const heard: string[] = [];
    const stop = onSessionEnded((code) => heard.push(code));
    api(() => ({ status: 401, json: { error: { code: "device_revoked", request_id: "t" } } }));

    expect(await replay()).toMatchObject({ sent: 0, stopped: "signed-out" });
    expect(heard).toEqual(["device_revoked"]);
    stop();
  });
});

describe("one tap, one write", () => {
  it("queues a step once, however many times it is tapped", async () => {
    const first = await queue("start", "a", null);
    const second = await queue("start", "a", null);
    expect(second.id).toBe(first.id);
    expect(await events()).toHaveLength(1);
  });

  it("keeps one frame for each angle: a second of the same angle replaces the first", async () => {
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["one"]) });
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["two"]) });
    await keepFrame({ jobId: "a", angle: "front", phase: "after", frame: new Blob(["after"]) });
    expect((await frames()).map((frame) => `${frame.phase}-${frame.angle}`).sort()).toEqual([
      "after-front",
      "before-front",
    ]);
  });
});

describe("queuing a step", () => {
  // Two screens queuing at once both found nothing waiting, and both added one.
  it("keeps one when two screens queue the same step at once", async () => {
    await Promise.all([queue("start", "a", null), queue("start", "a", null)]);
    expect(await events()).toEqual([expect.objectContaining({ kind: "start", state: "waiting" })]);
  });
});

describe("the jobs with work still on the phone", () => {
  it("names each job with a queued write or a photograph not yet up", async () => {
    await queue("start", "a", null);
    await keepFrame({ jobId: "b", angle: "front", phase: "before", frame: new Blob(["front"]) });
    expect(await unsentJobs()).toEqual(new Set(["a", "b"]));
  });

  it("names none for a photograph of a patch alone, until the close it goes with is queued", async () => {
    await keepFrame({ jobId: "a", angle: "hair", phase: "after", frame: new Blob(["patch"]), of_patch: true });
    expect(await unsentJobs()).toEqual(new Set());
    await queue("outcome", "a", { outcome: "partial", reason: "cannot_service", cannot_service: true });
    expect(await unsentJobs()).toEqual(new Set(["a"]));
  });
});
