// The technician app's own store (apps/tech/src/store/db.ts), on an IndexedDB
// that runs in Node. What is checked is what a phone in the field depends on:
// a store another build or tab can take over, a write that says when the phone
// is full, a store that stops answering and holds up nothing, and a wipe that leaves nothing behind.

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  all,
  DATABASE,
  firstIn,
  get,
  onStorageFull,
  open,
  put,
  RECORD_VERSION,
  STEP_INDEX,
  StorageFull,
  wipe,
} from "../../../apps/tech/src/store/db.ts";
import { connectionTo, StoreSilent } from "../../../apps/tech/src/store/connection.ts";
import { isStoreSilent, onReadAgain, onStoreSilent } from "../../../apps/tech/src/store/failing.ts";
import type { Frame } from "../../../apps/tech/src/store/records.ts";
import { firstRelease } from "./tech-first-release.ts";

const FRAME: Frame = { id: "frame", job_id: "a", angle: "front", phase: "before", frame: new Blob(["f"]), kept_at: 0 };
const PHONE = { key: "device", id: "phone", enrolled_at: null } as const;

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await wipe();
});

/** Asks for the database to be deleted from outside the app, as another tab or build would. */
function deletedFromOutside(): Promise<"deleted" | "blocked"> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(DATABASE);
    request.onsuccess = () => {
      resolve("deleted");
    };
    request.onblocked = () => {
      resolve("blocked");
    };
  });
}

describe("the phone’s store", () => {
  it("opens with the stores the app keeps", async () => {
    const { db } = await open();
    expect([...db.objectStoreNames].sort()).toEqual([
      "arrivals",
      "cards",
      "closures",
      "days",
      "device",
      "frames",
      "outbox",
      "starts",
    ]);
  });

  // One jobs store held five kinds of record, told apart by their keys, and earlier shapes were mended on read.
  it("moves what the first release’s jobs store held into a store each, in today’s shape", async () => {
    const row = { id: "a", starts_at: "t" };
    const card = { id: "a", partial_reasons: ["piece_not_ready"], checklist: [{ id: "c", label: "C" }] };
    await firstRelease([
      { id: "day:2030-09-01", kind: "day", date: "2030-09-01", jobs: [row] },
      { id: "a", kind: "job", job: card },
      { id: "arrival:a", kind: "arrival", job_id: "a", arrival: { passed: true } },
      { id: "closed:a", kind: "closed", job_id: "a", at: 5 },
      { id: "start_at_check_in:a", kind: "start_at_check_in", job_id: "a", starts_at: "t" },
    ]);

    expect(await get("days", "2030-09-01")).toEqual({
      date: "2030-09-01",
      jobs: [{ ...row, progress: { started_at: null, outcome: null }, minutes: null }],
      v: RECORD_VERSION,
    });
    expect(await get("cards", "a")).toMatchObject({
      partial_reasons: [{ id: "piece_not_ready", label: "Piece not ready" }],
      consumables: [],
      checklist_if_declined: card.checklist,
    });
    expect(await get("arrivals", "a")).toMatchObject({ job_id: "a", arrival: { passed: true } });
    expect(await get("closures", "a")).toMatchObject({ job_id: "a", at: 5 });
    expect(await get("starts", "a")).toMatchObject({ job_id: "a", starts_at: "t" });
    expect([...(await open()).db.objectStoreNames]).not.toContain("jobs");
  });

  it("finds an event the first release queued by its job, kind and state, with what it lacked filled in as none", async () => {
    const event = { seq: 1, id: "e", job_id: "a", kind: "start", state: "waiting", body: null };
    await firstRelease([event], "outbox");
    expect(await firstIn("outbox", STEP_INDEX, ["a", "start", "waiting"])).toEqual({
      ...event,
      starts_at: null,
      moved: null,
      request_id: null,
      attempts: 0,
      next_at: null,
    });
  });

  it("marks every record with the version of its shape, so a later build can tell old from new", async () => {
    await put("device", PHONE);
    expect(await get("device", "device")).toEqual({ ...PHONE, v: RECORD_VERSION });
  });

  it("tries again after the store once would not open, rather than failing for good", async () => {
    vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
      throw new DOMException("not now", "InvalidStateError");
    });
    await expect(get("device", "device")).rejects.toMatchObject({ name: "InvalidStateError" });
    expect(await get("device", "device")).toBeNull();
  });

  it("lets go of the database when another tab or build asks for it, rather than blocking it", async () => {
    await put("device", PHONE);
    expect(await deletedFromOutside()).toBe("deleted");
    // And opens it afresh on the next call.
    expect(await get("device", "device")).toBeNull();
  });
});

describe("a phone with no room left", () => {
  const full = () => {
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("no room", "QuotaExceededError");
    });
  };

  it("refuses the write as storage full, which the screens can say plainly", async () => {
    full();
    await expect(put("frames", FRAME)).rejects.toBeInstanceOf(StorageFull);
  });

  it("tells the app the phone is full, and that it is not once a write to the same store lands", async () => {
    const heard: boolean[] = [];
    const stop = onStorageFull((isFull) => heard.push(isFull));
    full();
    await put("frames", FRAME).catch(() => undefined);
    // A small write elsewhere landing says nothing about room for a photograph.
    await put("device", PHONE);
    expect(heard).toEqual([true]);
    await put("frames", FRAME);
    expect(heard).toEqual([true, false]);
    stop();
  });

  it("passes any other failure on as it is", async () => {
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("not cloneable", "DataCloneError");
    });
    await expect(put("frames", FRAME)).rejects.toMatchObject({ name: "DataCloneError" });
  });
});

/** An ask an iPhone's store never answers, once it has stopped after a sleep. */
const unanswered = () => new EventTarget() as unknown as IDBOpenDBRequest;
const unkept = () => new EventTarget() as unknown as IDBRequest<IDBValidKey>;

/** The turns the store itself needs to answer. */
async function turns(): Promise<void> {
  for (let at = 0; at < 20; at += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** Time gone by, with the store's own turns between. */
async function after(ms: number): Promise<void> {
  await turns();
  await vi.advanceTimersByTimeAsync(ms);
  await turns();
}

/** From here this connection answers nothing, and a fresh one answers as it should. */
function silence(db: IDBDatabase): void {
  const store = { get: unanswered, put: unkept };
  const transaction = { objectStore: () => store, abort: () => undefined };
  vi.spyOn(db, "transaction").mockReturnValue(transaction as unknown as IDBTransaction);
}

describe("a phone whose store stops answering", () => {
  const silenced = () => vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(unanswered);

  it("is asked again on a fresh connection, and answers with nothing said", async () => {
    await put("device", PHONE);
    const stale = await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(unanswered);
    const read = get("device", "device");
    await after(3_000);
    expect(await read).toMatchObject(PHONE);
    expect(await open()).not.toBe(stale);
    expect(isStoreSilent()).toBe(false);
  });

  it("is given up on, less waited for after, and said until it answers", async () => {
    await put("device", PHONE);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const heard: boolean[] = [];
    const stop = onStoreSilent(() => heard.push(isStoreSilent()));
    const asked = silenced();
    const first = expect(get("device", "device")).rejects.toBeInstanceOf(StoreSilent);
    await after(3_000);
    await after(2_000);
    await first;
    expect(asked).toHaveBeenCalledTimes(2);
    const next = expect(get("device", "device")).rejects.toBeInstanceOf(StoreSilent);
    await after(2_000);
    await next;
    expect(asked).toHaveBeenCalledTimes(3);
    expect(heard).toEqual([true]);
    asked.mockRestore();
    expect(await get("device", "device")).toMatchObject(PHONE);
    expect(heard).toEqual([true, false]);
    stop();
  });

  it("is asked again for all of it in the order it was asked, so an older write never lands over a newer", async () => {
    silence((await open()).db);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const older = put("device", { ...PHONE, id: "older" });
    const read = get("device", "device");
    await after(2_900);
    const newer = put("device", { ...PHONE, id: "newer" });
    await after(100);
    await older;
    expect(await read).toMatchObject({ id: "older" });
    await newer;
    await after(10_000);
    expect(await get("device", "device")).toMatchObject({ id: "newer" });
    expect(isStoreSilent()).toBe(false);
  });

  it("is asked once more where a connection fails, and said to have stopped where the next one does too", async () => {
    const fails = () => {
      throw new DOMException("Connection to Indexed Database server lost", "UnknownError");
    };
    await put("device", PHONE);
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(fails);
    expect(await get("device", "device")).toMatchObject(PHONE);
    expect(isStoreSilent()).toBe(false);

    const lost = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(fails);
    await expect(get("device", "device")).rejects.toMatchObject({ name: "UnknownError" });
    expect(isStoreSilent()).toBe(true);
    lost.mockRestore();
    expect(await get("device", "device")).toMatchObject(PHONE);
    expect(isStoreSilent()).toBe(false);
  });

  it("has two seconds to open again, not the first open’s five", async () => {
    silence((await open()).db);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(indexedDB, "open").mockImplementation(unanswered);
    const read = expect(get("device", "device")).rejects.toBeInstanceOf(StoreSilent);
    await after(3_000);
    expect(isStoreSilent()).toBe(false);
    await after(2_000);
    await read;
    expect(isStoreSilent()).toBe(true);
  });

  it("is not kept waiting for by an open that never ends, which is closed should it come late", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const asked = unanswered();
    vi.spyOn(indexedDB, "open").mockImplementationOnce(() => asked);
    const read = expect(get("device", "device")).rejects.toBeInstanceOf(StoreSilent);
    await after(5_000);
    await read;
    const late = { close: vi.fn() };
    Object.defineProperty(asked, "result", { value: late });
    asked.onsuccess?.(new Event("success"));
    await after(0);
    expect(late.close).toHaveBeenCalledOnce();
    expect(await get("device", "device")).toBeNull();
  });

  it("is never given after a wipe what it was asked to keep before", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(unkept);
    const kept = expect(put("device", PHONE)).rejects.toBeInstanceOf(StoreSilent);
    await after(0);
    const wiped = wipe();
    await after(10_000);
    await kept;
    await wiped;
    expect(await get("device", "device")).toBeNull();
  });

  it("holds up no sign-out: the wipe answers that it was not done", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(indexedDB, "deleteDatabase").mockImplementationOnce(unanswered);
    const wiped = wipe();
    await after(5_000);
    expect(await wiped).toBe(false);
  });
});

describe("a phone whose store refuses some of what it is asked", () => {
  const refusing = (how: "put" | "getAll", only: (store: string) => boolean) => {
    const real = Reflect.get(IDBObjectStore.prototype, how) as (...given: unknown[]) => IDBRequest;
    return vi.spyOn(IDBObjectStore.prototype, how).mockImplementation(function (
      this: IDBObjectStore,
      ...given: unknown[]
    ) {
      if (only(this.name)) throw new DOMException("the store is gone", "UnknownError");
      return real.apply(this, given) as IDBRequest<IDBValidKey> & IDBRequest<unknown[]>;
    });
  };

  it("is said to have stopped saving until a write to the same store lands, whatever else it answers", async () => {
    const heard: boolean[] = [];
    const stop = onStoreSilent(() => heard.push(isStoreSilent()));
    const refused = refusing("put", (store) => store === "device");
    await expect(put("device", PHONE)).rejects.toMatchObject({ name: "UnknownError" });
    expect(await get("device", "device")).toBeNull();
    await put("frames", FRAME);
    expect(await all("frames")).toHaveLength(1);
    expect(heard).toEqual([true]);

    refused.mockRestore();
    expect(await get("device", "device")).toBeNull();
    expect(heard).toEqual([true]);
    await put("device", PHONE);
    expect(heard).toEqual([true, false]);
    stop();
  });

  it("has a read it refused asked again once it answers another, and says when every one is", async () => {
    const read = vi.fn();
    const stop = onReadAgain(read);
    const refused = refusing("getAll", (store) => store === "frames" || store === "cards");
    await expect(all("frames")).rejects.toMatchObject({ name: "UnknownError" });
    await expect(all("cards")).rejects.toMatchObject({ name: "UnknownError" });
    // One that goes on failing starts nothing by itself.
    await all("days");
    await turns();
    const asked = refused.mock.calls.length;
    await turns();
    expect(refused.mock.calls.length).toBe(asked);
    expect(read).not.toHaveBeenCalled();

    refused.mockRestore();
    await all("days");
    await turns();
    expect(isStoreSilent()).toBe(false);
    expect(read).toHaveBeenCalledOnce();
    stop();
  });

  it("loses no write to the refusals of others", async () => {
    refusing("getAll", () => true);
    const refused = [1, 2, 3, 4].map(() => expect(all("frames")).rejects.toMatchObject({ name: "UnknownError" }));
    const kept = put("device", PHONE);
    refused.push(...[1, 2, 3, 4].map(() => expect(all("cards")).rejects.toMatchObject({ name: "UnknownError" })));
    await kept;
    await Promise.all(refused);
    expect(await get("device", "device")).toMatchObject(PHONE);
  });

  it("is asked again in the order it was asked, so an older write never lands over the newer it refused", async () => {
    await open();
    const real = Reflect.get(IDBObjectStore.prototype, "put") as (value: unknown) => IDBRequest<IDBValidKey>;
    let newer = 0;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value: unknown) {
      if ((value as { id: string }).id === "newer" && (newer += 1) === 1)
        throw new DOMException("gone", "UnknownError");
      return real.call(this, value);
    });
    await Promise.all([put("device", { ...PHONE, id: "older" }), put("device", { ...PHONE, id: "newer" })]);
    expect(newer).toBe(2);
    expect(await get("device", "device")).toMatchObject({ id: "newer" });
  });
});

describe("one connection to the store", () => {
  const ended = { abort: vi.fn() };

  it("counts an ask’s time from when those before it were answered, as behind a photograph being written", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const close = vi.fn();
    const givenUp = vi.fn();
    const connection = connectionTo({ close } as unknown as IDBDatabase, givenUp);
    const asked = (work: Promise<string>, patience: number) =>
      connection.answered(() => ({ work, transaction: ended as unknown as IDBTransaction }), patience);
    const { promise: photograph, resolve: written } = Promise.withResolvers<string>();
    const first = asked(photograph, 5_000);
    const second = expect(asked(new Promise(() => undefined), 3_000)).rejects.toThrow(StoreSilent);
    await after(4_900);
    written("kept");
    expect(await first).toBe("kept");
    await after(2_900);
    expect(close).not.toHaveBeenCalled();
    await after(100);
    await second;
    expect(close).toHaveBeenCalledOnce();
    expect(givenUp).toHaveBeenCalledOnce();
    // What was never answered cannot land later.
    expect(ended.abort).toHaveBeenCalledOnce();
  });
});

describe("the wipe", () => {
  it("leaves no database behind", async () => {
    await put("device", PHONE);
    await wipe();
    const names = (await indexedDB.databases()).map((each) => each.name);
    expect(names).not.toContain(DATABASE);
  });

  it("finishes while the app itself still has the database open elsewhere", async () => {
    await put("device", PHONE);
    const racing = get("device", "device");
    await wipe();
    await racing;
    const names = (await indexedDB.databases()).map((each) => each.name);
    expect(names).not.toContain(DATABASE);
  });

  it("does not strand the sign-in on a connection that never lets go, and deletes once it does", async () => {
    await put("device", PHONE);
    const stubborn = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(DATABASE);
      request.onsuccess = () => {
        resolve(request.result);
      };
    });
    await wipe(50);
    stubborn.close();
    await vi.waitFor(async () => {
      const names = (await indexedDB.databases()).map((each) => each.name);
      expect(names).not.toContain(DATABASE);
    });
  });
});
