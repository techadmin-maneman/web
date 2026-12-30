// What a test reads off the technician's phone (./fixtures.ts): what its stores hold for a job, what waits to be
// sent, and the page as it scrolls; and what the phone says of its network, true or not.

import type { Page } from "@playwright/test";
import { ANGLES } from "../../apps/tech/src/lib/sets.ts";
import { type Step, JOB_ID } from "./fixtures.ts";

/** Whether anything scrolls but a screen's own body: the page, or the column the screens sit in. */
export function pageScrolls(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const column = document.getElementById("root");
    const pageHeight = document.scrollingElement?.scrollHeight ?? 0;
    return pageHeight > window.innerHeight || (column !== null && column.scrollHeight > column.clientHeight);
  });
}

/** The phone's own word on whether it has a network, from now on, whatever its calls bring. */
export const phoneSays = (page: Page, network: boolean): Promise<void> =>
  page.evaluate((says) => {
    Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => says });
    window.dispatchEvent(new Event(says ? "online" : "offline"));
  }, network);

/** A phone that says it has no network from before the app opens, whatever its calls bring. */
export const saysNoNetwork = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => false });
  });

/** Everything the phone is holding in its own store, read from the page. */
export function heldOnPhone(
  page: Page,
): Promise<{ outbox: number; frames: number; frameSizes: number[]; smallSizes: number[] }> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mm-tech");
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error("no store"));
      };
    });

    const read = <T>(store: string) =>
      new Promise<T[]>((resolve) => {
        const request = db.transaction(store, "readonly").objectStore(store).getAll() as IDBRequest<T[]>;
        request.onsuccess = () => {
          resolve(request.result);
        };
      });

    const outbox = await read<unknown>("outbox");
    const frames = await read<{ frame: Blob; small?: Blob }>("frames");
    return {
      outbox: outbox.length,
      frames: frames.length,
      frameSizes: frames.map((kept) => kept.frame.size),
      smallSizes: frames.map((kept) => kept.small?.size ?? 0),
    };
  });
}

/** One of the phone's own device records, by its key, as JSON; null when it holds none. */
export function deviceRecordOnPhone(page: Page, key: string): Promise<string | null> {
  return recordOnPhone(page, "device", key);
}

/** One record of one of the phone's stores, as JSON; null where there is none. */
export function recordOnPhone(page: Page, store: string, key: string): Promise<string | null> {
  return page.evaluate(
    async ({ name, wanted }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("mm-tech");
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error("no store"));
        };
      });
      return new Promise<string | null>((resolve) => {
        const request = db.transaction(name, "readonly").objectStore(name).get(wanted) as IDBRequest<unknown>;
        request.onsuccess = () => {
          resolve(request.result === undefined ? null : JSON.stringify(request.result));
        };
      });
    },
    { name: store, wanted: key },
  );
}

/** The angles of the frames the phone holds, in the order the store keeps them. */
export function anglesOnPhone(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mm-tech");
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error("no store"));
      };
    });

    const frames = await new Promise<{ angle: string }[]>((resolve) => {
      const request = db.transaction("frames", "readonly").objectStore("frames").getAll() as IDBRequest<
        { angle: string }[]
      >;
      request.onsuccess = () => {
        resolve(request.result);
      };
    });
    db.close();
    return frames.map((frame) => frame.angle);
  });
}

/** Whether the phone still holds its store at all: a wipe deletes the whole database. */
export async function storeOnPhone(page: Page): Promise<boolean> {
  const names = await page.evaluate(() => indexedDB.databases().then((each) => each.map((one) => one.name)));
  return names.includes("mm-tech");
}

/** The stores of what the phone keeps of the jobs (apps/tech/src/store/db.ts). */
const JOB_STORES = ["days", "cards", "arrivals", "closures", "starts"] as const;
/**
 * What the phone keeps of the jobs, sorted, each as its store and key: its days ("days:<date>"), its cards
 * ("cards:<job>"), and each job's arrival, close-out and start at check-in.
 */

export function keptOnPhone(page: Page): Promise<string[]> {
  return page.evaluate(async (stores) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mm-tech");
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error("no store"));
      };
    });

    const kept: string[] = [];
    for (const name of stores) {
      const keys = await new Promise<IDBValidKey[]>((resolve) => {
        const request = db.transaction(name, "readonly").objectStore(name).getAllKeys();
        request.onsuccess = () => {
          resolve(request.result);
        };
      });
      kept.push(...keys.filter((key) => typeof key === "string").map((key) => `${name}:${key}`));
    }
    db.close();
    return kept.sort();
  }, JOB_STORES);
}

/** Puts records straight into what the phone keeps of the jobs, by store, as an older day's work would have left them. */
export async function leftOnPhone(
  page: Page,
  records: Partial<Record<(typeof JOB_STORES)[number], readonly object[]>>,
): Promise<void> {
  await page.evaluate(async (kept) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mm-tech");
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error("no store"));
      };
    });
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(Object.keys(kept), "readwrite");
      for (const [name, list] of Object.entries(kept)) {
        for (const record of list) transaction.objectStore(name).put(record);
      }
      transaction.oncomplete = () => {
        resolve();
      };
    });
    db.close();
  }, records);
}

/** Puts a set of a job's photographs on the phone, drawn on a canvas as the camera's are (apps/tech/src/camera). */
export async function keepPhotographs(page: Page, phase: "before" | "after", of = JOB_ID): Promise<void> {
  await page.evaluate(
    async ({ job, set, angles }) => {
      const drawn = (side: number) =>
        new Promise<Blob>((resolve, reject) => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = side;
          const pen = canvas.getContext("2d");
          for (let at = 0; at < side; at += 4) {
            pen?.fillRect(at, 0, 2, Math.random() * side);
          }
          canvas.toBlob((blob) => {
            if (blob === null) reject(new Error("no photograph"));
            else resolve(blob);
          }, "image/jpeg");
        });
      const kept = await Promise.all(
        angles.map(async (angle, taken) => {
          const [frame, small] = await Promise.all([drawn(700), drawn(300)]);
          const id = `${job}:${set}:${angle}`;
          return { id, job_id: job, angle, phase: set, frame, small, kept_at: Date.now() + taken };
        }),
      );
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("mm-tech");
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error("no store"));
        };
      });
      // Each in its own transaction, as the app keeps them.
      for (const record of kept) {
        await new Promise<void>((resolve, reject) => {
          const transaction = db.transaction("frames", "readwrite");
          transaction.objectStore("frames").put(record);
          transaction.oncomplete = () => {
            resolve();
          };
          transaction.onabort = () => {
            reject(new Error("not kept"));
          };
        });
      }
      db.close();
    },
    { job: of, set: phase, angles: ANGLES },
  );
}

/** A write of the first job's, as the phone's outbox keeps it: refused, or waiting behind one. */
export interface LeftWrite {
  readonly id: string;
  readonly kind: Step;
  readonly route: string;
  readonly body: unknown;
  readonly refused?: { readonly note: string; readonly fields: readonly string[] };
}

/** Puts writes straight into the phone's outbox, in order, as a refusal or an older build would have left them. */
export async function queuedOnPhone(page: Page, writes: readonly LeftWrite[]): Promise<void> {
  await page.evaluate(
    async ({ job, left }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("mm-tech");
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error("no store"));
        };
      });
      await new Promise<void>((resolve) => {
        const transaction = db.transaction("outbox", "readwrite");
        for (const write of left) {
          transaction.objectStore("outbox").add({
            id: write.id,
            job_id: job,
            kind: write.kind,
            path: `/tech/jobs/${job}/${write.route}`,
            body: write.body,
            queued_at: Date.now(),
            state: write.refused === undefined ? "waiting" : "refused",
            note: write.refused?.note ?? null,
            fields: write.refused?.fields ?? [],
          });
        }
        transaction.oncomplete = () => {
          resolve();
        };
      });
      db.close();
    },
    { job: JOB_ID, left: writes },
  );
}

/** The phone's position, so the design's check-in can run without a real fix. */
export async function atTheDoor(page: Page, lat = 28.39, lng = 77.07): Promise<void> {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: lat, longitude: lng });
}

/**
 * A set of the first job's photographs, kept and queued on the phone, that will not go up until what it answers is
 * called: each fails at once, or is never answered.
 */
export async function keepPhotographsThatWillNotGoUp(
  page: Page,
  phase: "before" | "after",
  how: "fail" | "stall" = "fail",
): Promise<() => Promise<void>> {
  const uploads = "**/api/tech/photos/**";
  await page.route(uploads, (route) => (how === "fail" ? route.abort() : undefined));
  await keepPhotographs(page, phase);
  await queuedOnPhone(page, [
    { id: "0198b1c2-5d3e-7a4f-8b6c-7d8e9f0a1b2c", kind: `${phase}_photos`, route: "photos", body: { phase } },
  ]);
  return () => page.unroute(uploads);
}

/**
 * Run in the page: from here until the page is loaded again, every ask of the store goes unanswered, and each ask of one
 * record is counted. A whole list read again is not: a screen reads its own once it has given up.
 */
export function silence(): void {
  const unanswered = () => new EventTarget() as unknown as IDBRequest<IDBValidKey>;
  const page = globalThis as { recordsAsked?: number };
  const counted = () => {
    page.recordsAsked = (page.recordsAsked ?? 0) + 1;
    return unanswered();
  };
  const asks = { get: counted, getAll: unanswered, getKey: counted };
  Object.assign(IDBObjectStore.prototype, asks, { put: counted, add: counted, delete: unanswered });
  Object.assign(IDBIndex.prototype, asks);
}

/** How often a store silenced has been asked for one record, or to keep one. */
export const recordsAsked = (page: Page): Promise<number> =>
  page.evaluate(() => (globalThis as { recordsAsked?: number }).recordsAsked ?? 0);

/** What one press asks of a store that never answers: the ask, and the same once more on a fresh connection. */
export const ASKED_AGAIN = 2;

/** The visit closed on the phone, as another screen's close leaves it. */
export function closedOnPhone(page: Page): Promise<void> {
  return page.evaluate(
    (jobId) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("mm-tech");
        request.onerror = () => {
          reject(new Error("no store"));
        };
        request.onsuccess = () => {
          const writing = request.result.transaction("closures", "readwrite");
          writing.objectStore("closures").put({ job_id: jobId, at: Date.now(), outcome: null, v: 1 });
          writing.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
    JOB_ID,
  );
}
