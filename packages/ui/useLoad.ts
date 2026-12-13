import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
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
const isRefused = (status: number) => status >= 400 && status < 500;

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
 * are deleted one by one: a read begun part way would come back after the last with rows gone since. Whoever holds lets
 * go as the page it is on closes.
 */
export function holdReads(): () => void {
  let holding = true;
  held += 1;
  return () => {
    if (holding) held -= 1;
    holding = false;
  };
}

/**
 * A write the API took (the apps' clients call this on each, packages/web-kit/api.ts's onWrite): whatever page shows
 * data reads it again, keeping what it shows until the answer comes, and nothing kept from before is shown again. While
 * a sheet or a drawer is open the read waits for it to close, so what someone is in the middle of is never redrawn
 * from under them, as a cancelled visit's card would take its own sheet with it; and while reads are held.
 */
export function dataChanged(): void {
  forgetKept();
  readOnceSettled();
}

function readOnceSettled(): void {
  settling ??= setTimeout(tellOnceSettled, SETTLE_MS);
}

function tellOnceSettled(): void {
  if (held > 0 || (typeof document !== "undefined" && document.querySelector("dialog[open]") !== null)) {
    settling = setTimeout(tellOnceSettled, SETTLE_MS);
    return;
  }
  settling = null;
  changes += 1;
  for (const hear of [...showing]) hear();
}

/**
 * The last answer a page that reads by itself kept under `key`, as the dispatch board does; kept here, a session's end
 * forgets it with the rest.
 */
export function keptBody(key: string): unknown {
  const answer = keptByKey.get(key);
  return answer?.ok === true ? answer.body : undefined;
}

/** Keeps a page's own last answer under `key`, for keptBody. */
export function keepBody(key: string, body: unknown): void {
  keptByKey.set(key, { ok: true, body });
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

/**
 * A page's data, fetched when the page opens, again on "Try again", and again whenever a write changes the app's
 * data, keeping what it shows meanwhile; a page opened again shows its last answer while it reads. `load` must keep
 * its identity from one render to the next (a module's function, or one held in useCallback), or it would be fetched
 * on every render. A load that throws fails as one the API never answered. `key` names what a read made anew for each
 * opening asks, everything it depends on in it, so a page opened again finds its last answer
 * (docs/decisions/0350-the-consoles-speed.md). The third returned takes the page as a write answered with it: shown at
 * once, over any read sent before, until a read after it comes or is refused, not one that got no answer; and only
 * kept where the page now shows another record.
 */
export function useLoad<T>(
  load: () => Promise<Answered<T>>,
  key?: string,
): readonly [Loaded<T>, () => void, (value: T) => void] {
  const last = keptOf(load, key) as Answered<T> | undefined;
  /** A write's answer, and the read it stands in for: it stays on screen while the reads after it get no answer. */
  const written = useRef<{ readonly read: object; readonly answer: Answered<T> } | null>(null);
  // Each answer is kept under the read and key it was asked for, never under a later key while that one's is out.
  const read = useMemo(() => {
    const ask = async () => {
      const before = written.current;
      const answer = await load();
      const since = written.current;
      if (!answer.ok && !isRefused(answer.status)) return since?.read === ask ? since.answer : answer;
      if (answer.ok) keep(load, key, answer);
      if (since === before) written.current = null;
      return answer;
    };
    return ask;
  }, [load, key]);
  const [settled, retry, settleOn] = useAsync(
    read,
    useChanges(),
    last === undefined ? undefined : { state: "done", value: last },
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
    (value: T) => {
      const answer = { ok: true, body: value } as const;
      keep(load, key, answer);
      if (shown.current !== read) return;
      written.current = { read, answer };
      settleOn(answer);
    },
    [load, key, read, settleOn],
  );
  return [loaded, again, answered] as const;
}

interface LiveLoad<T> {
  readonly loaded: Loaded<T>;
  /** Reads again, keeping what is shown until the answer comes; a failure keeps it too. */
  readonly refresh: () => void;
  /** The same, for a change that waits on it: a value changed in place shows as it now stands once kept. */
  readonly reread: () => Promise<void>;
  /** Reads again from loading, as "Try again" does. */
  readonly retry: () => void;
  /** Takes the page as a write answered with it, as useLoad's third does: over any read sent before, until the next. */
  readonly answered: (value: T) => void;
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
  const read = useCallback(
    async (quietly: boolean) => {
      const mine = ++reads.current;
      if (!quietly) setLoaded({ state: "loading" });
      const next = await load().then(loadedFrom, (): Loaded<T> => NOT_ANSWERED);
      // A later read has the newer answer.
      if (mine !== reads.current) return;
      if (next.state === "loaded") keep(load, key, { ok: true, body: next.value });
      setLoaded((shown) => (quietly && next.state === "failed" && shown.state === "loaded" ? shown : next));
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
    const timer = window.setInterval(quietly, everyMs);
    document.addEventListener("visibilitychange", quietly);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", quietly);
    };
  }, [read, everyMs]);
  const refresh = useCallback(() => void read(true), [read]);
  const reread = useCallback(() => read(true), [read]);
  const retry = useCallback(() => void read(false), [read]);
  const shown = useRef(read);
  useEffect(() => {
    shown.current = read;
  }, [read]);
  const answered = useCallback(
    (value: T) => {
      keep(load, key, { ok: true, body: value });
      if (shown.current !== read) return;
      reads.current += 1;
      setLoaded({ state: "loaded", value });
    },
    [load, key, read],
  );
  return { loaded, refresh, reread, retry, answered };
}

function loadedOf<T>(settled: Settled<Answered<T>>): Loaded<T> {
  if (settled.state === "pending") return { state: "loading" };
  if (settled.state === "failed") return { state: "failed", notFound: false, requestId: null };
  return loadedFrom(settled.value);
}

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
