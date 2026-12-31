import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useAsync, type Settled } from "./useAsync.ts";

/** A call's answer, as packages/web-kit/api.ts gives it, cut to what a page needs. */
export type Answered<T> =
  | { readonly ok: true; readonly body: T }
  | { readonly ok: false; readonly status: number; readonly requestId: string | null };

/**
 * `notFound`: the API has no such thing for this person, which trying again will not change. `requestId`: the API's
 * ID for the call, for the person to quote; null when the API never answered.
 */
export type Loaded<T> =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly notFound: boolean; readonly requestId: string | null }
  | { readonly state: "loaded"; readonly value: T };

/** Whether the API answered that this is not theirs to read, or not there: it speaks of the page, as no answer does not. */
export const isRefused = (status: number) => status >= 400 && status < 500;

// ---- What the app's writes change ----------------------------------------------------------------------------------

/**
 * Each read's last answer, by the read, or by the key a page gives it where its read is made anew for each opening:
 * a page opened again shows it at once, and reads again behind it.
 */
let kept = new WeakMap<object, Answered<unknown>>();
let keptByKey = new Map<string, Answered<unknown>>();

/** A read's last answer, by its key where it has one. */
const keptOf = (load: object, key: string | undefined) => (key === undefined ? kept.get(load) : keptByKey.get(key));

function keep(load: object, key: string | undefined, answer: Answered<unknown>): void {
  if (key === undefined) kept.set(load, answer);
  else keptByKey.set(key, answer);
}

/** Forgets one read's last answer, as it is refused to the person since. */
function forget(load: object, key: string | undefined): void {
  if (key === undefined) kept.delete(load);
  else keptByKey.delete(key);
}

/** How many writes the API has taken, so an answer of before one is not taken for what stands after it. */
let writes = 0;
/** How many times the app's writes have changed what it shows, and who is showing it. */
let changes = 0;
const showing = new Set<() => void>();
/** A run of writes, as a phone's queue sends, is heard as one change once it settles. */
const SETTLE_MS = 250;
let settling: ReturnType<typeof setTimeout> | null = null;

/** How many runs of writes are under way that draw their own end. */
let held = 0;

/**
 * Holds what writes, a page's timer or a return to its tab would have read again until let go, as while several rows
 * are deleted one by one: a read begun part way would come back after the last with rows gone since.
 */
export function holdReads(): () => void {
  let holding = true;
  held += 1;
  return () => {
    if (holding) held -= 1;
    holding = false;
  };
}

/** Whether reads are held, for a page that reads again by a timer of its own. */
export const areReadsHeld = (): boolean => held > 0;

/** Holds reads while `isHolding`, as while a sheet is open over what they would redraw, and never past its page. */
export function useHoldReads(isHolding: boolean): void {
  useEffect(() => (isHolding ? holdReads() : undefined), [isHolding]);
}

/**
 * Runs several writes with reads held until the last is answered, or until the page they are sent from closes; one run
 * after that holds none.
 */
export function useHeldReads(): (run: () => Promise<void>) => Promise<void> {
  const holds = useRef<Set<() => void> | null>(null);
  useEffect(() => {
    const open = new Set<() => void>();
    holds.current = open;
    return () => {
      holds.current = null;
      for (const letGo of open) letGo();
    };
  }, []);
  return useCallback(async (run) => {
    const open = holds.current;
    if (open === null) return run();
    const letGo = holdReads();
    open.add(letGo);
    await run().finally(() => {
      open.delete(letGo);
      letGo();
    });
  }, []);
}

/**
 * A write the API took (the apps' clients call this on each, packages/web-kit/api.ts's onWrite): whatever page shows
 * data reads it again, keeping what it shows until the answer comes, and nothing kept from before is shown again. While
 * a sheet or a drawer is open the read waits for it to close, so what someone is in the middle of is never redrawn
 * from under them, as a cancelled visit's card would take its own sheet with it; and while reads are held.
 */
export function dataChanged(): void {
  writes += 1;
  forgetKept();
  readOnceSettled();
}

/** Every page reads again, and draws what fails as it does on opening. */
function pagesRead(): void {
  changes += 1;
  for (const hear of [...showing]) hear();
}
/** What is done once writes settle: `pagesRead`, or `readNow`'s own, which a write's takes the place of. */
let onceSettled = pagesRead;

function readOnceSettled(reads = pagesRead): void {
  if (settling === null || reads === pagesRead) onceSettled = reads;
  settling ??= setTimeout(tellOnceSettled, SETTLE_MS);
}

function tellOnceSettled(): void {
  if (held > 0 || (typeof document !== "undefined" && document.querySelector("dialog[open]") !== null)) {
    settling = setTimeout(tellOnceSettled, SETTLE_MS);
    return;
  }
  settling = null;
  onceSettled();
}

/** Reads what one page shows again, keeping it until the answer comes: whether one came, or that it was refused. */
type ReadsAgain = () => Promise<boolean | "refused">;
/** Every page's, for as long as it is drawn: whether it was answered, a refusal being an answer. */
const onScreen = new Set<() => Promise<boolean>>();
/** All of them at once: whether every one was answered. */
const allRead = async () =>
  (await Promise.all([...onScreen].map((reads) => reads().catch(() => false)))).every(Boolean);
/** The longest the console is held for them: one that fails or hangs is no reason to stop the rest. */
const READ_WITHIN_MS = 10_000;

/**
 * `reads`, for `readNow`, while the page is drawn; gives back what it shows. One that says already that it failed has no
 * more to say. What a page shows and may no longer read goes by the read after a write, once any drawer over it closes.
 */
function useOnScreen(reads: ReadsAgain, state: Loaded<unknown>["state"]): RefObject<Loaded<unknown>["state"]> {
  const shown = useRef(state);
  useEffect(() => {
    shown.current = state;
  }, [state]);
  useEffect(() => {
    const readsAgain = async () => {
      const read = await reads();
      if (read === "refused" && shown.current === "loaded") readOnceSettled();
      return read !== false || shown.current === "failed";
    };
    onScreen.add(readsAgain);
    return () => {
      onScreen.delete(readsAgain);
    };
  }, [reads]);
  return shown;
}

/**
 * Everything on screen read again at once, over an open drawer too, as an Undo has ended, kept or lost: whether all of it
 * was answered in time. What had no answer stays as it was. Nothing read before is kept. The read a write has waiting
 * is made here, and waits on where not all was answered: what the page beneath a drawer shows is from before that write.
 * It is tried once more as the drawer closes, and `unread` called where it fails again with no write taken since.
 */
export async function readNow(unread: () => void): Promise<boolean> {
  writes += 1;
  forgetKept();
  const waited = settling !== null;
  if (settling !== null) clearTimeout(settling);
  settling = null;
  let late: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<boolean>((end) => {
    late = setTimeout(end, READ_WITHIN_MS, false);
  });
  const isRead = await Promise.race([allRead(), limit]);
  clearTimeout(late);
  if (waited && !isRead) {
    readOnceSettled(() => {
      const begun = writes;
      void allRead().then((isAll) => {
        if (!isAll && begun === writes) unread();
      });
    });
  }
  return isRead;
}

/**
 * The last answer a page that reads by itself kept under `key`, as the dispatch board does; kept here, a session's end
 * forgets it with the rest.
 */
export function keptBody(key: string): unknown {
  const answer = keptByKey.get(key);
  return answer?.ok === true ? answer.body : undefined;
}

/**
 * Keeps a page's own last answer under `key`, for keptBody; called before its read is sent, as one a write was taken
 * since is not kept.
 */
export function keeperOf(key: string): (body: unknown) => void {
  const begun = writes;
  return (body) => {
    if (begun === writes) keptByKey.set(key, { ok: true, body });
  };
}

/** Forgets every read's last answer, as a session ends, so whoever signs in next on the device is shown none of it. */
export function forgetKept(): void {
  kept = new WeakMap();
  keptByKey = new Map();
}

const hearChanges = (hear: () => void) => {
  showing.add(hear);
  return () => {
    showing.delete(hear);
  };
};

/** How many times writes have changed the app's data, which a page reads again on. */
const useChanges = () => useSyncExternalStore(hearChanges, () => changes);

/** What a write makes of the page: the whole of it as the write answered, or a change to what is shown by then. */
type Change<T> = T | ((now: T) => T);

/**
 * A read's answer, the read it is of, as a page gone on to another record still shows the last one's until it comes,
 * and how many writes it has in it.
 */
interface Read<T> {
  readonly of: object;
  readonly answer: Answered<T>;
  readonly writes: number;
}

/**
 * The page as a write leaves it, null for a change with no page to make it to. A change made to a page that had missed an
 * earlier write leaves it missing that write; as does one told for a run of several, whose others it cannot be told from.
 */
function leftBy<T>(next: Change<T>, was: Read<T> | null): Omit<Read<T>, "of"> | null {
  if (typeof next !== "function") return { answer: { ok: true, body: next }, writes };
  if (was?.answer.ok !== true) return null;
  const body = (next as (now: T) => T)(was.answer.body);
  return { answer: { ok: true, body }, writes: was.writes < writes - 1 ? was.writes : writes };
}

/**
 * A page's data, fetched when the page opens, again on "Try again", and again whenever a write changes the app's
 * data, keeping what it shows meanwhile; a page opened again shows its last answer while it reads. `load` must keep
 * its identity from one render to the next (a module's function, or one held in useCallback), or it would be fetched
 * on every render. A load that throws fails as one the API never answered. `key` names what a read made anew for each
 * opening asks, everything it depends on in it, so a page opened again finds its last answer
 * (docs/decisions/0350-the-consoles-speed.md). The third returned takes the page as a write left it, whole or as a
 * change to what is shown by then: shown at once, over any read sent before, until a read after it comes or is refused,
 * or gets no answer once the API has taken another write; and only kept where the page now shows another record. The
 * fourth reads again without waiting for a drawer to close, for a change whose drawer shows it as it now stands; the
 * page's own read waits for its answer, so it has the last word.
 */
export function useLoad<T>(
  load: () => Promise<Answered<T>>,
  key?: string,
): readonly [Loaded<T>, () => void, (next: Change<T>) => void, () => Promise<void>] {
  const last = keptOf(load, key) as Answered<T> | undefined;
  /** The page as the last write left it. */
  const written = useRef<Read<T> | null>(null);
  /** Counts the reads sent: one let go for a later one says nothing of what was written. */
  const asked = useRef(0);
  // Each answer is kept under the read and key it was asked for, never under a later key while that one's is out.
  const read = useMemo(() => {
    const ask = async (): Promise<Read<T>> => {
      const mine = ++asked.current;
      const [before, begun] = [written.current, writes];
      const answer = await load();
      const since = written.current;
      if (!answer.ok && !isRefused(answer.status)) {
        // No answer: the page stays as the last write left it, unless another has changed it unseen.
        return since?.of === ask && since.writes === writes ? since : { of: ask, answer, writes: begun };
      }
      if (!answer.ok) forget(load, key);
      else if (begun === writes) keep(load, key, answer);
      if (since === before && mine === asked.current) written.current = null;
      return { of: ask, answer, writes: begun };
    };
    return ask;
  }, [load, key]);
  const [settled, retry, settleOn] = useAsync(
    read,
    useChanges(),
    last === undefined ? undefined : { state: "done", value: { of: read, answer: last, writes } },
  );
  const loaded = useMemo(() => loadedOf(settled), [settled]);
  /** The read on screen, which a write sent from the record shown before it must not draw over. */
  const shown = useRef(read);
  useEffect(() => {
    shown.current = read;
  }, [read]);
  /** Asked again from loading, the read's own answer is shown, a failure too: no write's stands in for it. */
  const again = useCallback(() => {
    written.current = null;
    retry();
  }, [retry]);
  const answered = useCallback(
    (next: Change<T>) => {
      if (shown.current !== read) {
        if (typeof next !== "function") keep(load, key, { ok: true, body: next });
        return;
      }
      settleOn((now) => {
        const left = leftBy(next, now.state === "done" && now.value.of === read ? now.value : null);
        if (left === null) return null;
        if (left.writes === writes) keep(load, key, left.answer);
        written.current = { of: read, ...left };
        return written.current;
      });
    },
    [load, key, read, settleOn],
  );
  const holding = useHeldReads();
  const reread = useCallback(
    () =>
      holding(async () => {
        const begun = writes;
        const { answer } = await read();
        if (answer.ok && begun === writes) answered(answer.body);
      }),
    [holding, read, answered],
  );
  const readsAgain = useCallback(async (): ReturnType<ReadsAgain> => {
    const begun = writes;
    const { answer } = await read();
    // Under another key by now, whose own read is the newer.
    if (shown.current !== read) return true;
    if (!answer.ok) return isRefused(answer.status) && "refused";
    if (begun !== writes) return readsAgain();
    answered(answer.body);
    return true;
  }, [read, answered]);
  useOnScreen(readsAgain, loaded.state);
  return [loaded, again, answered, reread] as const;
}

interface LiveLoad<T> {
  readonly loaded: Loaded<T>;
  /** Reads again, keeping what is shown until the answer comes; a failure keeps it too. */
  readonly refresh: () => void;
  /** The same, for a change that waits on it: a value changed in place shows as it now stands once kept. */
  readonly reread: () => Promise<void>;
  /** Reads again from loading, as "Try again" does. */
  readonly retry: () => void;
  /** Takes the page as a write answered with it, whole or as a change to what is shown: over any read sent before. */
  readonly answered: (next: Change<T>) => void;
}

const NOT_ANSWERED = { state: "failed", notFound: false, requestId: null } as const;

/**
 * A page's data that keeps itself current: fetched when the page opens, again every `everyMs` while the page is in
 * view and as soon as it comes back into view, either waiting while reads are held, and on `refresh`. Only the first
 * read, and "Try again", show loading or a failure; a read again keeps what is shown, so a list being worked through
 * never blanks. `load` keeps its identity from one render to the next, as useLoad's does, and `key` is as useLoad's.
 */
export function useLiveLoad<T>(load: () => Promise<Answered<T>>, everyMs: number, key?: string): LiveLoad<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>(() => {
    const last = keptOf(load, key) as Answered<T> | undefined;
    return last === undefined ? { state: "loading" } : loadedFrom(last);
  });
  const reads = useRef(0);
  /** How many reads are out, which the timer waits for: each tick letting the last one go, a slow list would never come. */
  const out = useRef(0);
  const read = useCallback(
    async (quietly: boolean) => {
      const mine = ++reads.current;
      const begun = writes;
      if (!quietly) setLoaded({ state: "loading" });
      out.current += 1;
      const answer = await load().catch(() => null);
      const next = answer === null ? NOT_ANSWERED : loadedFrom(answer);
      out.current -= 1;
      // A later read has the newer answer.
      if (mine !== reads.current) return null;
      // One from before a write is shown, and not kept: what the write took away would be shown again on opening.
      if (next.state === "loaded" && begun === writes) keep(load, key, { ok: true, body: next.value });
      setLoaded((shown) => (quietly && next.state === "failed" && shown.state === "loaded" ? shown : next));
      return answer !== null && (answer.ok || isRefused(answer.status));
    },
    [load, key],
  );
  useEffect(() => {
    // Another key's rows are never shown under this one: its own last answer while it reads, or loading.
    const last = keptOf(load, key) as Answered<T> | undefined;
    if (last !== undefined) setLoaded(loadedFrom(last));
    void read(last !== undefined);
  }, [read, load, key]);
  // A write that changed the app's data is read again, as it would be on the next tick.
  const changed = useChanges();
  const opened = useRef(changed);
  useEffect(() => {
    if (changed !== opened.current) void read(true);
  }, [changed, read]);
  useEffect(() => {
    const quietly = () => {
      if (document.visibilityState !== "visible") return;
      if (held > 0) readOnceSettled();
      else void read(true);
    };
    const timer = window.setInterval(() => {
      if (out.current === 0) quietly();
    }, everyMs);
    document.addEventListener("visibilitychange", quietly);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", quietly);
    };
  }, [read, everyMs]);
  const refresh = useCallback(() => void read(true), [read]);
  const reread = useCallback(async () => {
    await read(true);
  }, [read]);
  const retry = useCallback(() => void read(false), [read]);
  const shown = useRef(read);
  useEffect(() => {
    shown.current = read;
  }, [read]);
  const readsAgain = useCallback(async (): Promise<boolean> => {
    const isRead = await read(true);
    if (isRead !== null) return isRead;
    // Overtaken: by a read of the same list, or by the list under another key, whose own read is the newer.
    return shown.current === read ? readsAgain() : true;
  }, [read]);
  const now = useOnScreen(readsAgain, loaded.state);
  const answered = useCallback(
    (next: Change<T>) => {
      const isChange = typeof next === "function";
      if (!isChange) keep(load, key, { ok: true, body: next });
      if (shown.current !== read || (isChange && now.current !== "loaded")) return;
      reads.current += 1;
      setLoaded((was) => {
        if (!isChange) return { state: "loaded", value: next };
        return was.state === "loaded" ? { state: "loaded", value: (next as (now: T) => T)(was.value) } : was;
      });
    },
    [load, key, read, now],
  );
  return { loaded, refresh, reread, retry, answered };
}

function loadedOf<T>(settled: Settled<Read<T>>): Loaded<T> {
  if (settled.state === "pending") return { state: "loading" };
  if (settled.state === "failed") return { state: "failed", notFound: false, requestId: null };
  return loadedFrom(settled.value.answer);
}

/** A read the person may not make, answered at once as refused, so nothing is asked of the API. */
export const unread = () => Promise.resolve({ ok: false as const, status: 403, requestId: null });

/** What a page has read, for one that draws its own loading and failure; null until it comes, and once it has failed. */
export const valueOfLoad = <T>(loaded: Loaded<T>): T | null => (loaded.state === "loaded" ? loaded.value : null);

function loadedFrom<T>(answer: Answered<T>): Loaded<T> {
  if (answer.ok) return { state: "loaded", value: answer.body };
  return { state: "failed", notFound: answer.status === 404, requestId: answer.requestId };
}

/** The failed call's request ID, for a page that draws its failure without asking which state it is in. */
export function failedRequestId(loaded: Loaded<unknown>): string | null {
  return loaded.state === "failed" ? loaded.requestId : null;
}

/**
 * What a page draws of its data: `loading` while it comes, `failed` if it did
 * not, and `loaded` with it once it has.
 */
export function whenLoaded<T>(
  loaded: Loaded<T>,
  shown: { readonly loading: ReactNode; readonly failed: ReactNode; readonly loaded: (value: T) => ReactNode },
): ReactNode {
  if (loaded.state === "loading") return shown.loading;
  if (loaded.state === "failed") return shown.failed;
  return shown.loaded(loaded.value);
}
