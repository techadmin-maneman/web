// How a job closed, as its close-out says it (apps/tech/src/steps/CloseOut.tsx): what the API, the day and the outbox
// say, else the close the technician made on this phone, which can land unseen between two looks at the outbox.

import { describe, expect, it } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { outcomeNow } from "../../apps/tech/src/steps/CloseOut.tsx";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { card, NOTHING_DONE, todayInIndia } from "../../e2e/tech/fixtures.ts";

const OPEN: Job = card(todayInIndia(), NOTHING_DONE);
const kept = { job_id: OPEN.id, at: 1 };
const inOutbox = (kind: string, state: string, body: object = {}) =>
  [{ job_id: OPEN.id, kind, state, body }] as unknown as Queued[];

describe("the close-out's result", () => {
  it("is the close made on this phone where nothing read since says so", () => {
    expect(
      outcomeNow(OPEN, [], undefined, { ...kept, outcome: { outcome: "partial", reason: "client_stopped" } }),
    ).toBe("partial");
    expect(outcomeNow(OPEN, [], undefined, { ...kept, outcome: null })).toBe("no_show");
  });

  it("is what the card, the day or the outbox says before that", () => {
    const close = { ...kept, outcome: { outcome: "partial" as const, reason: "client_stopped" } };
    const closed = { ...OPEN, progress: { ...OPEN.progress, outcome: "done" as const } };
    expect(outcomeNow(closed, [], undefined, close)).toBe("done");
    expect(outcomeNow(OPEN, [], { started_at: null, outcome: "done", arrived: true }, close)).toBe("done");
    expect(outcomeNow(OPEN, inOutbox("outcome", "waiting", { outcome: "done" }), undefined, close)).toBe("done");
  });

  it("is the outcome kept here, though a no-show refused as early before it is still in the outbox", () => {
    const close = { ...kept, outcome: { outcome: "done" as const } };
    expect(outcomeNow(OPEN, inOutbox("no_show", "early"), undefined, close)).toBe("done");
  });

  it("is none where the API refused the close, or none was made here", () => {
    const close = { ...kept, outcome: { outcome: "done" as const } };
    expect(outcomeNow(OPEN, inOutbox("outcome", "refused"), undefined, close)).toBeNull();
    expect(outcomeNow(OPEN, inOutbox("no_show", "early"), undefined, { ...kept, outcome: null })).toBeNull();
    expect(outcomeNow(OPEN, [], undefined, null)).toBeNull();
    // Kept by a build before the close-out repeated what was chosen.
    expect(outcomeNow(OPEN, [], undefined, kept)).toBeNull();
  });
});
