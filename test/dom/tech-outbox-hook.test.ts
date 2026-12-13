// The technician app's one reader of the outbox (apps/tech/src/lib/useOutbox.ts), which App passes to every screen:
// read once at the start, and again whenever the outbox changes or the phone's store answers after it had stopped.

import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOutboxSubscription } from "../../apps/tech/src/lib/useOutbox.ts";
import { get, isStoreSilent, wipe } from "../../apps/tech/src/store/db.ts";
import { keepFrame, queue, readAgain } from "../../apps/tech/src/store/outbox.ts";
import { renderHook, settled } from "./render-hook.ts";

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await wipe();
});

/** Lets the store's reads finish and reach the page: a few turns, since IndexedDB answers on its own schedule. */
async function readsDone(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await settled();
}

/** Time gone by, as the page sees it, with the turns the store needs to answer between. */
async function turnsAfter(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  });
}

describe("the outbox’s one reader", () => {
  it("is unread until the outbox has been read, then holds what is waiting", async () => {
    await queue("start", "a", null);
    const hook = renderHook(() => useOutboxSubscription());
    expect(hook.current().read).toBe(false);
    await readsDone();
    expect(hook.current()).toMatchObject({ read: true, events: [expect.objectContaining({ kind: "start" })] });
    hook.unmount();
  });

  it("reads again whenever a write or a photograph is kept", async () => {
    const hook = renderHook(() => useOutboxSubscription());
    await readsDone();
    expect(hook.current().events).toEqual([]);

    await queue("start", "a", null);
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["frame"]) });
    await readsDone();
    expect(hook.current().events).toHaveLength(1);
    expect(hook.current().frames).toHaveLength(1);
    hook.unmount();
  });

  it("keeps its last account where the outbox will not be read, and says so until it is", async () => {
    await queue("start", "a", null);
    const hook = renderHook(() => useOutboxSubscription());
    await readsDone();
    expect(hook.current().lost).toBe(false);

    const refused = vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
    readAgain();
    await readsDone();
    expect(hook.current()).toMatchObject({ lost: true, events: [expect.objectContaining({ kind: "start" })] });

    refused.mockRestore();
    readAgain();
    await readsDone();
    expect(hook.current().lost).toBe(false);
    hook.unmount();
  });

  it("is lost once any other ask of the phone’s store goes unanswered, though it was read before", async () => {
    const hook = renderHook(() => useOutboxSubscription());
    await readsDone();
    expect(hook.current().lost).toBe(false);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const unanswered = () => new EventTarget() as unknown as IDBRequest<unknown>;
    const silenced = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(unanswered);
    const asked = get("device", "me").catch(() => undefined);
    for (const ms of [0, 3_000, 2_000, 0]) await turnsAfter(ms);
    await asked;
    expect(hook.current()).toMatchObject({ read: true, lost: true });

    silenced.mockRestore();
    await act(() => get("device", "me"));
    expect(isStoreSilent()).toBe(false);
    hook.unmount();
  });

  it("is lost while the phone’s store is silent, and read again once anything asked of it is answered", async () => {
    await queue("start", "a", null);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const unanswered = () => new EventTarget() as unknown as IDBRequest<unknown[]>;
    const silenced = vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementation(unanswered);
    const hook = renderHook(() => useOutboxSubscription());
    for (const ms of [0, 3_000, 2_000, 0]) await turnsAfter(ms);
    expect(isStoreSilent()).toBe(true);
    expect(hook.current()).toMatchObject({ read: true, lost: true, events: [] });

    silenced.mockRestore();
    await act(() => get("device", "me"));
    await turnsAfter(0);
    expect(hook.current()).toMatchObject({ lost: false, events: [expect.objectContaining({ kind: "start" })] });
    hook.unmount();
  });
});
