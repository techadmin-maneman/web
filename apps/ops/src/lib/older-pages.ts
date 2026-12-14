// A list read a page at a time, the latest first, older pages added beneath on asking. Read again, it is read as deep as
// it is shown, as one answer: a row that moved, changed or was erased since, on any page, is never drawn from before.

import { isRefused, useLoad, valueOfLoad, type Answered, type Loaded } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { goOnFrom } from "./go-on-from.ts";

/** A page of the list as the API answers it. */
interface Page {
  readonly next_cursor: string | null;
}

/** A list as deep as it was read. */
export interface Deep<P, Row> {
  /** The latest page alone. */
  readonly latest: P;
  /** Every row, the latest page's first, each once. */
  readonly rows: readonly Row[];
  /** Where the page after them starts, null with none. */
  readonly next: string | null;
  readonly pages: number;
}

/** How the next read is made, and how the last one went. */
interface Depth {
  /** How many pages it asks for. */
  pages: number;
  /** Where each page after the first began when last read, and where the one after them all would. */
  starts: readonly string[];
  /** The failure of the last, null where it was answered. */
  failed: { readonly requestId: string | null; readonly refused: boolean } | null;
}

export const useDepth = (pages = 1): RefObject<Depth> => useRef<Depth>({ pages, starts: [], failed: null });

/**
 * The latest page, then those after it, each from where the one before it ends. Where the latest ends where it did, so
 * most likely does each after it: those are asked for at once, and only one that begins elsewhere now is asked for
 * again. Where it does not, as once an entry has come in at the top, they are read in turn.
 */
async function readPages<P extends Page, Row extends { readonly id: string | number }>(
  depth: RefObject<Depth>,
  read: (cursor?: string) => Promise<Answered<P>>,
  rowsOf: (page: P) => readonly Row[],
): Promise<Answered<Deep<P, Row>>> {
  // As deep as it was asked for: a press while it is out is another read's.
  const { pages } = depth.current;
  const latest = await read();
  if (!latest.ok) return latest;
  const rows = new Map(rowsOf(latest.body).map((row) => [row.id, row]));
  const starts: string[] = [];
  let next = latest.body.next_cursor;
  const { starts: before } = depth.current;
  const asked = next !== null && next === before[0] ? before.slice(0, pages - 1) : [];
  const atOnce = await Promise.all(asked.map((start) => read(start)));
  for (let at = 0; at < pages - 1 && next !== null; at += 1) {
    starts.push(next);
    const page = (asked[at] === next ? atOnce[at] : undefined) ?? (await read(next));
    if (!page.ok) return page;
    for (const row of rowsOf(page.body)) rows.set(row.id, row);
    next = page.body.next_cursor;
  }
  depth.current.starts = next === null ? starts : [...starts, next];
  return { ok: true, body: { latest: latest.body, rows: [...rows.values()], next, pages: starts.length + 1 } };
}

/** The list as deep as `depth` asks, each page from `read` and its rows by `rowsOf`. */
export async function readDeep<P extends Page, Row extends { readonly id: string | number }>(
  depth: RefObject<Depth>,
  read: (cursor?: string) => Promise<Answered<P>>,
  rowsOf: (page: P) => readonly Row[],
): Promise<Answered<Deep<P, Row>>> {
  const answer = await readPages(depth, read, rowsOf);
  // Refused by the API, whose ID the answer carries, and not by what stands before it.
  const refused = !answer.ok && isRefused(answer.status) && answer.requestId !== null;
  depth.current.failed = answer.ok ? null : { requestId: answer.requestId, refused };
  return answer;
}

/**
 * Where the keyboard goes once the button pressed has gone with the last page: the first thing to press in the row now
 * standing where it stood. Null where the keyboard was not on it.
 */
function rowInPlaceOfPressed(): (() => HTMLElement | null) | null {
  const pressed = document.activeElement;
  if (pressed === null || pressed === document.body) return null;
  const rows = () => [...document.querySelectorAll("main li, main tbody tr")];
  const above = rows().filter(
    (row) => (row.compareDocumentPosition(pressed) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  ).length;
  return () => rows()[above]?.querySelector<HTMLElement>("a[href], button") ?? null;
}

/**
 * The press for older rows: the list read again a page deeper, which is asked for no more where it does not come. One a
 * write lands in the middle of is drawn by the page's own read after it, as deep. `onRefused`: the list is not theirs
 * to read any more.
 */
export function useOlder(
  depth: RefObject<Depth>,
  loaded: Loaded<{ readonly pages: number }>,
  reread: () => Promise<void>,
  onRefused?: () => void,
) {
  const pages = valueOfLoad(loaded)?.pages ?? 1;
  const shown = useRef(pages);
  useEffect(() => {
    shown.current = pages;
    depth.current.pages = pages;
  }, [depth, pages]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState<Depth["failed"]>(null);
  const showOlder = async () => {
    const row = rowInPlaceOfPressed();
    depth.current.pages = shown.current + 1;
    setLoadingOlder(true);
    await reread();
    setLoadingOlder(false);
    const { failed } = depth.current;
    setOlderFailed(failed);
    if (failed === null) {
      if (row !== null) goOnFrom(row);
      return;
    }
    depth.current.pages = shown.current;
    if (failed.refused) onRefused?.();
  };
  return { loadingOlder, olderFailed, showOlder };
}

/** A log of the console's, read again as deep as it is shown on each write. `read` and `rowsOf` keep their identity. */
export function useLog<P extends Page, Row extends { readonly id: string | number }>(
  read: (cursor?: string) => Promise<Answered<P>>,
  rowsOf: (page: P) => readonly Row[],
) {
  const depth = useDepth();
  const [loaded, retry, , reread] = useLoad(useCallback(() => readDeep(depth, read, rowsOf), [depth, read, rowsOf]));
  return { loaded, retry, ...useOlder(depth, loaded, reread, retry) };
}
