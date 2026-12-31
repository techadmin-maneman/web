// What has not yet reached us, kept current: App reads the outbox whenever it
// changes, once for every screen, so a send or a supersede shows without a reload.

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { isStoreSilent, onReadAgain, onStoreSilent } from "../store/failing.ts";
import { landings } from "../store/jobs.ts";
import { events, frames, onChange, type Frame, type Queued } from "../store/outbox.ts";
import { onRefused } from "../store/refused.ts";

interface Waiting {
  readonly events: readonly Queued[];
  /** Photograph frames still on the phone, one per angle, grouped by job on the waiting screen. */
  readonly frames: readonly Frame[];
  /** False until the outbox has been read, or would not be: until then, nothing in it is known. */
  readonly read: boolean;
  /**
   * The phone has stopped reading or keeping something: what is here is its last account, and no screen says all is
   * synced, uploaded or saved.
   */
  readonly lost: boolean;
  /** How many writes had landed: one can come and go between two looks at the outbox. */
  readonly landed: number;
}

const NOTHING: Waiting = { events: [], frames: [], read: false, lost: false, landed: 0 };

/**
 * What the outbox holds and how many writes have left it, as one value that changes only when they do. A screen
 * that must re-read a job when a write lands watches this rather than the array
 * itself, which is new on every read (apps/tech/src/lib/useDay.ts).
 */
export function signatureOf(waiting: Waiting): string {
  const events = waiting.events.map((event) => `${String(event.seq)}${event.state}`).join(",");
  return `${events}|${String(waiting.frames.length)}|${String(waiting.landed)}`;
}

/** What the outbox holds, as App last read it (useOutboxSubscription). */
export const OutboxContext = createContext<Waiting>(NOTHING);

export function useOutbox(): Waiting {
  return useContext(OutboxContext);
}

/** The one reader of the outbox, which App holds and passes to every screen through OutboxContext. */
export function useOutboxSubscription(): Waiting {
  const [waiting, setWaiting] = useState<Waiting>(NOTHING);
  const silent = useSyncExternalStore(onStoreSilent, isStoreSilent);

  useEffect(() => {
    let current = true;
    let reading = 0;
    const read = () => {
      reading += 1;
      void Promise.all([events(), frames()])
        .then(
          ([queued, kept]) => {
            if (current) setWaiting({ events: queued, frames: kept, read: true, lost: false, landed: landings() });
          },
          () => {
            // A store that would not be read this time keeps the last account, and no screen waits on it; the next
            // change reads again, or the store once it answers.
            if (current) setWaiting((last) => ({ ...last, read: true, lost: true }));
          },
        )
        .finally(() => {
          reading -= 1;
        });
    };
    read();
    const stops = [
      onChange(read),
      // A photograph of the door goes with a refused visit.
      onRefused(read),
      onReadAgain(() => {
        if (reading === 0) read();
      }),
    ];
    return () => {
      current = false;
      for (const stop of stops) stop();
    };
  }, []);

  return useMemo(() => (silent ? { ...waiting, lost: true } : waiting), [waiting, silent]);
}
