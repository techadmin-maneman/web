// The technician app's session (apps/tech/src/lib/useSessionLifecycle.ts): whose the phone is once they sign in, and
// that a sign-out while the API was saying who they are stays a sign-out.

import "fake-indexeddb/auto";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../apps/tech/src/api.ts";
import { useSessionLifecycle } from "../../apps/tech/src/lib/useSessionLifecycle.ts";
import { all, clearing, deviceRecord, put, wipe } from "../../apps/tech/src/store/db.ts";
import { keepMe, keptMe } from "../../apps/tech/src/store/device.ts";
import { leaveSignedOut } from "../../apps/tech/src/store/set-aside.ts";
import { events, queue } from "../../apps/tech/src/store/outbox.ts";
import { noOnes, settleFirst } from "../../apps/tech/src/store/settled.ts";
import { isSigningOut, signingOut } from "../../apps/tech/src/store/signing-out.ts";
import { keepUnsentSos, keptUnsentSos } from "../../apps/tech/src/store/unsent-sos.ts";
import { useNoNetwork } from "../../apps/tech/src/session.ts";
import { useDraft } from "../../apps/tech/src/steps/drafts.ts";
import { JOB_ID, ME, NOTHING_DONE } from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";

const IMRAN: Me = ME;
const SAMEER: Me = { ...ME, id: "88000000-0000-4000-8000-000000000002", name: "Sameer Rao" };

beforeEach(() => {
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await wipe();
  await settleFirst(() => Promise.resolve());
});

/** The API: who is signed in, once `first` is done; null for no signal. Answers the writes it was sent. */
function apiSays(me: Me | null, first: () => Promise<unknown> = () => Promise.resolve()): string[] {
  const writes: string[] = [];
  const reply = async (url: string) => {
    if (me !== null && url.endsWith("/auth/logout")) return new Response(null, { status: 204 });
    if (!url.endsWith("/tech/me")) writes.push(url);
    else await first();
    if (me === null || !url.endsWith("/tech/me")) throw new TypeError("Failed to fetch");
    return Response.json(me);
  };
  vi.stubGlobal("fetch", contractChecked("tech", reply));
  return writes;
}

/** The API having a bad minute: it answers, and cannot say who is signed in. */
function apiIsFailing(): void {
  const failing = { error: { code: "internal_error", request_id: "failing-1", fields: [] } };
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", () => Promise.resolve(Response.json(failing, { status: 500 }))),
  );
}

/** The app opened, once it has said whether they are signed in. */
async function opened() {
  const hook = renderHook(() => useSessionLifecycle(false));
  await turns();
  const { state } = hook.current();
  hook.unmount();
  return state;
}

/** A browser that refuses every delete of the phone's store. */
function refusingToWipe() {
  return vi.spyOn(indexedDB, "deleteDatabase").mockImplementation(() => {
    const request = new EventTarget() as IDBOpenDBRequest;
    setTimeout(() => {
      request.onerror?.(new Event("error"));
    }, 0);
    return request;
  });
}

/** The store's answer to its first ask for a key, held until it is let go, as a phone slow to answer holds one. */
function heldOnce(held: string): () => void {
  const real = Reflect.get(IDBObjectStore.prototype, "get") as (key: unknown) => IDBRequest<unknown>;
  const request = new EventTarget() as IDBRequest<unknown>;
  let asked = false;
  vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
    if (key !== held || asked) return real.call(this, key);
    asked = true;
    return request;
  });
  return () => {
    expect(asked, held).toBe(true);
    request.onsuccess?.(new Event("success"));
  };
}

/** Time for the phone's store and the API to answer, and for the page to hear. */
async function turns(): Promise<void> {
  for (let turn = 0; turn < 40; turn += 1) await answered();
}

describe("the phone, once someone signs in", () => {
  it("is theirs, with nothing another technician left on it", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    const writes = apiSays(SAMEER);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(hook.current().state).toMatchObject({ kind: "in", me: { id: SAMEER.id }, offline: false });
    expect(writes).toEqual([]);
    expect(await events()).toEqual([]);
    expect(await keptMe()).toMatchObject({ id: SAMEER.id });
    hook.unmount();
  });

  it("opens with no signal on what they left", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    apiSays(null);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(hook.current().state).toMatchObject({ kind: "in", me: { id: IMRAN.id }, offline: true });
    expect(await events()).toHaveLength(1);
    hook.unmount();
  });

  it.each([
    ["will not be read", () => Promise.resolve(), true],
    ["says another technician's name", () => keepMe(IMRAN), false],
    [
      "says a sign-out was never finished",
      () => {
        signingOut();
        return Promise.resolve();
      },
      false,
    ],
  ])("keeps them in as the signal goes, where the phone's store %s", async (_, then, unread) => {
    apiSays(SAMEER);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(hook.current().state).toMatchObject({ kind: "in", me: { id: SAMEER.id }, offline: false });

    await then();
    const read = vi.spyOn(IDBObjectStore.prototype, "get");
    if (unread)
      read.mockImplementation(() => {
        throw new DOMException("the store is gone", "UnknownError");
      });
    apiSays(null);
    await act(() => hook.current().check());
    await turns();
    expect(hook.current().state).toEqual({ kind: "in", me: SAMEER, offline: true });
    // Nor does saying there is no signal wait for it.
    expect(read).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("is not taken for one with no signal while the API is failing, and asks again shortly", async () => {
    apiSays(SAMEER);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    const timers = vi.spyOn(globalThis, "setTimeout");
    const again = () => timers.mock.calls.filter(([, after]) => after === 30_000);

    apiIsFailing();
    for (const times of [1, 2]) {
      await act(() => hook.current().check());
      expect(hook.current().state).toEqual({ kind: "in", me: SAMEER, offline: false });
      expect(again()).toHaveLength(times);
    }

    const renamed = { ...SAMEER, name: "Sameer Rao Singh" };
    apiSays(renamed);
    (again().at(-1)?.[0] as () => void)();
    await turns();
    expect(hook.current().state).toEqual({ kind: "in", me: renamed, offline: false });
    expect(again()).toHaveLength(2);
    hook.unmount();
  });

  it("opens on what they left while the API is failing, without saying there is no signal", async () => {
    await keepMe(IMRAN);
    apiIsFailing();
    expect(await opened()).toMatchObject({ kind: "in", me: { id: IMRAN.id }, offline: false });
  });

  it("keeps them in where the API said who they are while the phone was still being asked", async () => {
    const answer = heldOnce("me");
    apiSays(null);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(hook.current().state.kind).toBe("checking");

    apiSays(SAMEER);
    await act(() => hook.current().check());
    expect(hook.current().state).toMatchObject({ kind: "in", me: { id: SAMEER.id } });
    answer();
    await turns();
    expect(hook.current().state).toMatchObject({ kind: "in", me: { id: SAMEER.id } });
    hook.unmount();
  });

  it.each([
    ["who it is kept for was read", "me"],
    ["it was settled whose the phone is", "set_aside"],
  ])("does not open with no signal where the session ended while %s", async (_, read) => {
    await keepMe(IMRAN);
    apiSays(null);
    const real = Reflect.get(IDBObjectStore.prototype, "get") as (key: unknown) => IDBRequest<unknown>;
    let ended = false;
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
      if (key === read && !ended) {
        ended = true;
        clearing();
        noOnes();
      }
      return real.call(this, key);
    });
    expect((await opened()).kind).not.toBe("in");
    expect(ended).toBe(true);
    await expect(events()).rejects.toThrow("nobody is signed in");
  });

  it("stays signed out where the phone was cleared before the API said who they are", async () => {
    await keepMe(IMRAN);
    apiSays(IMRAN, async () => {
      await wipe();
      noOnes();
    });
    expect((await opened()).kind).not.toBe("in");
    expect(await keptMe()).toBeNull();
    await expect(events()).rejects.toThrow("nobody is signed in");
  });

  it("is not kept as theirs where they sign out while what another left is being dropped", async () => {
    await keepMe(IMRAN);
    apiSays(SAMEER);
    const real = Reflect.get(IDBObjectStore.prototype, "delete") as (key: unknown) => IDBRequest<undefined>;
    const ended = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, key) {
      if (key === "set_aside") {
        signingOut();
        clearing();
      }
      return real.call(this, key);
    });
    expect((await opened()).kind).not.toBe("in");
    expect(ended).toHaveBeenCalledWith("set_aside");
    expect(await keptMe()).toBeNull();
    expect(isSigningOut()).toBe(true);
  });

  it("opens on the sign-in with no signal where the app was closed as they signed out", async () => {
    await keepMe(IMRAN);
    apiSays(IMRAN);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(hook.current().state.kind).toBe("in");

    // The phone is slow to say anything, and they do not wait for it.
    const answer = heldOnce("device");
    const leaving = hook.current().signOut();
    await turns();
    expect(hook.current().state.kind).toBe("leaving");
    hook.unmount();
    apiSays(null);
    expect(await keptMe()).toMatchObject({ id: IMRAN.id });
    expect(await opened()).toEqual({ kind: "out", why: "fresh" });
    answer();
    await leaving;
  });

  it("keeps whose an SOS that did not go is, over their signing out, for them alone to be told", async () => {
    await keepMe(IMRAN);
    apiSays(IMRAN);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    const unsent = {
      key: "c1000000-0000-4000-8000-000000000001",
      at: "2026-11-12T10:42:00.000Z",
      job_id: "a1000000-0000-4000-8000-000000000001",
      technician_id: IMRAN.id,
      place: null,
      read: false,
    };
    keepUnsentSos(unsent);
    await act(async () => {
      expect(await hook.current().signOut()).toBe("signed-out");
    });
    expect(keptUnsentSos()).toEqual(unsent);
    hook.unmount();
  });

  // The answer to the sign-out is lost on the way: who is signed in is asked once, and only a 401 says it is over.
  it.each([
    { says: "nobody", me: 401, came: "signed-out" },
    { says: "still them", me: 200, came: "not-known" },
    { says: "nothing either", me: null, came: "not-known" },
  ])("a sign-out nobody answered, and then $says, is $came", async ({ me, came }) => {
    await keepMe(IMRAN);
    apiSays(IMRAN);
    const hook = renderHook(() => useSessionLifecycle(false));
    await vi.waitFor(() => {
      expect(hook.current().state.kind).toBe("in");
    });
    const refused = { error: { code: "session_required", request_id: "over-1", fields: [] } };
    vi.stubGlobal(
      "fetch",
      contractChecked("tech", (url: string) => {
        if (me === null || !url.endsWith("/tech/me")) return Promise.reject(new TypeError("Failed to fetch"));
        return Promise.resolve(me === 401 ? Response.json(refused, { status: 401 }) : Response.json(IMRAN));
      }),
    );
    await act(async () => {
      expect(await hook.current().signOut()).toBe(came);
    });
    expect(hook.current().state.kind).toBe(came === "signed-out" ? "out" : "in");
    hook.unmount();
  });

  it("with no network sends nothing, and leaves them signed in", async () => {
    await keepMe(IMRAN);
    const writes = apiSays(IMRAN);
    const hook = renderHook(() => useSessionLifecycle(true));
    await vi.waitFor(() => {
      expect(hook.current().state.kind).toBe("in");
    });
    const asked = vi.spyOn(globalThis, "fetch");
    await act(async () => {
      expect(await hook.current().signOut()).toBe("still-signed-in");
    });
    expect(asked).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    hook.unmount();
  });

  it("signs them out on a phone that says it has no network, once a call has been answered", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await keepMe(IMRAN);
    apiSays(IMRAN);
    const hook = renderHook(() => useSessionLifecycle(useNoNetwork()));
    await vi.waitFor(() => {
      expect(hook.current().state.kind).toBe("in");
    });
    await act(async () => {
      expect(await hook.current().signOut()).toBe("signed-out");
    });
    expect(hook.current().state.kind).toBe("out");
    hook.unmount();
  });

  it("is signing out only until it has been wiped", async () => {
    await keepMe(IMRAN);
    expect(await leaveSignedOut(null)).toBe(false);
    expect(isSigningOut()).toBe(false);
  });

  it("sends their own waiting work where it reads but keeps nothing", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    const writes = apiSays(IMRAN);
    const refused = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
    expect(await opened()).toMatchObject({ kind: "in", me: { id: IMRAN.id }, offline: false });
    expect(refused).toHaveBeenCalled();
    expect(writes).toEqual([expect.stringMatching(/\/tech\/jobs\/a\/start$/)]);
    expect(await events()).toHaveLength(1);
  });

  it("reads and sends nothing of theirs once they sign out, though the browser would not clear it", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    apiSays(IMRAN);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(hook.current().state.kind).toBe("in");

    refusingToWipe();
    await act(async () => {
      expect(await hook.current().signOut()).toBe("signed-out");
    });
    expect(hook.current().state.kind).toBe("out");
    await expect(events()).rejects.toThrow("nobody is signed in");
    hook.unmount();
  });

  it("still says whose the work set aside is where they sign out as they sign in again", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    await leaveSignedOut("technician_inactive");
    const aside = await deviceRecord("set_aside");
    apiSays(IMRAN);
    const real = Reflect.get(IDBObjectStore.prototype, "get") as (key: unknown) => IDBRequest<unknown>;
    let hook: ReturnType<typeof renderHook<ReturnType<typeof useSessionLifecycle>>> | null = null;
    const held = Object.defineProperty(new EventTarget(), "result", { value: aside }) as IDBRequest<unknown>;
    let asked = 0;
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
      if (key === "set_aside") asked += 1;
      if (key !== "set_aside" || asked === 1) return real.call(this, key);
      if (asked === 2) {
        // Who they are is kept, and the mark is about to go: they sign out.
        void hook?.current().signOut();
        return held;
      }
      // The sign-out finds it there before the mark's own turn comes.
      if (asked === 3) held.onsuccess?.(new Event("success"));
      return real.call(this, key);
    });
    hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(asked).toBeGreaterThanOrEqual(3);
    expect(hook.current().state).toMatchObject({ kind: "out", why: "work-kept" });
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN.id });
    expect(await keptMe()).toBeNull();
    hook.unmount();
  });

  it("lets go of a mark it would not before, opened with no signal", async () => {
    await keepMe(IMRAN);
    await put("device", { key: "set_aside", technician_id: IMRAN.id, at: Date.now() });
    apiSays(null);
    expect(await opened()).toMatchObject({ kind: "in", me: { id: IMRAN.id }, offline: true });
    expect(await deviceRecord("set_aside")).toBeNull();
  });

  it("opens no step on a draft while it cannot say whose that is", async () => {
    await put("device", { key: "options_draft", job_id: "a", picked: "natural" });
    await expect(settleFirst(() => Promise.reject(new Error("the store is gone")))).rejects.toThrow("gone");
    const hook = renderHook(() => useDraft("options_draft", "a"));
    await turns();
    expect(hook.current()).toEqual({ read: true, draft: null });
    hook.unmount();
  });

  it("stays signed out with no signal where the browser would not clear it, until someone signs in", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    const refused = refusingToWipe();
    expect(await leaveSignedOut(null)).toBe(false);
    expect(refused).toHaveBeenCalledTimes(2);
    expect(await keptMe()).toMatchObject({ id: IMRAN.id });

    apiSays(null);
    expect(await opened()).toEqual({ kind: "out", why: "fresh" });

    apiSays(SAMEER);
    expect(await opened()).toMatchObject({ kind: "in", me: { id: SAMEER.id } });
    expect(await events()).toEqual([]);
    apiSays(null);
    expect(await opened()).toMatchObject({ kind: "in", me: { id: SAMEER.id }, offline: true });
  });

  it("gives the next technician nothing it could not clear, though it never kept whose it was", async () => {
    await queue("start", "a", null);
    refusingToWipe();
    await leaveSignedOut(null);
    apiSays(SAMEER);
    expect(await opened()).toMatchObject({ kind: "in", me: { id: SAMEER.id } });
    expect(await events()).toEqual([]);
  });

  it("goes on with their own work set aside, marked as theirs until the phone has kept who they are", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    expect(await leaveSignedOut("technician_inactive")).toBe(true);

    const put = Reflect.get(IDBObjectStore.prototype, "put") as (value: unknown) => IDBRequest<IDBValidKey>;
    const full = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value) {
      if ((value as { key?: string }).key === "me") throw new DOMException("no room", "QuotaExceededError");
      return put.call(this, value);
    });
    apiSays(IMRAN);
    expect(await opened()).toMatchObject({ kind: "in", me: { id: IMRAN.id } });
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN.id });

    full.mockRestore();
    expect(await opened()).toMatchObject({ kind: "in", me: { id: IMRAN.id } });
    expect(await keptMe()).toMatchObject({ id: IMRAN.id });
    expect(await deviceRecord("set_aside")).toBeNull();
  });

  it("is wiped whole as they sign out, though it never had room to keep who they are", async () => {
    await keepMe(IMRAN);
    await queue("start", "a", null);
    await leaveSignedOut("technician_inactive");
    const put = Reflect.get(IDBObjectStore.prototype, "put") as (value: unknown) => IDBRequest<IDBValidKey>;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value) {
      if ((value as { key?: string }).key === "me") throw new DOMException("no room", "QuotaExceededError");
      return put.call(this, value);
    });
    apiSays(IMRAN);
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(hook.current().state.kind).toBe("in");
    expect(await deviceRecord("set_aside")).toMatchObject({ technician_id: IMRAN.id });
    await act(async () => {
      expect(await hook.current().signOut()).toBe("signed-out");
    });
    expect(hook.current().state.kind).toBe("out");
    expect(await all("outbox")).toEqual([]);
    expect(await deviceRecord("set_aside")).toBeNull();
    hook.unmount();
  });

  it("sends what it could not let go of no sooner than half a minute on as the signal comes back", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 24 * 60 * 60 * 1000 });
    await keepMe(IMRAN);
    await queue("start", JOB_ID, null);
    const sent: string[] = [];
    const progress = { ...NOTHING_DONE, started_at: "2030-09-19T04:05:00.000Z" };
    const landed = { event_id: "e", replayed: false, write_state: "written", fsm_write_state: "written", progress };
    vi.stubGlobal(
      "fetch",
      contractChecked("tech", (url: string) => {
        if (url.endsWith("/tech/me")) return Promise.resolve(Response.json(IMRAN));
        sent.push(url);
        return Promise.resolve(Response.json(landed, { status: 202 }));
      }),
    );
    const kept = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(() => {
      throw new DOMException("the store is gone", "UnknownError");
    });
    const hook = renderHook(() => useSessionLifecycle(false));
    await turns();
    expect(sent).toHaveLength(1);

    await act(() => hook.current().check());
    await turns();
    expect(sent).toHaveLength(1);

    kept.mockRestore();
    vi.setSystemTime(Date.now() + 30_000);
    await act(() => hook.current().check());
    await turns();
    expect(sent).toHaveLength(2);
    hook.unmount();
    vi.useRealTimers();
  });
});
