// The technician app's outbox, where its rules can be read: the event ID every
// write carries, and the order a reconnected phone replays its queue in
// (docs/decisions/0053-the-technician-app-offline.md).

import { describe, expect, it } from "vitest";
import {
  account,
  nextToSend,
  nextTryAt,
  sendable,
  stoppedJobs,
  waitBeforeTry,
  type Queued,
} from "../../../apps/tech/src/store/replay.ts";
import { uuidv7 } from "../../../apps/tech/src/store/uuidv7.ts";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const event = (seq: number, job: string, over: Partial<Queued> = {}): Queued => ({
  seq,
  id: uuidv7(),
  job_id: job,
  kind: "checklist",
  path: `/tech/jobs/${job}/checklist`,
  body: { done: [] },
  queued_at: seq,
  state: "waiting",
  note: null,
  fields: [],
  starts_at: null,
  moved: null,
  request_id: null,
  attempts: 0,
  next_at: null,
  ...over,
});

describe("the event ID a write carries", () => {
  it("is a UUIDv7, with its version and variant in place", () => {
    for (let n = 0; n < 50; n += 1) expect(uuidv7()).toMatch(UUID_V7);
  });

  it("sorts two events in the order they happened", () => {
    const at = Date.UTC(2027, 0, 14, 9, 41, 0);
    expect(uuidv7(at) < uuidv7(at + 1)).toBe(true);
  });

  it("is different every time, in the same millisecond", () => {
    const at = Date.now();
    const made = new Set(Array.from({ length: 200 }, () => uuidv7(at)));
    expect(made.size).toBe(200);
  });
});

describe("what the outbox sends, and in what order", () => {
  it("sends in the order the phone queued them, whatever order the store answers in", () => {
    const queue = [event(3, "a"), event(1, "a"), event(2, "b")];
    expect(sendable(queue).map((held) => held.seq)).toEqual([1, 2, 3]);
    expect(nextToSend(queue)?.seq).toBe(1);
  });

  it("stops a job whose write was superseded, and lets the other jobs go on", () => {
    const queue = [
      event(1, "a", { state: "superseded", note: "superseded", fields: ["technician"] }),
      event(2, "a"),
      event(3, "b"),
    ];
    expect(stoppedJobs(queue)).toEqual(new Set(["a"]));
    expect(sendable(queue).map((held) => held.seq)).toEqual([3]);
  });

  it("stops a job the API refused, for the same reason", () => {
    const queue = [event(1, "a", { state: "refused", note: "not_found" }), event(2, "a")];
    expect(sendable(queue)).toEqual([]);
    expect(nextToSend(queue)).toBeNull();
  });

  it("holds back a job whose write the API failed until its wait is up, and lets the other jobs go on", () => {
    const queue = [event(1, "a", { attempts: 2, next_at: 5_000 }), event(2, "a"), event(3, "b")];
    expect(sendable(queue, 4_999).map((held) => held.seq)).toEqual([3]);
    expect(sendable(queue, 5_000).map((held) => held.seq)).toEqual([1, 2, 3]);
    expect(nextTryAt(queue)).toBe(5_000);
  });

  it("waits half a minute, then twice as long each time, to half an hour at most, a fifth either way", () => {
    expect([1, 2, 3].map((tries) => waitBeforeTry(tries, 0.5))).toEqual([30_000, 60_000, 120_000]);
    expect(waitBeforeTry(12, 0.5)).toBe(30 * 60_000);
    expect(waitBeforeTry(1, 0)).toBe(24_000);
    expect(waitBeforeTry(1, 1)).toBe(36_000);
  });

  it("has nothing to send when the queue is empty", () => {
    expect(nextToSend([])).toBeNull();
  });

  it("is held back by nothing a step refused as early leaves, and does not send that step again", () => {
    const queue = [event(1, "a", { kind: "no_show", state: "early", note: "too_early_to_close" }), event(2, "a")];
    expect(stoppedJobs(queue)).toEqual(new Set());
    expect(sendable(queue).map((held) => held.seq)).toEqual([2]);
    expect(account(queue)).toEqual([{ job_id: "a", waiting: 1, stopped: null }]);
  });
});

describe("the account of what has not reached us", () => {
  it("counts each job’s waiting writes, oldest job first", () => {
    const queue = [event(1, "a"), event(2, "b"), event(3, "a")];
    expect(account(queue)).toEqual([
      { job_id: "a", waiting: 2, stopped: null },
      { job_id: "b", waiting: 1, stopped: null },
    ]);
  });

  /**
   * The API answers a stable code and, on a 409, the fields that moved — never
   * a sentence (docs/api-tech.md). The outbox keeps both, so the screen can say
   * which field changed rather than a generic error.
   */
  it("keeps the code, the fields that changed and the write it stopped at, so no screen says a generic error", () => {
    const queue = [event(1, "a", { state: "superseded", note: "superseded", fields: ["technician"] }), event(2, "a")];
    expect(account(queue)).toEqual([
      {
        job_id: "a",
        waiting: 1,
        stopped: {
          kind: "checklist",
          step: "checklist",
          state: "superseded",
          note: "superseded",
          fields: ["technician"],
          moved: null,
          requestId: null,
          startsAt: null,
        },
      },
    ]);
  });

  // A job ops moved is named by the start the technician knew, which only the write still holds.
  it("keeps the start the stopped write was sent with", () => {
    const sentWith = {
      state: "superseded",
      note: "superseded",
      fields: ["time"],
      starts_at: "2027-01-14T10:30:00.000Z",
    };
    expect(account([event(1, "a", sentWith as Partial<Queued>)])[0]?.stopped?.startsAt).toBe(sentWith.starts_at);
  });

  it("keeps whom the job went to, and when, where the API said", () => {
    const moved = { technician: "Sameer", at: "2027-01-14T05:10:00.000Z" };
    const queue = [event(1, "a", { state: "superseded", note: "superseded", fields: ["technician"], moved })];
    expect(account(queue)[0]?.stopped?.moved).toEqual(moved);
  });

  // The waiting screen shows it, for the technician to quote.
  it("keeps the API’s ID for a refusal", () => {
    const refused = { state: "refused", note: "piece_code", fields: [], request_id: "0192a8e4-aaaa" } as const;
    expect(account([event(1, "a", refused)])[0]?.stopped?.requestId).toBe("0192a8e4-aaaa");
  });
});
