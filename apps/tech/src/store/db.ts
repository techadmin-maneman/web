// Everything the phone holds, in one IndexedDB database. It is app-private, as
// the design's open question asks ("Needs an app-private store, not the camera
// roll"), and it is wiped whole when the session ends or ops revoke the device. A technician ops switch off keeps
// the work they have not sent for a while (./set-aside.ts).
//
//   device    the device's own ID and label, made once at enrolment, and who is signed in
//   days      today's and tomorrow's lists, so the app opens in a basement
//   cards     the clients' cards of those days' jobs
//   arrivals  what each check-in measured
//   closures  when each job was closed out on the phone
//   starts    each job's start as its card showed it at check-in
//   outbox    the writes that have not reached us, in the order they were queued
//   frames    photograph frames, held until the API confirms the upload
//
// What each holds is ./records.ts, and how the database reaches each version ./upgrades.ts.

import { during } from "@maneman/web-kit/mid-act";
import { connectionTo, GivenUp, isNoRoom, StoreSilent, within, type Asked, type Connection } from "./connection.ts";
import { answered, failed, forgetFailures } from "./failing.ts";
import type { DeviceRecord, Records } from "./records.ts";
import { RECORD_VERSION, STEP_INDEX, UPGRADES } from "./upgrades.ts";

export { RECORD_VERSION, STEP_INDEX };

export const DATABASE = "mm-tech";

const STORES = ["device", "days", "cards", "arrivals", "closures", "starts", "outbox", "frames"] as const;
type StoreName = (typeof STORES)[number] & keyof Records;

const VERSION = UPGRADES.length;

/** A write the phone had no room for. The screens say so plainly, rather than that the camera failed. */
export class StorageFull extends Error {
  constructor() {
    super("the phone’s storage is full");
    this.name = "StorageFull";
  }
}

/**
 * How long the phone has to answer: an iPhone's store can stop, after a sleep, and never say so. The first open may be
 * moving what an older build kept, and a photograph is large, so each has longer; and one asked of a phone that has just
 * not answered has less, so a screen that asks several times does not wait for each in full.
 */
const ASK_WAIT_MS = 3_000;
const PHOTOGRAPH_WAIT_MS = 5_000;
const OPEN_WAIT_MS = 5_000;
const NEXT_WAIT_MS = 2_000;

let opening: Promise<Connection> | null = null;

/** Whether the phone's store has opened since the app was: whatever an older build kept has been moved by then. */
let opened = false;

/** Whether the phone did not answer the last time it was asked: the next ask has less time, and one try. */
let quiet = false;

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB refused the request"));
    };
  });
}

/** Settles when the transaction commits, which is when the phone has really kept a write, not before. */
function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onabort = () => {
      reject(transaction.error ?? new Error("IndexedDB did not keep the write"));
    };
  });
}

function connect(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = (event) => {
      const upgrade = request.transaction;
      if (upgrade === null) return;
      for (const step of UPGRADES.slice(event.oldVersion)) step(request.result, upgrade);
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab, a newer build or this app's own wipe needs the database:
      // let go of it at once, so none of them waits on us, and open afresh next time.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      // The browser closed it under us, as it may when the phone clears the site's data.
      db.onclose = () => {
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB could not be opened"));
    };
  });
}

/** The one connection every read and write shares. An open that failed is tried afresh next time, not kept. */
export function open(): Promise<Connection> {
  if (opening !== null) return opening;
  const connecting = connect();
  const letGo = () => {
    if (opening === mine) opening = null;
  };
  const mine: Promise<Connection> = within(connecting, quiet || opened ? NEXT_WAIT_MS : OPEN_WAIT_MS).then(
    (db) => {
      opened = true;
      return connectionTo(db, letGo);
    },
    (error: unknown) => {
      letGo();
      // One that opens after all is nobody's.
      connecting.then(
        (late) => {
          late.close();
        },
        () => undefined,
      );
      throw error;
    },
  );
  opening = mine;
  return mine;
}

/** How many times the phone has been cleared for whoever has it next. */
let clearings = 0;

/** Whether the phone is still in the hands it was in at this call: what was begun before a clearing writes nothing after. */
export function sameHands(): () => boolean {
  const then = clearings;
  return () => then === clearings;
}

/** Said as a clearing starts: at a wipe, and where a switched-off technician's unsent work is all that stays. */
export function clearing(): void {
  clearings += 1;
}

/**
 * One transaction on a store, with what is asked of it. Where the connection does not answer, or refuses it, the ask
 * goes once more on a fresh one, after every ask begun before it: each leaves the store the same asked twice. Ended by
 * another's refusal, it is asked again as if for the first time.
 */
function ask<T>(
  name: StoreName,
  mode: "readonly" | "readwrite",
  act: (target: IDBObjectStore, transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  const asked = () => askUntilAnswered(name, mode, act);
  return name === "frames" && mode === "readwrite" ? during("keeping", asked) : asked();
}

async function askUntilAnswered<T>(
  name: StoreName,
  mode: "readonly" | "readwrite",
  act: (target: IDBObjectStore, transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  const kind = `${name} ${mode}`;
  const patience = name === "frames" && mode === "readwrite" ? PHOTOGRAPH_WAIT_MS : ASK_WAIT_MS;
  const theirs = sameHands();
  const stopped = (error: unknown): never => {
    quiet = error instanceof StoreSilent;
    failed(kind, mode === "readonly" ? () => ask(name, mode, act) : null);
    throw error;
  };
  let again = !quiet;
  for (;;) {
    const connection = await open().catch(stopped);
    const begin = (): Asked<T> => {
      const transaction = connection.db.transaction(name, mode);
      return { transaction, work: act(transaction.objectStore(name), transaction) };
    };
    try {
      const answer = await connection.answered(begin, again ? patience : NEXT_WAIT_MS);
      quiet = false;
      answered(kind);
      return answer;
    } catch (error) {
      if (isNoRoom(error) || !theirs()) throw error;
      if (error instanceof GivenUp) continue;
      if (!again) stopped(error);
      again = false;
    }
  }
}

// What a store answers is what this app put in it, in today's shape (./upgrades.ts): the one place it is taken on trust.

export async function all<S extends StoreName>(name: S): Promise<Records[S][]> {
  return ask(name, "readonly", (target) => settle(target.getAll() as IDBRequest<Records[S][]>));
}

export async function get<S extends StoreName>(name: S, key: IDBValidKey): Promise<Records[S] | null> {
  const read = (target: IDBObjectStore) => settle(target.get(key) as IDBRequest<Records[S] | undefined>);
  return (await ask(name, "readonly", read)) ?? null;
}

/** The first value an index holds under a key. */
export async function firstIn<S extends StoreName>(
  name: S,
  index: string,
  key: IDBValidKey,
): Promise<Records[S] | null> {
  const read = (target: IDBObjectStore) => settle(target.index(index).get(key) as IDBRequest<Records[S] | undefined>);
  return (await ask(name, "readonly", read)) ?? null;
}

/** The device store's record under one of its keys. */
export async function deviceRecord<K extends DeviceRecord["key"]>(
  key: K,
): Promise<Extract<DeviceRecord, { readonly key: K }> | null> {
  const found = await get("device", key);
  const isIt = (record: DeviceRecord): record is Extract<DeviceRecord, { readonly key: K }> => record.key === key;
  return found !== null && isIt(found) ? found : null;
}

/** The stores whose last write failed for want of room. The phone is full while any is here. */
const full = new Set<StoreName>();
const fullListeners = new Set<(isFull: boolean) => void>();

/** Whether the phone is full now: a write to some store found no room, and none to it has landed since. */
export const isStorageFull = (): boolean => full.size > 0;

/** The screens say so while the phone is full (apps/tech/src/frame/Banners.tsx). */
export function onStorageFull(listener: (isFull: boolean) => void): () => void {
  fullListeners.add(listener);
  return () => {
    fullListeners.delete(listener);
  };
}

/**
 * Records whether a write to this store found room. Only a write to the same
 * store clears it: a card landing says nothing about room for a photograph.
 */
function roomIn(name: StoreName, found: boolean): void {
  const wasFull = full.size > 0;
  if (found) full.delete(name);
  else full.add(name);
  if (full.size > 0 !== wasFull) for (const listener of fullListeners) listener(full.size > 0);
}

/** One write, settled once it commits. A write the phone has no room for fails as StorageFull. */
async function write<T>(name: StoreName, act: (target: IDBObjectStore) => Promise<T>): Promise<T> {
  try {
    const [result] = await ask(name, "readwrite", (target, transaction) =>
      Promise.all([act(target), committed(transaction)]),
    );
    roomIn(name, true);
    return result;
  } catch (error) {
    if (!isNoRoom(error)) throw error;
    roomIn(name, false);
    throw new StorageFull();
  }
}

const stamped = (value: object) => ({ ...value, v: RECORD_VERSION });

export async function put<S extends StoreName>(name: S, value: Records[S]): Promise<void> {
  await write(name, (target) => settle(target.put(stamped(value))));
}

/**
 * Adds a value to the outbox, which keys it itself, unless the index already holds one under `key`: both in one transaction, so two
 * screens adding the same thing at once keep one. Answers the key of the value kept, and whether it is the new one.
 * With `inItsPlace` the one held goes and the new one is kept.
 */
export async function addUnless(
  index: string,
  key: IDBValidKey,
  value: object,
  inItsPlace = false,
): Promise<{ readonly key: number; readonly added: boolean }> {
  return write(
    "outbox",
    (target) =>
      new Promise((resolve, reject) => {
        const failed = (request: IDBRequest) => () => {
          reject(request.error ?? new Error("IndexedDB refused the request"));
        };
        const found = target.index(index).getKey(key);
        found.onerror = failed(found);
        // The add is asked for in the lookup's own callback, while the transaction is certainly still open.
        found.onsuccess = () => {
          if (found.result !== undefined) {
            if (!inItsPlace) {
              resolve({ key: Number(found.result), added: false });
              return;
            }
            const gone = target.delete(found.result);
            gone.onerror = failed(gone);
          }
          const added = target.add(stamped(value));
          added.onerror = failed(added);
          added.onsuccess = () => {
            resolve({ key: Number(added.result), added: true });
          };
        };
      }),
  );
}

/**
 * What a store holds under a key, changed by what it was, in one transaction: nothing else writes it in between, and a
 * phone cleared meanwhile is given nothing back. `to` answers null to leave it as it is.
 */
export async function update<S extends StoreName>(
  name: S,
  key: IDBValidKey,
  to: (was: Records[S] | null) => Records[S] | null,
): Promise<void> {
  await write(
    name,
    (target) =>
      new Promise<void>((resolve, reject) => {
        const failedOn = (request: IDBRequest) => () => {
          reject(request.error ?? new Error("IndexedDB refused the request"));
        };
        const found = target.get(key) as IDBRequest<Records[S] | undefined>;
        found.onerror = failedOn(found);
        found.onsuccess = () => {
          const next = to(found.result ?? null);
          if (next === null) {
            resolve();
            return;
          }
          const kept = target.put(stamped(next));
          kept.onerror = failedOn(kept);
          kept.onsuccess = () => {
            resolve();
          };
        };
      }),
  );
}

export async function remove(name: StoreName, key: IDBValidKey): Promise<void> {
  await write(name, (target) => settle(target.delete(key)));
}

/** Everything one store holds, gone; the other stores keep theirs. */
export async function clear(name: StoreName): Promise<void> {
  await write(name, (target) => settle(target.clear()));
}

/**
 * How long a wipe waits on a connection that will not let go. Every connection
 * this app opens lets go when asked (see `open`), so only an older build's, in
 * another tab, ever holds one; it must not strand the sign-in.
 */
const WIPE_WAIT_MS = 3_000;

/**
 * Everything the phone holds, gone: at sign-out, and when ops revoke the device
 * (docs/decisions/0029-sessions.md). Called on the device's next contact with
 * the backend, so nothing of a client's stays on a phone that is no longer ours.
 *
 * A delete held up by another connection is not abandoned when the wait runs
 * out: the browser carries it out the moment that connection closes. Answers
 * false when the browser refused the delete, or never answered it, so the caller can try again.
 */
export async function wipe(patience: number = WIPE_WAIT_MS): Promise<boolean> {
  clearing();
  const connection = await opening?.catch(() => null);
  connection?.db.close();
  opening = null;
  opened = false;
  const deleting = new Promise<boolean>((resolve) => {
    const request = indexedDB.deleteDatabase(DATABASE);
    request.onsuccess = () => {
      resolve(true);
    };
    // A wipe that cannot finish must not strand the sign-out, but the caller hears of it.
    request.onerror = () => {
      resolve(false);
    };
    request.onblocked = () => {
      setTimeout(() => {
        resolve(true);
      }, patience);
    };
  });
  const deleted = await within(deleting, quiet ? NEXT_WAIT_MS : OPEN_WAIT_MS).catch(() => {
    quiet = true;
    failed("device readwrite", null);
    return false;
  });
  if (deleted) {
    quiet = false;
    forgetFailures();
    // Whatever the phone was full of has just gone.
    for (const name of STORES) roomIn(name, true);
  }
  return deleted;
}
