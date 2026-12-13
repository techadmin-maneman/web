// What a technician's phone keeps when ops switch them off (apps/tech/src/store/set-aside.ts): the work it has not
// sent, for seven days and for them alone, and nothing of a client's beyond that work.

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckIn, Job, JobSummary, Me } from "../../../apps/tech/src/api.ts";
import { clearing, deviceRecord, put, sameHands, wipe } from "../../../apps/tech/src/store/db.ts";
import { deviceId, keepMe, keptMe } from "../../../apps/tech/src/store/device.ts";
import { keepFinishAsk } from "../../../apps/tech/src/store/finish-asks.ts";
import { keepArrival, keepDay, keepJob, keptArrival, keptDay, keptJob } from "../../../apps/tech/src/store/jobs.ts";
import type { DeviceRecord } from "../../../apps/tech/src/store/records.ts";
import { events, frames, keepDoorFrame, keepFrame, queue } from "../../../apps/tech/src/store/outbox.ts";
import { leaveSignedOut, setAsideNoMore, settleSetAside } from "../../../apps/tech/src/store/set-aside.ts";
import * as jobs from "../../../apps/tech/src/store/jobs.ts";
import { noOnes, settleFirst } from "../../../apps/tech/src/store/settled.ts";

afterEach(async () => {
  vi.restoreAllMocks();
  await wipe();
  await settleFirst(() => Promise.resolve());
});

type ProfileDraft = Extract<DeviceRecord, { readonly key: "profile_draft" }>;

const IMRAN = "33333333-3333-4333-8333-333333333331";
const SAMEER = "33333333-3333-4333-8333-333333333332";
const JOB = "a0000000-0000-4000-8000-000000000001";
const DAY = "2030-09-02";
const SWITCHED_OFF_AT = Date.parse("2030-09-02T06:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

const me = (id: string) =>
  ({
    id,
    name: "Imran Qureshi",
    first_name: "Imran",
    initials: "IQ",
    device: { device_id: "phone", label: null, enrolled_at: "2030-09-01T04:00:00.000Z" },
  }) as Me;

/** A day on the phone: the list, a client's card, its check-in, and a step and a photograph not yet sent. */
async function aDaysWork(technicianId: string | null = IMRAN): Promise<string> {
  const phone = await deviceId();
  if (technicianId !== null) await keepMe(me(technicianId));
  await keepDay(DAY, [{ id: JOB, date: DAY } as JobSummary]);
  await keepJob({ id: JOB, client: { name: "Rohit Malhotra", mobile: "+919810000001", note: null } } as Job);
  await keepArrival(JOB, { passed: true, distance_m: 40 } as CheckIn);
  await queue("start", JOB, null);
  await keepFrame({ jobId: JOB, angle: "front", phase: "before", frame: new Blob(["frame"]) });
  return phone;
}

async function unsent() {
  return { steps: (await events()).length, photographs: (await frames()).length };
}

describe("when ops switch a technician off", () => {
  it("keeps the work their phone has not sent, and drops the clients' cards and who they are", async () => {
    const phone = await aDaysWork();

    expect(await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT })).toBe(true);

    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });
    expect(await keptDay(DAY)).toBeNull();
    expect(await keptJob(JOB)).toBeNull();
    expect(await keptMe()).toBeNull();
    // The check-in's distance is the work's own, and names no client.
    expect(await keptArrival(JOB)).not.toBeNull();
    // The same phone signs in again, so the session it opens is bound to the device ops know.
    expect(await deviceId()).toBe(phone);
  });

  it("wipes the phone whole when it had nothing unsent", async () => {
    const phone = await deviceId();
    await keepMe(me(IMRAN));
    await keepJob({ id: JOB, client: null } as unknown as Job);

    expect(await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT })).toBe(false);

    expect(await keptJob(JOB)).toBeNull();
    expect(await deviceId()).not.toBe(phone);
  });

  it("keeps it for who was signed in, on a phone with no room to keep who they are", async () => {
    await aDaysWork(null);

    expect(await leaveSignedOut("technician_inactive", { who: IMRAN, now: SWITCHED_OFF_AT })).toBe(true);

    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN });
  });

  it("wipes the phone whole when it cannot tell whose the work is", async () => {
    await aDaysWork(null);

    expect(await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT })).toBe(false);

    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
  });

  it("keeps it through a later sign-out for seven days, and then wipes it", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });

    expect(await leaveSignedOut("session_required", { now: SWITCHED_OFF_AT + 6 * DAY_MS })).toBe(true);
    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });

    expect(await leaveSignedOut("session_required", { now: SWITCHED_OFF_AT + 7 * DAY_MS })).toBe(false);
    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
  });

  it("does not start the seven days again when they are told a second time", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT + 5 * DAY_MS });

    expect(await leaveSignedOut("session_required", { now: SWITCHED_OFF_AT + 7 * DAY_MS })).toBe(false);
  });

  it("wipes it as they sign out themselves, though the phone never let go of the mark", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });
    await settleSetAside(IMRAN, SWITCHED_OFF_AT + DAY_MS);

    expect(await leaveSignedOut(null, { who: IMRAN, now: SWITCHED_OFF_AT + DAY_MS })).toBe(false);

    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
  });

  it("keeps another technician’s through the sign-out of one who was never given it", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });

    expect(await leaveSignedOut(null, { who: SAMEER, now: SWITCHED_OFF_AT + DAY_MS })).toBe(true);

    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN, at: SWITCHED_OFF_AT });
  });

  it("gives it seven days more where they are switched off again, or what is left where it cannot say so", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });
    await settleSetAside(IMRAN, SWITCHED_OFF_AT + DAY_MS);
    const again = { who: IMRAN, now: SWITCHED_OFF_AT + 5 * DAY_MS };

    const full = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("no room", "QuotaExceededError");
    });
    expect(await leaveSignedOut("technician_inactive", again)).toBe(true);
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN, at: SWITCHED_OFF_AT });

    full.mockRestore();
    expect(await leaveSignedOut("technician_inactive", again)).toBe(true);
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN, at: again.now });
    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });
  });

  it("wipes it all when ops revoke the phone", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });

    expect(await leaveSignedOut("device_revoked", { now: SWITCHED_OFF_AT + DAY_MS })).toBe(false);

    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
  });
});

describe("any other end of a session", () => {
  it("wipes the phone whole, as it always has", async () => {
    await aDaysWork();

    expect(await leaveSignedOut("session_required", { now: SWITCHED_OFF_AT })).toBe(false);
    expect(await leaveSignedOut(null, { now: SWITCHED_OFF_AT })).toBe(false);

    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
  });
});

describe("signing in again", () => {
  it("lets their own work go on once they are switched back on, and keeps it no longer than any other", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });

    await settleSetAside(IMRAN, SWITCHED_OFF_AT + 2 * DAY_MS);
    await keepMe(me(IMRAN));
    await setAsideNoMore(sameHands());

    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });
    // Set aside no more: a session that then ends wipes the phone whole.
    expect(await leaveSignedOut("session_required", { now: SWITCHED_OFF_AT + 3 * DAY_MS })).toBe(false);
  });

  it("still says whose it is until the phone says who they are, so the next technician is given none of it", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });

    // Theirs to go on with, but there was no room to keep who they are.
    await settleSetAside(IMRAN, SWITCHED_OFF_AT + DAY_MS);
    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN });

    await settleSetAside(SAMEER, SWITCHED_OFF_AT + DAY_MS);
    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
    expect(await deviceRecord("set_aside")).toBeNull();
  });

  it("goes on as theirs where the phone will not let go of the mark", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });

    expect(await settleSetAside(IMRAN, SWITCHED_OFF_AT + DAY_MS)).toBe(true);
    await setAsideNoMore(sameHands());

    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN });
  });

  it("drops it when someone else signs in on the phone", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });

    await settleSetAside(SAMEER, SWITCHED_OFF_AT + DAY_MS);

    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
    expect(await keptArrival(JOB)).toBeNull();
  });

  it("drops it when they sign in after the seven days", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });

    await settleSetAside(IMRAN, SWITCHED_OFF_AT + 8 * DAY_MS);

    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
  });

  it("shows, sends and adds to none of it where the store would not say whose it is, and drops it once it does", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });
    const refused = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
    const settle = () => settleSetAside(SAMEER, SWITCHED_OFF_AT + DAY_MS);

    await expect(settleFirst(settle)).rejects.toThrow("the store is gone");
    await expect(events()).rejects.toThrow("the store is gone");
    await expect(frames()).rejects.toThrow("the store is gone");
    await expect(queue("start", JOB, null)).rejects.toThrow("the store is gone");
    const frame = new Blob(["frame"]);
    await expect(keepFrame({ jobId: JOB, angle: "top", phase: "before", frame })).rejects.toThrow("the store is gone");
    await expect(keepDoorFrame(JOB, frame)).rejects.toThrow("the store is gone");

    // The first write since is Sameer's own, and it is what stays.
    refused.mockRestore();
    const own = await queue("start", "b0000000-0000-4000-8000-000000000001", null);
    expect((await events()).map((event) => event.seq)).toEqual([own.seq]);
    expect(await frames()).toEqual([]);
  });

  it("reads nothing the phone keeps of the jobs until it is settled whose they are", async () => {
    await aDaysWork();
    clearing();
    const gone = () => Promise.reject(new Error("the store is gone"));
    await expect(settleFirst(gone)).rejects.toThrow("the store is gone");
    const readers = Object.entries(jobs).filter(([name]) => name.startsWith("kept"));
    expect(readers.length).toBeGreaterThan(9);
    for (const [name, read] of readers) {
      await expect((read as (of: string) => Promise<unknown>)(DAY), name).rejects.toThrow("the store is gone");
    }
  });

  it("leaves what was set aside to whoever signs in next, where its owner’s sign-in was never settled", async () => {
    await aDaysWork();
    await leaveSignedOut("technician_inactive", { now: SWITCHED_OFF_AT });
    const gone = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
    const theirs = () => settleSetAside(IMRAN, SWITCHED_OFF_AT + DAY_MS);
    await expect(settleFirst(theirs)).rejects.toThrow("the store is gone");

    // They sign out, and the phone will not be wiped.
    noOnes();
    gone.mockRestore();
    await expect(events()).rejects.toThrow("nobody is signed in");
    await expect(queue("start", JOB, null)).rejects.toThrow("nobody is signed in");
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN });

    await settleFirst(() => settleSetAside(SAMEER, SWITCHED_OFF_AT + DAY_MS));
    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
  });

  it("settles it once, and for whoever signed in last", async () => {
    const answers: { fail: () => void }[] = [];
    const slow = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          answers.push({
            fail: () => {
              reject(new Error("the store is gone"));
            },
          });
        }),
    );
    const quick = vi.fn(() => Promise.resolve());

    const first = settleFirst(slow);
    await settleFirst(quick);
    answers[0]?.fail();
    await expect(first).rejects.toThrow("the store is gone");
    await events();
    await frames();

    expect(slow).toHaveBeenCalledOnce();
    expect(quick).toHaveBeenCalledOnce();
  });

  it("changes nothing on their own phone with nothing set aside", async () => {
    await aDaysWork();

    await settleSetAside(IMRAN, SWITCHED_OFF_AT);

    expect(await unsent()).toEqual({ steps: 1, photographs: 1 });
    expect(await keptMe()).toMatchObject({ id: IMRAN });
  });

  it("drops all another technician left where the phone would not be wiped, but for the phone’s own ID", async () => {
    const phone = await aDaysWork();
    await keepFinishAsk(JOB, "ops_call", sameHands());
    await put("device", { key: "checklist_draft", job_id: JOB, done: ["fold"] });
    await put("device", { key: "options_draft", job_id: JOB, picked: "standard" });
    const drafts = { fit: {}, history: { skin: "eczema" } } as unknown as Pick<ProfileDraft, "fit" | "history">;
    await put("device", { key: "profile_draft", job_id: JOB, page: "ask", ...drafts });

    await settleSetAside(SAMEER, SWITCHED_OFF_AT);

    expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
    expect(await keptJob(JOB)).toBeNull();
    for (const key of ["me", "finish_asks", "profile_draft", "checklist_draft", "options_draft"] as const) {
      expect(await deviceRecord(key), key).toBeNull();
    }
    expect(await deviceId()).toBe(phone);
  });

  it.each(["outbox", "cards", "finish_asks", "profile_draft", "me"])(
    "drops the rest at the next ask where the store stopped at %s",
    async (stopsAt) => {
      await aDaysWork();
      await keepFinishAsk(JOB, "ops_call", sameHands());
      await put("device", { key: "profile_draft", job_id: JOB, page: "ask", fit: {}, history: {} } as ProfileDraft);
      const stopping = (of: "clear" | "delete") => {
        const real = Reflect.get(IDBObjectStore.prototype, of) as (key: unknown) => IDBRequest<undefined>;
        return vi.spyOn(IDBObjectStore.prototype, of).mockImplementation(function (this: IDBObjectStore, key) {
          if (this.name === stopsAt || key === stopsAt) throw new DOMException("the store is gone", "UnknownError");
          return real.call(this, key);
        });
      };
      const stopped = [stopping("clear"), stopping("delete")];
      await expect(settleSetAside(SAMEER, SWITCHED_OFF_AT)).rejects.toThrow("the store is gone");

      for (const each of stopped) each.mockRestore();
      await settleSetAside(SAMEER, SWITCHED_OFF_AT);
      expect(await unsent()).toEqual({ steps: 0, photographs: 0 });
      for (const key of ["me", "finish_asks", "profile_draft"] as const)
        expect(await deviceRecord(key), key).toBeNull();
      expect(await keptJob(JOB)).toBeNull();
    },
  );
});
