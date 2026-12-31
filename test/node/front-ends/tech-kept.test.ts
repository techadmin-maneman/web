// What the technician's phone keeps of the API, and for how long
// (apps/tech/src/store/jobs.ts, apps/tech/src/lib/useDay.ts): today's and
// tomorrow's jobs and cards, and any job whose work has not reached us, and
// nothing a 401 has taken away. Also the device's own records
// (apps/tech/src/store/device.ts) and the promise to keep them
// (apps/tech/src/store/persist.ts).

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckIn, Job, JobSummary, Me } from "../../../apps/tech/src/api.ts";
import { keepCards, loadDay, loadJob } from "../../../apps/tech/src/lib/useDay.ts";
import { dayAfter, todayInIndia } from "../../../apps/tech/src/lib/when.ts";
import { all, deviceRecord, wipe } from "../../../apps/tech/src/store/db.ts";
import { deviceId, enrolled, enrolledAt, keepMe, keptMe } from "../../../apps/tech/src/store/device.ts";
import {
  forgetOld,
  keepArrival,
  keepCalled,
  keepClosed,
  keepDay,
  keepJob,
  keepLanded,
  keptArrival,
  keptCalled,
  keptClosed,
  keptDay,
  keptJob,
  keptJobs,
  keptNames,
  keptPhotographed,
  keptStates,
  keepPhotographed,
  keepWhatLanded,
} from "../../../apps/tech/src/store/jobs.ts";
import { dropOtherAsk } from "../../../apps/tech/src/store/fit-asks.ts";
import { frames, keepFrame, queue } from "../../../apps/tech/src/store/outbox.ts";
import { askToKeep } from "../../../apps/tech/src/store/persist.ts";
import {
  eighthRelease,
  eleventhRelease,
  thirteenthRelease,
  fourteenthRelease,
  fifteenthRelease,
  twelfthRelease,
  firstRelease,
  ninthRelease,
  seventhRelease,
  tenthRelease,
  sixthRelease,
  thirdRelease,
} from "./tech-first-release.ts";

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await wipe();
});

const TODAY = todayInIndia();
const TOMORROW = dayAfter(TODAY);
const LAST_WEEK = "2020-01-01";

const summary = (id: string, date: string) =>
  ({
    id,
    day: date === TODAY ? "today" : "tomorrow",
    date,
    starts_at: `${date}T04:00:00.000Z`,
    arrives_by: `${date}T04:30:00.000Z`,
    ends_at: null,
    window_label: "morning",
    type: "service",
    one_visit: false,
    service: null,
    sector: "Sector 65",
    status: "scheduled",
    badge: "prepaid",
    slots: 1,
    minutes: 90,
    unlocked: true,
    unlocks_at: `${date}T00:00:00.000Z`,
    client_name: null,
    progress: { started_at: null, outcome: null },
    address: null,
    next: null,
    drive_minutes: null,
    drive_km: null,
    leave_by: null,
  }) as JobSummary;

const card = (id: string, date: string) =>
  ({
    ...summary(id, date),
    address: {
      line1: "Tower C",
      line2: null,
      building: null,
      tower: null,
      floor: null,
      flat: null,
      landmark: null,
      locality: "Sector 65",
      city: "Gurgaon",
      pincode: "122018",
      lat: null,
      lng: null,
    },
    access_notes: "Gate code 4417",
    client: { name: `Client ${id}`, mobile: "+919810000000", note: null, whatsapp: true },
    progress: {
      checked_in_at: null,
      wait_ends_at: null,
      distance_m: null,
      started_at: null,
      steps_done: [],
      outcome: null,
    },
    no_show_wait_min: 15,
    checkin_radius_m: 200,
    checkin_from: `${date}T03:00:00.000Z`,
    pieces: [],
    last_visit: null,
    reminder: null,
    steps: ["before_photos", "checklist", "consumables", "after_photos", "outcome"],
    checklist: [],
    checklist_if_declined: [],
    partial_reasons: [],
    lost_reasons: [],
    not_fitted_reasons: [],
    failure_reasons: [],
    consumables: [],
    kit_hair_systems: [],
    products: [],
    payment_link: null,
    discount_code: null,
    client_choice: null,
    profile: null,
    birth_year: null,
    client_alerts: [],
    handoff: null,
    sent_back: [],
    reschedule_asked: null,
    sign_off: null,
    pay_before_fit: false,
    fit_approval: null,
    own_patch: null,
    may_be_service: false,
    advance: null,
    current_patch: null,
    service_every: null,
    client_visits: { count: 0, first: null },
    booked_via: null,
  }) as Job;

const arrival = {
  passed: true,
  distance_m: 40,
  radius_m: 200,
  checked_in_at: "",
  wait_ends_at: null,
  accepted: null,
} as CheckIn;

/** The API, as fetch sees it: each path answers what the test says, and anything else as if there were no signal. */
function api(answers: Record<string, { status: number; json?: unknown }>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    asked.push(url);
    const answer = answers[url];
    if (answer === undefined) return Promise.reject(new TypeError("Failed to fetch"));
    const body = answer.json === undefined ? null : JSON.stringify(answer.json);
    return Promise.resolve(
      new Response(body, { status: answer.status, headers: { "Content-Type": "application/json" } }),
    );
  });
  return asked;
}

const revoked = { status: 401, json: { error: { code: "device_revoked", request_id: "test" } } };

describe("what the phone lets go of", () => {
  it("keeps today’s and tomorrow’s lists, and the card, arrival and close-out of each job in them", async () => {
    await keepDay(TODAY, [summary("a", TODAY)]);
    await keepDay(TOMORROW, [summary("b", TOMORROW)]);
    await keepJob(card("a", TODAY));
    await keepJob(card("b", TOMORROW));
    await keepArrival("a", arrival);
    await keepClosed("a", 1);

    await forgetOld(TODAY, new Set());

    expect(await keptDay(TODAY)).toHaveLength(1);
    expect(await keptDay(TOMORROW)).toHaveLength(1);
    expect(await keptJob("a")).not.toBeNull();
    expect(await keptJob("b")).not.toBeNull();
    expect(await keptArrival("a")).not.toBeNull();
    expect(await keptClosed("a")).toBe(1);
  });

  it("lets go of an older day, and of every card no list names, with its arrival and close-out", async () => {
    await keepDay(LAST_WEEK, [summary("old", LAST_WEEK)]);
    await keepDay(TODAY, [summary("a", TODAY)]);
    await keepJob(card("old", LAST_WEEK));
    await keepArrival("old", arrival);
    await keepClosed("old", 1);

    await forgetOld(TODAY, new Set());

    expect(await keptDay(LAST_WEEK)).toBeNull();
    expect(await keptJob("old")).toBeNull();
    expect(await keptArrival("old")).toBeNull();
    expect(await keptClosed("old")).toBeNull();
    expect((await keptNames()).has("old")).toBe(false);
  });

  it("lets a photograph of a patch go with its card, and no other photograph", async () => {
    await keepDay(TODAY, [summary("a", TODAY)]);
    for (const jobId of ["a", "old"]) {
      await keepFrame({ jobId, angle: "hair", phase: "after", frame: new Blob(["patch"]), of_patch: true });
    }
    await keepFrame({ jobId: "old", angle: "front", phase: "before", frame: new Blob(["front"]) });

    await forgetOld(TODAY, new Set());

    expect((await frames()).map((frame) => frame.id).sort()).toEqual(["a:after:hair", "old:before:front"]);
  });

  it("keeps a job whose work has not reached us, whatever day it was", async () => {
    await keepJob(card("old", LAST_WEEK));
    await keepArrival("old", arrival);

    await forgetOld(TODAY, new Set(["old"]));

    expect(await keptJob("old")).not.toBeNull();
    expect(await keptArrival("old")).not.toBeNull();
  });
});

// The door's evidence and the check-in share one record: a check-in landing after the call and the photograph wrote
// over both, and the no-show's close then said neither.
describe("the door's record", () => {
  it("keeps the call and the photograph's time when the check-in lands after them", async () => {
    await keepCalled("a", 1_000);
    await keepPhotographed("a", 2_000);
    await keepArrival("a", arrival);

    expect(await keptCalled("a")).toBe(1_000);
    expect(await keptPhotographed("a")).toBe(2_000);
    expect(await keptArrival("a")).toEqual(arrival);
  });
});

// A job whose card locked again has no client left on the phone, and is still named by what it does hold.
describe("what the phone holds of each job", () => {
  it("is the card where there is one, else the day’s list, whether or not the card is open", async () => {
    const moved = { ...card("a", TOMORROW), starts_at: `${TOMORROW}T03:30:00.000Z`, client: null };
    await keepDay(TODAY, [summary("a", TODAY), summary("b", TODAY)]);
    await keepJob(moved);
    await keepJob(card("b", TODAY));

    const held = await keptJobs();
    expect(held.get("a")).toEqual({
      starts_at: moved.starts_at,
      type: "service",
      one_visit: false,
      sector: "Sector 65",
      client: null,
    });
    expect(held.get("b")).toMatchObject({ starts_at: `${TODAY}T04:00:00.000Z`, client: "Client b" });
  });

  it("names a job on the day’s list whose card the phone never fetched", async () => {
    await keepDay(TOMORROW, [{ ...summary("c", TOMORROW), unlocked: false }]);
    expect((await keptJobs()).get("c")).toMatchObject({ type: "service", sector: "Sector 65", client: null });
  });
});

describe("a day’s jobs", () => {
  it("comes from the API when there is signal, and is kept for the next basement", async () => {
    api({ [`/api/tech/jobs?date=${TODAY}`]: { status: 200, json: { date: TODAY, jobs: [summary("a", TODAY)] } } });
    expect(await loadDay(TODAY)).toMatchObject({ state: "loaded", fromPhone: false });
    expect(await keptDay(TODAY)).toHaveLength(1);
  });

  it("lets go of what is older each time a day arrives fresh", async () => {
    await keepDay(LAST_WEEK, [summary("old", LAST_WEEK)]);
    await keepJob(card("old", LAST_WEEK));
    api({ [`/api/tech/jobs?date=${TODAY}`]: { status: 200, json: { date: TODAY, jobs: [summary("a", TODAY)] } } });

    await loadDay(TODAY);

    expect(await keptDay(LAST_WEEK)).toBeNull();
    expect(await keptJob("old")).toBeNull();
  });

  it("does not let go of a job whose work is still on the phone", async () => {
    await keepJob(card("old", LAST_WEEK));
    await queue("checklist", "old", { done: [] });
    api({ [`/api/tech/jobs?date=${TODAY}`]: { status: 200, json: { date: TODAY, jobs: [] } } });

    await loadDay(TODAY);

    expect(await keptJob("old")).not.toBeNull();
  });

  // The cards were fetched one after another, so the last of a day's came seconds after the list.
  it("asks for every unlocked card at once, and keeps each one", async () => {
    const asked: string[] = [];
    const askedByEachAnswer: number[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      await new Promise((resolve) => setTimeout(resolve, 10));
      askedByEachAnswer.push(asked.length);
      const id = url.split("/").pop() ?? "";
      return new Response(JSON.stringify(card(id, TODAY)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const locked = { ...summary("c", TODAY), unlocked: false };

    await keepCards([summary("a", TODAY), summary("b", TODAY), locked]);

    expect(asked).toEqual(["/api/tech/jobs/a", "/api/tech/jobs/b"]);
    expect(askedByEachAnswer).toEqual([2, 2]);
    expect(await keptNames()).toEqual(
      new Map([
        ["a", "Client a"],
        ["b", "Client b"],
      ]),
    );
  });

  it("with no signal, is what the phone kept, and says so", async () => {
    await keepDay(TODAY, [summary("a", TODAY)]);
    api({});
    expect(await loadDay(TODAY)).toMatchObject({ state: "loaded", fromPhone: true });
  });

  // Tomorrow kept before the evening's lock still says its jobs are to come (ADR 0290), and a day kept before the
  // phone knew to keep that, as it always did.
  it("with no signal, says whether the list stood when it was kept", async () => {
    api({ [`/api/tech/jobs?date=${TOMORROW}`]: { status: 200, json: { date: TOMORROW, jobs: [], settled: false } } });
    await loadDay(TOMORROW);
    await keepDay(TODAY, [summary("a", TODAY)]);
    api({});
    expect(await loadDay(TOMORROW)).toMatchObject({ state: "loaded", fromPhone: true, settled: false });
    expect(await loadDay(TODAY)).toMatchObject({ state: "loaded", fromPhone: true, settled: true });
  });

  it("with the API having a bad minute, is what the phone kept", async () => {
    await keepDay(TODAY, [summary("a", TODAY)]);
    api({ [`/api/tech/jobs?date=${TODAY}`]: { status: 503 } });
    expect(await loadDay(TODAY)).toMatchObject({ state: "loaded", fromPhone: true });
  });

  it("never shows what the phone kept once the API has ended the session", async () => {
    await keepDay(TODAY, [summary("a", TODAY)]);
    api({ [`/api/tech/jobs?date=${TODAY}`]: revoked });
    expect(await loadDay(TODAY)).toEqual({ state: "failed", requestId: "test", gone: false });
  });

  it("still shows a fresh day that a full phone could not keep", async () => {
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("no room", "QuotaExceededError");
    });
    api({ [`/api/tech/jobs?date=${TODAY}`]: { status: 200, json: { date: TODAY, jobs: [summary("a", TODAY)] } } });
    expect(await loadDay(TODAY)).toMatchObject({ state: "loaded", fromPhone: false });
  });

  it("fails rather than wait for ever when the phone’s store will not open", async () => {
    vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("gone", "InvalidStateError");
    });
    api({});
    expect(await loadDay(TODAY)).toEqual({ state: "failed", requestId: null, gone: false });
  });

  // With no signal, the row of a job started since the list was kept lost its "In progress".
  it("keeps where a job stands as a write’s answer said, so the list says it with no signal", async () => {
    await keepDay(TODAY, [summary("a", TODAY), summary("b", TODAY)]);
    await keepLanded("a", { started_at: "2030-09-19T04:05:00.000Z", outcome: null });

    api({});
    const day = await loadDay(TODAY);
    const states = day.state === "loaded" ? day.value.map((job) => job.progress) : [];
    expect(states).toEqual([
      { started_at: "2030-09-19T04:05:00.000Z", outcome: null },
      { started_at: null, outcome: null },
    ]);
    expect((await keptStates()).get("a")).toEqual({
      started_at: "2030-09-19T04:05:00.000Z",
      outcome: null,
      arrived: false,
    });
  });

  it("says the phone checked in at a job, before or after the day that holds it is kept", async () => {
    await keepArrival("a", arrival);
    expect((await keptStates()).get("a")).toEqual({ started_at: null, outcome: null, arrived: true });
    await keepDay(TODAY, [summary("a", TODAY)]);
    expect((await keptStates()).get("a")).toMatchObject({ arrived: true });
  });

  it("kept by an earlier build, before the list said where a job stood, reads as begun on neither", async () => {
    const { progress: _none, ...earlier } = summary("a", TODAY);
    await firstRelease([{ id: `day:${TODAY}`, kind: "day", date: TODAY, jobs: [earlier] }]);

    expect((await keptDay(TODAY))?.[0]?.progress).toEqual({ started_at: null, outcome: null });
    expect((await keptStates()).get("a")).toEqual({ started_at: null, outcome: null, arrived: false });
  });

  it("kept before the list said how long each visit is, says nothing of it", async () => {
    const { minutes: _none, ...earlier } = summary("a", TODAY);
    await firstRelease([{ id: `day:${TODAY}`, kind: "day", date: TODAY, jobs: [earlier] }]);

    expect((await keptDay(TODAY))?.[0]?.minutes).toBeNull();
  });

  it.each([
    ["the signal goes", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["our end fails", () => Promise.resolve(Response.json({ error: { code: "unavailable" } }, { status: 503 }))],
    ["our end is busy", () => Promise.resolve(Response.json({ error: { code: "rate_limited" } }, { status: 429 }))],
  ])("overtaken by a write as it was answered, stands where %s before it is asked again", async (_why, second) => {
    await keepDay(TODAY, [summary("a", TODAY), summary("given away", TODAY)], true);
    let asked = 0;
    vi.stubGlobal("fetch", async () => {
      asked += 1;
      if (asked > 1) return second();
      await keepWhatLanded({ job_id: "a", kind: "check_in", body: null }, null, null);
      return Response.json({ date: TODAY, jobs: [summary("a", TODAY)], settled: true, sent_back: [] });
    });
    const day = await loadDay(TODAY);
    expect(asked).toBe(2);
    expect(day).toMatchObject({ state: "loaded", fromPhone: false, value: [{ id: "a" }] });
  });

  it.each(["done", "no_show"] as const)(
    "overtaken by a close as it was answered, and not answered again, says and keeps the visit closed: %s",
    async (outcome) => {
      const begun = `${TODAY}T04:05:00.000Z`;
      const kept = [summary("a", TODAY), summary("b", TODAY)];
      await keepDay(TODAY, kept, true);
      let asked = 0;
      vi.stubGlobal("fetch", async () => {
        asked += 1;
        if (asked > 1) throw new TypeError("Failed to fetch");
        await keepWhatLanded({ job_id: "a", kind: "outcome", body: null }, { started_at: begun, outcome });
        // The visit's photographs land after it, and say nothing of where it stands.
        await keepWhatLanded({ job_id: "a", kind: "after_photos", body: null }, null);
        return Response.json({ date: TODAY, jobs: kept, settled: true, sent_back: [] });
      });
      const closed = [
        { id: "a", progress: { started_at: begun, outcome } },
        { id: "b", progress: { outcome: null } },
      ];
      expect(await loadDay(TODAY)).toMatchObject({ state: "loaded", value: closed });
      expect(await keptDay(TODAY)).toMatchObject(closed);
    },
  );

  it("takes the API's word of a visit over what landed before it was asked, as one opened again by ops", async () => {
    await keepWhatLanded({ job_id: "a", kind: "outcome", body: null }, { started_at: null, outcome: "done" });
    let asked = 0;
    vi.stubGlobal("fetch", async () => {
      asked += 1;
      if (asked > 1) throw new TypeError("Failed to fetch");
      await keepWhatLanded({ job_id: "a", kind: "check_in", body: null }, null);
      return Response.json({ date: TODAY, jobs: [summary("a", TODAY)], settled: true, sent_back: [] });
    });
    expect(await loadDay(TODAY)).toMatchObject({ value: [{ id: "a", progress: { outcome: null } }] });
  });
});

describe("a job’s card", () => {
  it("with no signal, is the one the phone kept", async () => {
    await keepJob(card("a", TODAY));
    api({});
    expect(await loadJob("a")).toMatchObject({ state: "loaded", fromPhone: true });
  });

  // An answer to a read sent before a one visit's piece step landed carried no choice, and took back the one the phone
  // saw land; the checklist read it as unmade.
  it("keeps a one visit's landed choice over an answer that has none, and takes the API's where it has one", async () => {
    await keepJob({ ...card("a", TODAY), one_visit: true, client_choice: { declined: true } });
    api({ "/api/tech/jobs/a": { status: 200, json: { ...card("a", TODAY), one_visit: true, client_choice: null } } });
    expect(await loadJob("a")).toMatchObject({ state: "loaded", value: { client_choice: { declined: true } } });
    expect(await keptJob("a")).toMatchObject({ client_choice: { declined: true } });

    const chosen = { product: "natural" };
    api({ "/api/tech/jobs/a": { status: 200, json: { ...card("a", TODAY), one_visit: true, client_choice: chosen } } });
    expect(await loadJob("a")).toMatchObject({ value: { client_choice: chosen } });
  });

  // A read sent before a one visit's ask landed carried the approval before it (ADR 0358): the step drew "Send" again.
  it("keeps the ask the phone saw land over an answer from before it, and takes the API's once it is later", async () => {
    const ask = (asks: number, state: string) => ({
      state,
      product: "natural",
      asks,
      asked_at: "2026-11-12T07:00:00.000Z",
      answered_at: null,
      paid_at: null,
    });
    const oneVisit = { ...card("a", TODAY), one_visit: true, pay_before_fit: true };
    await keepJob(oneVisit);
    await keepWhatLanded({ job_id: "a", kind: "fit_approval", body: { product: "natural" } }, null, ask(2, "asked"));
    api({ "/api/tech/jobs/a": { status: 200, json: { ...oneVisit, fit_approval: ask(1, "not_this_one") } } });
    expect(await loadJob("a")).toMatchObject({ value: { fit_approval: { asks: 2, state: "asked" } } });

    api({ "/api/tech/jobs/a": { status: 200, json: { ...oneVisit, fit_approval: ask(2, "paid") } } });
    expect(await loadJob("a")).toMatchObject({ value: { fit_approval: { asks: 2, state: "paid" } } });
  });

  it("reads a card the phone kept before the approval was on it, taking the API's", async () => {
    const { fit_approval: _none, ...before } = { ...card("a", TODAY), one_visit: true, pay_before_fit: true };
    await keepJob(before as Parameters<typeof keepJob>[0]);
    const approval = { state: "asked", product: "natural", asks: 1, asked_at: "2026-11-12T07:00:00.000Z" };
    const asked = { ...approval, answered_at: null, paid_at: null, refunded: false };
    api({ "/api/tech/jobs/a": { status: 200, json: { ...before, fit_approval: null } } });
    expect(await loadJob("a")).toMatchObject({ value: { fit_approval: null } });
    await keepJob(before as Parameters<typeof keepJob>[0]);
    api({ "/api/tech/jobs/a": { status: 200, json: { ...before, fit_approval: asked } } });
    expect(await loadJob("a")).toMatchObject({ value: { fit_approval: { asks: 1, state: "asked" } } });
  });

  it("asks the client for the hair system chosen last, where the phone still held the ask for another", async () => {
    await dropOtherAsk("a", { product: "standard" });
    await queue("fit_approval", "a", { product: "natural" });
    await dropOtherAsk("a", { product: "natural" });
    await queue("fit_approval", "a", { product: "natural" });
    expect((await all("outbox")).map((event) => event.body)).toEqual([{ product: "natural" }]);

    await dropOtherAsk("a", { product: "standard" });
    await queue("fit_approval", "a", { product: "standard" });
    expect((await all("outbox")).map((event) => event.body)).toEqual([{ product: "standard" }]);
  });

  it("is never read from the phone after a 401, which ends the session", async () => {
    await keepJob(card("a", TODAY));
    api({ "/api/tech/jobs/a": revoked });
    expect(await loadJob("a")).toEqual({ state: "failed", requestId: "test", gone: false });
  });

  it("is not read from the phone when the API says the job is not this technician’s, which no retry mends", async () => {
    await keepDay(TODAY, [summary("a", TODAY)]);
    await keepJob(card("a", TODAY));
    api({ "/api/tech/jobs/a": { status: 404, json: { error: { code: "not_found", request_id: "test" } } } });
    expect(await loadJob("a")).toEqual({ state: "failed", requestId: "test", gone: true });
    // Its copies go from the store itself, the card first and its row last.
    await vi.waitFor(async () => {
      expect(await all("days")).toMatchObject([{ jobs: [] }]);
    });
    expect(await all("cards")).toEqual([]);
  });

  // Kept by a build from before ops set the job sheet and the consumables (docs/decisions/0087-consumables-and-stock.md):
  // its reasons were ids alone and it carried no consumables. With no signal after the update, it still closes.
  it("kept by an earlier build, is read in today’s shape: each reason worded, and no consumables", async () => {
    const { consumables: _none, ...earlier } = card("a", TODAY);
    await firstRelease([
      { id: "a", kind: "job", job: { ...earlier, partial_reasons: ["piece_not_ready", "client_unwell"] } },
    ]);

    const kept = await keptJob("a");
    expect(kept?.partial_reasons).toEqual([
      { id: "piece_not_ready", label: "Piece not ready" },
      { id: "client_unwell", label: "Client unwell" },
    ]);
    expect(kept?.consumables).toEqual([]);
  });

  it("kept before a one visit’s code was on the card, reads as having none, so the outcome asks", async () => {
    const { discount_code: _none, ...earlier } = card("a", TODAY);
    await firstRelease([{ id: "a", kind: "job", job: earlier }]);
    expect((await keptJob("a"))?.discount_code).toBeNull();
  });

  it("kept before a one visit’s choice was on the card, knows none, and runs the whole checklist", async () => {
    const whole = [{ id: "scalp_checked", label: "Scalp checked" }];
    const {
      checklist_if_declined: _list,
      client_choice: _choice,
      ...earlier
    } = { ...card("a", TODAY), checklist: whole };
    await firstRelease([{ id: "a", kind: "job", job: earlier }]);
    const kept = await keptJob("a");
    expect(kept?.client_choice).toBeNull();
    expect(kept?.checklist_if_declined).toEqual(whole);
  });

  it("kept before the card carried the visit’s length and the check-in radius, says neither", async () => {
    const { minutes: _length, checkin_radius_m: _radius, ...earlier } = card("a", TODAY);
    await firstRelease([{ id: "a", kind: "job", job: earlier }]);
    const kept = await keptJob("a");
    expect(kept?.minutes).toBeNull();
    expect(kept?.checkin_radius_m).toBeNull();
  });

  it("kept before the card carried why a client may not go ahead, has no reason to offer", async () => {
    const { lost_reasons: _none, ...earlier } = card("a", TODAY);
    await thirdRelease([{ ...earlier, v: 2 }]);
    expect((await keptJob("a"))?.lost_reasons).toEqual([]);
  });
});

describe("a day and a card kept before jobs carried their arrival window", () => {
  it("arrive within the half hour after the start, with no address on the row and no next job", async () => {
    const { arrives_by: _row, address: _address, next: _next, ...row } = summary("a", TODAY);
    const { arrives_by: _card, ...earlier } = card("a", TODAY);
    await sixthRelease({ days: [{ date: TODAY, jobs: [row], v: 2 }], cards: [{ ...earlier, v: 2 }] });
    const [kept] = (await keptDay(TODAY)) ?? [];
    expect(kept).toMatchObject({ arrives_by: `${TODAY}T04:30:00.000Z`, address: null, next: null });
    expect((await keptJob("a"))?.arrives_by).toBe(`${TODAY}T04:30:00.000Z`);
  });
});

describe("a hair profile kept before the head was measured in inches", () => {
  const inCentimetres = { norwood_stage: "IV", head_circumference_cm: 57.5, front_to_nape_cm: null, base_width_in: 8 };
  const inInches = { norwood_stage: "IV", head_circumference_in: 22.6, front_to_nape_in: null, base_width_in: 8 };

  it("is put in inches on a card, in a form half filled in and in a write still to send", async () => {
    const profile = { id: "v1", recorded_at: "2026-11-01T00:00:00.000Z", fit: inCentimetres, history: null };
    const figures = { head_circumference_cm: "57.5", front_to_nape_cm: "", ear_to_ear_cm: "3x", base_width_in: "8" };
    await seventhRelease({
      cards: [{ ...card("a", TODAY), profile, v: 2 }],
      device: [{ key: "profile_draft", job_id: "a", page: "measure", fit: { choices: {}, figures }, history: {} }],
      outbox: [{ id: "e1", job_id: "a", kind: "profile", body: { fit: inCentimetres, history: null, based_on: "v1" } }],
    });

    expect((await keptJob("a"))?.profile?.fit).toEqual(inInches);
    expect((await deviceRecord("profile_draft"))?.fit.figures).toEqual({
      head_circumference_in: "22.6",
      front_to_nape_in: "",
      ear_to_ear_in: "3x",
      base_width_in: "8",
    });
    const [queued] = await all("outbox");
    expect(queued?.body).toEqual({ fit: inInches, history: null, based_on: "v1" });
  });

  it("keeps the inches a card already gave beside the centimetres", async () => {
    const both = { ...inInches, head_circumference_in: 22.7, head_circumference_cm: 57.5 };
    const profile = { id: "v1", recorded_at: "2026-11-01T00:00:00.000Z", fit: both, history: null };
    await seventhRelease({ cards: [{ ...card("a", TODAY), profile, v: 2 }], device: [], outbox: [] });
    expect((await keptJob("a"))?.profile?.fit).toMatchObject({ head_circumference_in: 22.7 });
    expect((await keptJob("a"))?.profile?.fit).not.toHaveProperty("head_circumference_cm");
  });
});

describe("a card kept several builds back", () => {
  it("takes every step's change in one upgrade: its arrival window and its profile in inches", async () => {
    const { arrives_by: _card, ...earlier } = card("a", TODAY);
    const fit = { norwood_stage: "IV", head_circumference_cm: 57.5, base_width_in: 8 };
    const profile = { id: "v1", recorded_at: "2026-11-01T00:00:00.000Z", fit, history: null };
    await sixthRelease({ days: [], cards: [{ ...earlier, profile, v: 2 }] });
    expect(await keptJob("a")).toMatchObject({
      arrives_by: `${TODAY}T04:30:00.000Z`,
      profile: { fit: { norwood_stage: "IV", head_circumference_in: 22.6, base_width_in: 8 } },
    });
  });
});

describe("a day kept before its rows carried their drive", () => {
  it("says no drive and no time to leave until the day is read again", async () => {
    const { drive_minutes: _drive, leave_by: _leave, ...row } = summary("a", TODAY);
    await eighthRelease([{ date: TODAY, jobs: [row], v: 2 }]);
    const [kept] = (await keptDay(TODAY)) ?? [];
    expect(kept).toMatchObject({ drive_minutes: null, leave_by: null });
  });
});

describe("a card kept before it carried the client's alerts", () => {
  it("says none, and no note left for the visit, until the card is read again", async () => {
    const { client_alerts: _alerts, handoff: _handoff, ...earlier } = card("a", TODAY);
    await ninthRelease([{ ...earlier, v: 2 }]);
    expect(await keptJob("a")).toMatchObject({ client_alerts: [], handoff: null });
  });
});

describe("a card kept before it carried the steps ops sent back", () => {
  it("says none were, until the card is read again", async () => {
    const { sent_back: _sentBack, ...earlier } = card("a", TODAY);
    await tenthRelease([{ ...earlier, v: 2 }]);
    expect(await keptJob("a")).toMatchObject({ sent_back: [] });
  });
});

describe("what the build before the asks of ops kept", () => {
  it("reads a card with no ask to reschedule, until the card is read again", async () => {
    const { reschedule_asked: _asked, ...earlier } = card("a", TODAY);
    await eleventhRelease([{ ...earlier, v: 2 }]);
    expect(await keptJob("a")).toMatchObject({ reschedule_asked: null });
  });

  it("reads who is signed in with no grade, city or number, until they are read again", async () => {
    const before = { name: "Imran Qureshi", first_name: "Imran", initials: "IQ", device: { device_id: "x" } };
    await eleventhRelease([], before);
    expect(await keptMe()).toMatchObject({ name: "Imran Qureshi", grade: null, city: null, mobile: null });
  });
});

describe("the device", () => {
  const me = {
    name: "Imran Qureshi",
    first_name: "Imran",
    initials: "IQ",
    device: { device_id: "x", label: null, enrolled_at: "" },
  } as Me;

  it("makes its ID once, and keeps it", async () => {
    const first = await deviceId();
    expect(await deviceId()).toBe(first);
  });

  it("enrols a new ID after a wipe, so a revoked phone never revives its old one", async () => {
    const first = await deviceId();
    await wipe();
    expect(await deviceId()).not.toBe(first);
  });

  it("records when the backend accepted it, and who is signed in", async () => {
    await deviceId();
    expect(await enrolledAt()).toBeNull();
    await enrolled(1234);
    await keepMe(me);
    expect(await enrolledAt()).toBe(1234);
    expect(await keptMe()).toEqual(me);
    expect((await all("device")).length).toBe(2);
  });
});

describe("the promise to keep the store", () => {
  it("is asked once and remembered when the phone grants it", async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    vi.stubGlobal("navigator", { storage: { persist } });
    expect(await askToKeep()).toBe("granted");
    expect(await askToKeep()).toBe("granted");
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("is asked again on the next start when the phone refused, since a refusal can turn", async () => {
    const persist = vi.fn(() => Promise.resolve(false));
    vi.stubGlobal("navigator", { storage: { persist } });
    expect(await askToKeep()).toBe("refused");
    expect(await askToKeep()).toBe("refused");
    expect(persist).toHaveBeenCalledTimes(2);
  });

  it("is unknown on a browser with nothing to ask", async () => {
    vi.stubGlobal("navigator", {});
    expect(await askToKeep()).toBe("unknown");
  });
});

describe("what the build before the design pass kept", () => {
  it("reads a card with no count of the client's visits, and a day's row with no km, until read again", async () => {
    const { client_visits: _visits, ...earlierCard } = card("a", TODAY);
    const { drive_km: _km, ...earlierRow } = summary("a", TODAY);
    await twelfthRelease([{ ...earlierCard, v: 2 }], [{ date: TODAY, jobs: [earlierRow], v: 2 }]);
    expect(await keptJob("a")).toMatchObject({ client_visits: null });
    const [kept] = (await keptDay(TODAY)) ?? [];
    expect(kept).toMatchObject({ drive_km: null });
  });
});

describe("what the build before the design check's API side kept", () => {
  it("reads a card with no booking's source and no reasons not fitted, so Can't fit today asks none, until read again", async () => {
    const { booked_via: _via, not_fitted_reasons: _reasons, ...earlier } = card("a", TODAY);
    await thirteenthRelease([{ ...earlier, v: 2 }]);
    expect(await keptJob("a")).toMatchObject({ booked_via: null, not_fitted_reasons: [] });
  });
});

describe("what the build before the reasons a hair system failed kept", () => {
  it("reads a replacement's card with no failure reasons, so a piece off early asks none, until read again", async () => {
    const { failure_reasons: _reasons, ...earlier } = card("a", TODAY);
    await fourteenthRelease([{ ...earlier, v: 2 }]);
    expect(await keptJob("a")).toMatchObject({ failure_reasons: [] });
  });
});

describe("what the build before the client's own answers kept", () => {
  it("reads a card's profile as measured when it was recorded", async () => {
    const profile = { id: "v1", recorded_at: "2026-11-01T00:00:00.000Z", fit: {}, history: null };
    await fifteenthRelease([
      { ...card("a", TODAY), profile, v: 2 },
      { ...card("b", TODAY), v: 2 },
    ]);
    expect(await keptJob("a")).toMatchObject({ profile: { ...profile, measured_at: profile.recorded_at } });
    expect((await keptJob("b"))?.profile).toBeNull();
  });
});
