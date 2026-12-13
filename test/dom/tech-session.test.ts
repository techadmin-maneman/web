// The technician app's session (apps/tech/src/lib/useSessionLifecycle.ts): whose the phone is once they sign in, and
// that a sign-out while the API was saying who they are stays a sign-out.

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../apps/tech/src/api.ts";
import { useSessionLifecycle } from "../../apps/tech/src/lib/useSessionLifecycle.ts";
import { clearing, wipe } from "../../apps/tech/src/store/db.ts";
import { keepMe, keptMe } from "../../apps/tech/src/store/device.ts";
import { events, queue } from "../../apps/tech/src/store/outbox.ts";
import { settleFirst } from "../../apps/tech/src/store/settled.ts";
import { ME } from "../../e2e/tech/fixtures.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";

const IMRAN: Me = ME;
const SAMEER: Me = { ...ME, id: "88000000-0000-4000-8000-000000000002", name: "Sameer Rao" };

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
    if (!url.endsWith("/tech/me")) writes.push(url);
    else await first();
    if (me === null || !url.endsWith("/tech/me")) throw new TypeError("Failed to fetch");
    return Response.json(me);
  };
  vi.stubGlobal("fetch", contractChecked("tech", reply));
  return writes;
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
    const hook = renderHook(() => useSessionLifecycle());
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
    const hook = renderHook(() => useSessionLifecycle());
    await turns();
    expect(hook.current().state).toMatchObject({ kind: "in", me: { id: IMRAN.id }, offline: true });
    expect(await events()).toHaveLength(1);
    hook.unmount();
  });

  it("does not open with no signal where the session ended while it was settled whose the phone is", async () => {
    await keepMe(IMRAN);
    apiSays(null);
    const real = Reflect.get(IDBObjectStore.prototype, "get") as (key: unknown) => IDBRequest<unknown>;
    const ended = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
      if (key === "set_aside") clearing();
      return real.call(this, key);
    });
    const hook = renderHook(() => useSessionLifecycle());
    await turns();
    expect(ended).toHaveBeenCalledWith("set_aside");
    expect(hook.current().state.kind).not.toBe("in");
    hook.unmount();
  });

  it("stays signed out where the phone was cleared before the API said who they are", async () => {
    await keepMe(IMRAN);
    apiSays(IMRAN, wipe);
    const hook = renderHook(() => useSessionLifecycle());
    await turns();
    expect(hook.current().state.kind).not.toBe("in");
    expect(await keptMe()).toBeNull();
    hook.unmount();
  });
});
