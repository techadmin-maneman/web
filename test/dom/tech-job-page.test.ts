// What the job's page and the door are drawn from (apps/tech/src/job/useJobPage.ts): they stand still beneath a sheet of
// their own while the visit is read again, the sheet hears that it has changed, and a read that fails takes no card away.

import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import type { KeptLoad } from "../../apps/tech/src/lib/useDay.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { renderHook } from "./render-hook.ts";

const ID = "22222222-2222-4222-8222-222222222221";
const NOTHING = { checked_in_at: null, started_at: null, outcome: null, steps_done: [] } as unknown as Job["progress"];
const JOB = {
  id: ID,
  status: "dispatched",
  starts_at: "2030-07-01T05:00:00.000Z",
  sent_back: [],
  sign_off: null,
  progress: NOTHING,
} as unknown as Job;
const AT = "2030-07-01T05:05:00.000Z";
const STOPPED = { id: "step", job_id: ID, kind: "check_in", state: "superseded" } as unknown as Queued;

const as = (job: Partial<Job>): KeptLoad<Job> => ({
  state: "loaded",
  value: { ...JOB, ...job },
  fromPhone: false,
});
const failed = (gone: boolean): KeptLoad<Job> => ({ state: "failed", requestId: null, gone });

const phone: { loaded: KeptLoad<Job>; events: Queued[] } = { loaded: as({}), events: [] };
vi.mock("../../apps/tech/src/lib/useDay.ts", () => ({ useJob: () => [phone.loaded, () => undefined] }));
vi.mock("../../apps/tech/src/lib/useOutbox.ts", () => ({
  useOutbox: () => ({ events: phone.events }),
  signatureOf: () => "",
}));
vi.mock("../../apps/tech/src/session.ts", () => ({ useSession: () => ({ offline: false }) }));
const { useJobPage } = await import("../../apps/tech/src/job/useJobPage.ts");

const open = () => {
  const page = renderHook(() => useJobPage(ID), undefined);
  const hear = (loaded: KeptLoad<Job>, events: Queued[] = []) => {
    phone.loaded = loaded;
    phone.events = events;
    page.rerender(undefined);
  };
  const sheet = (isOpen: boolean) => {
    act(() => {
      page.current().sheets.onSheet(isOpen);
    });
  };
  return { now: page.current, hear, sheet, leave: page.unmount };
};

beforeEach(() => {
  phone.loaded = as({});
  phone.events = [];
});

describe("a job's page as its visit is read again", () => {
  it.each([
    ["moved", as({ starts_at: "2030-07-01T07:00:00.000Z" }), [], "changed"],
    ["given to another", failed(true), [], "changed"],
    ["cancelled", as({ status: "cancelled" }), [], "changed"],
    ["closed from another window", as({ progress: { ...NOTHING, outcome: "done" } }), [], "changed"],
    ["stopped at a step", as({}), [STOPPED], "changed"],
    ["begun from another window", as({ progress: { ...NOTHING, started_at: AT } }), [], "begun"],
    ["checked in", as({ progress: { ...NOTHING, checked_in_at: AT } }), [], "begun"],
    ["read as it was", as({}), [], null],
    ["not read, for a fault at our end", failed(false), [], null],
  ] as const)("stands still beneath its sheet, which hears of a visit %s", (_what, loaded, events, change) => {
    const page = open();
    const was = page.now().drawn;
    page.sheet(true);
    page.hear(loaded, [...events]);
    expect(page.now().drawn).toBe(was);
    expect(page.now().sheets.change).toBe(change);

    // Read as it was after that, it is not unsaid; and the next sheet opens on the visit as it is then.
    page.hear(as({}));
    expect(page.now().sheets.change).toBe(change);
    page.sheet(false);
    expect(page.now().sheets.change).toBeNull();
    page.leave();
  });

  it("tells a sheet nothing beneath a Safety sheet until that closes", () => {
    const page = open();
    page.sheet(true);
    const closes: (() => void)[] = [];
    act(() => void closes.push(sheetDrawn()));
    page.hear(failed(true));
    expect(page.now().sheets.change).toBeNull();
    act(() => closes[0]?.());
    expect(page.now().sheets.change).toBe("changed");
    page.sheet(false);
    expect(page.now().drawn.loaded).toEqual(failed(true));
    page.leave();
  });

  it("takes a card off the page only for an answer that the visit is not theirs", () => {
    const page = open();
    page.hear(failed(false));
    expect(page.now().drawn.loaded).toEqual(as({}));
    page.hear(failed(true));
    expect(page.now().drawn.loaded).toEqual(failed(true));
    page.leave();
  });

  it("says a visit already called off is not as it was, as a sheet opens on it", () => {
    phone.loaded = as({ status: "cancelled" });
    const page = open();
    page.sheet(true);
    expect(page.now().sheets.change).toBe("changed");
    page.leave();
  });
});
