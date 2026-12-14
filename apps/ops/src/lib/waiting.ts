// The task board, read once for the Tasks screen and the navigation's counts both, in the header's city (./city.ts).
// The navigation reads it again as a page opens or the window comes back into view, at most once a minute, and at
// once when another city is chosen.

import type { Loaded } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { api, type Answer, type Tasks } from "../api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { useCity } from "./city.ts";

const FRESH_MS = 60_000;

/** The board as last read, and the city it was read for; null for every city. */
let board: { readonly tasks: Tasks; readonly city: string | null } | null = null;
let readAt = 0;
/** The last read, where it did not come, and the city it was for; null once another is under way. */
let missed: { readonly city: string | null; readonly requestId: string | null } | null = null;
/** The read under way: the call it waits on, and its answer once the board is kept. */
let reading: { readonly call: Promise<Answer<Tasks>>; readonly answer: Promise<Answer<Tasks>> } | null = null;
const listeners = new Set<() => void>();

function tell(): void {
  for (const listener of listeners) listener();
}

/**
 * Reads the board afresh for the city, or joins the read for it already under way: while the client shares that one's
 * call, which it never does past a write's answer, as the read may be of before it.
 */
export function readTasks(city: string | null): Promise<Answer<Tasks>> {
  const call = api.tasks(city);
  if (reading?.call === call) return reading.answer;
  const answer = call.then((answered) => {
    // Read again since, for another city or after a write: that read is the one shown.
    if (reading?.answer !== answer) return answered;
    reading = null;
    if (answered.ok) {
      board = { tasks: answered.body, city };
      readAt = apiNow();
    } else {
      missed = { city, requestId: answered.requestId };
    }
    tell();
    return answered;
  });
  reading = { call, answer };
  missed = null;
  tell();
  return answer;
}

function readIfStale(city: string | null): void {
  if (board?.city === city && apiNow() - readAt < FRESH_MS) return;
  void readTasks(city);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The board as last read for the header's city, for a person whose calls to it go ahead; null until it has been. */
export function useTaskBoard(mayRead: boolean): Tasks | null {
  const { city } = useCity();
  useEffect(() => {
    if (!mayRead) return;
    const again = () => {
      readIfStale(city);
    };
    again();
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener("focus", again);
    };
  }, [mayRead, city]);
  const read = useSyncExternalStore(subscribe, () => board);
  return mayRead && read?.city === city ? read.tasks : null;
}

/** The board for a page that is nothing without it: read, on its way, or not come, and how to read it again. */
export function useTaskRead(): readonly [Loaded<Tasks>, () => void] {
  const { city } = useCity();
  const tasks = useTaskBoard(true);
  const last = useSyncExternalStore(subscribe, () => missed);
  const again = useCallback(() => {
    void readTasks(city);
  }, [city]);
  // A page, or another city, opens on a read of its own, never on an earlier one's failure.
  const [opened, setOpened] = useState({ city, missed });
  if (opened.city !== city) setOpened({ city, missed });
  if (tasks !== null) return [{ state: "loaded", value: tasks }, again];
  if (last?.city !== city || last === opened.missed) return [{ state: "loading" }, again];
  return [{ state: "failed", notFound: false, requestId: last.requestId }, again];
}
