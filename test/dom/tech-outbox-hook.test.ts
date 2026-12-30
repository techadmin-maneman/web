// The technician app's one reader of the outbox (apps/tech/src/lib/useOutbox.ts), which App passes to every screen:
// read once at the start, and again whenever the outbox changes or the phone's store answers after it had stopped.

import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signatureOf, useOutboxSubscription } from "../../apps/tech/src/lib/useOutbox.ts";
import { useReplayTriggers } from "../../apps/tech/src/lib/useReplayTriggers.ts";
import { get, wipe } from "../../apps/tech/src/store/db.ts";
import { isStoreSilent } from "../../apps/tech/src/store/failing.ts";
import { keepFrame, queue, replay } from "../../apps/tech/src/store/outbox.ts";
import { isFree, onActs } from "../../packages/web-kit/mid-act.ts";
import { JOB_ID, NOTHING_DONE } from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";
import { renderHook, settled } from "./render-hook.ts";

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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

  it("holds the page while a photograph is being kept, and lets it go once it is", async () => {
    const free: boolean[] = [];
    const stop = onActs(() => {
      free.push(isFree());
    });
    await keepFrame({ jobId: "a", angle: "left", phase: "before", frame: new Blob(["frame"]) });
    stop();
    expect(free.slice(0, 1)).toEqual([false]);
    expect(isFree()).toBe(true);
  });

  it("has changed for the screens that watch it once a write has landed, though none was seen to wait", async () => {
    const progress = { ...NOTHING_DONE, started_at: "2030-09-19T04:05:00.000Z" };
    const landed = { event_id: "e", replayed: false, write_state: "written", fsm_write_state: "written", progress };
    vi.stubGlobal(
      "fetch",
      contractChecked("tech", () => Response.json(landed, { status: 202 })),
    );
    const accounts: ReturnType<typeof useOutboxSubscription>[] = [];
    const hook = renderHook(() => {
      const account = useOutboxSubscription();
      accounts.push(account);
      return account;
    });
    await readsDone();
    const before = signatureOf(hook.current());

    // Kept and landed before the page is drawn again.
    await act(async () => {
      await queue("start", JOB_ID, null);
      await replay();
    });
    await readsDone();
    expect(accounts.every((account) => account.events.length === 0)).toBe(true);
    expect(signatureOf(hook.current())).not.toBe(before);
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
    await keepFrame({ jobId: "a", angle: "front", phase: "before", frame: new Blob(["frame"]) });
    await readsDone();
    expect(isStoreSilent()).toBe(true);
    expect(hook.current()).toMatchObject({ lost: true, events: [expect.objectContaining({ kind: "start" })] });

    refused.mockRestore();
    await act(() => get("device", "me"));
    await readsDone();
    expect(hook.current()).toMatchObject({ lost: false, frames: [expect.objectContaining({ angle: "front" })] });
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

describe("the phone’s store answering again after it had stopped", () => {
  it("sends what the phone holds, with nothing tapped", async () => {
    const sent: string[] = [];
    const offline = (url: string) => {
      sent.push(url);
      throw new TypeError("Failed to fetch");
    };
    vi.stubGlobal("fetch", contractChecked("tech", offline));
    const refused = vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
    const hook = renderHook(() => {
      useReplayTriggers({ online: true, noNetwork: false, check: () => Promise.resolve() });
    });
    await queue("start", "a", null);
    await act(() => expect(replay()).rejects.toThrow("gone"));
    await readsDone();
    expect(isStoreSilent()).toBe(true);
    expect(sent).toEqual([]);

    refused.mockRestore();
    await act(() => get("device", "me"));
    await readsDone();
    expect(sent).toEqual([expect.stringMatching(/\/tech\/jobs\/a\/start$/)]);
    hook.unmount();
  });

  /** The API taking every step sent: their addresses. */
  function taking(): string[] {
    const sent: string[] = [];
    const measured = { checked_in_at: null, wait_ends_at: null, distance_m: null };
    const progress = { ...measured, started_at: "2030-09-02T04:00:00.000Z", outcome: null, steps_done: [] };
    const landed = { event_id: "e", replayed: false, write_state: "written", fsm_write_state: "written", progress };
    const taken = (url: string) => {
      sent.push(url);
      return Promise.resolve(Response.json(landed, { status: 202 }));
    };
    vi.stubGlobal("fetch", contractChecked("tech", taken));
    return sent;
  }

  const refusing = (method: "put" | "delete" | "getAll") =>
    vi.spyOn(IDBObjectStore.prototype, method).mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });

  /** A step sent that the phone could not let go of, its reads failing with that write and answered again since. */
  async function stoppedOnceSent() {
    await queue("start", "a", null);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const sent = taking();
    const refused: { mockRestore: () => void }[] = [];
    for (const method of ["put", "delete"] as const)
      vi.spyOn(IDBObjectStore.prototype, method).mockImplementation(() => {
        if (refused.length === 0) refused.push(refusing("getAll"));
        throw new DOMException("the store is gone", "UnknownError");
      });
    const hook = renderHook(() => {
      useReplayTriggers({ online: true, noNetwork: false, check: () => Promise.resolve() });
    });
    await act(() => expect(replay()).rejects.toThrow("gone"));
    await turnsAfter(0);
    expect(sent).toHaveLength(1);
    for (const each of refused) each.mockRestore();
    await act(() => get("device", "me"));
    await turnsAfter(1_000);
    expect(sent).toHaveLength(1);
    return { sent, hook };
  }

  it("sends what it could not let go of no sooner than half a minute on, though it reads again", async () => {
    const { sent, hook } = await stoppedOnceSent();
    document.dispatchEvent(new Event("visibilitychange"));
    await turnsAfter(1_000);
    expect(sent).toHaveLength(1);

    await turnsAfter(30_000);
    expect(sent).toHaveLength(2);
    hook.unmount();
  });

  it("waits no longer than that where the phone's clock is put back", async () => {
    const { sent, hook } = await stoppedOnceSent();
    vi.setSystemTime(Date.now() - 24 * 60 * 60 * 1000);
    document.dispatchEvent(new Event("visibilitychange"));
    await turnsAfter(0);
    expect(sent).toHaveLength(2);
    hook.unmount();
  });

  it("sends once where the phone reads but keeps nothing, and goes on saying it has stopped saving", async () => {
    await queue("start", "a", null);
    const sent = taking();
    refusing("put");
    refusing("delete");
    const hook = renderHook(() => {
      useReplayTriggers({ online: true, noNetwork: false, check: () => Promise.resolve() });
      return useOutboxSubscription();
    });
    await act(() => expect(replay()).rejects.toThrow("gone"));
    await readsDone();
    await readsDone();
    expect(sent).toHaveLength(1);
    expect(isStoreSilent()).toBe(true);
    expect(hook.current()).toMatchObject({ lost: true, events: [expect.objectContaining({ kind: "start" })] });

    vi.restoreAllMocks();
    await act(() => replay());
    await readsDone();
    expect(isStoreSilent()).toBe(false);
    expect(hook.current()).toMatchObject({ lost: false, events: [] });
    hook.unmount();
  });
});

describe("a network the phone found without saying so", () => {
  const asks = (check: () => Promise<void>) =>
    renderHook(
      (props: { online: boolean; noNetwork: boolean }) => {
        useReplayTriggers({ ...props, check });
      },
      { online: false, noNetwork: true },
    );

  it("is asked of the API once, though no event came", () => {
    const check = vi.fn(() => Promise.resolve());
    const hook = asks(check);
    expect(check).not.toHaveBeenCalled();
    hook.rerender({ online: false, noNetwork: false });
    hook.rerender({ online: false, noNetwork: false });
    expect(check).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("is asked once where the event came too", () => {
    const check = vi.fn(() => Promise.resolve());
    const hook = asks(check);
    hook.rerender({ online: true, noNetwork: false });
    expect(check).toHaveBeenCalledTimes(1);
    hook.unmount();
  });
});
