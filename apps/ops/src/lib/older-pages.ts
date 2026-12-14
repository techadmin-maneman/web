// A list read a page at a time, the latest first, older pages added beneath on asking. Read again, it is read as deep as
// it is shown, as one answer: a row that moved, changed or was erased since, on any page, is never drawn from before.

import { useLoad, valueOfLoad, type Answered, type Loaded } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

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

/** How many pages the next read asks for, and the failure of the last one, null where it was answered. */
interface Depth {
  pages: number;
  failed: { readonly requestId: string | null } | null;
}

export const useDepth = (pages = 1): RefObject<Depth> => useRef<Depth>({ pages, failed: null });

async function readPages<P extends Page, Row extends { readonly id: string | number }>(
  pages: number,
  read: (cursor?: string) => Promise<Answered<P>>,
  rowsOf: (page: P) => readonly Row[],
): Promise<Answered<Deep<P, Row>>> {
  const latest = await read();
  if (!latest.ok) return latest;
  const rows = new Map(rowsOf(latest.body).map((row) => [row.id, row]));
  let next = latest.body.next_cursor;
  let had = 1;
  while (had < pages && next !== null) {
    const page = await read(next);
    if (!page.ok) return page;
    for (const row of rowsOf(page.body)) rows.set(row.id, row);
    next = page.body.next_cursor;
    had += 1;
  }
  return { ok: true, body: { latest: latest.body, rows: [...rows.values()], next, pages: had } };
}

/** The list as deep as `depth` asks, each page from `read` and its rows by `rowsOf`. */
export async function readDeep<P extends Page, Row extends { readonly id: string | number }>(
  depth: RefObject<Depth>,
  read: (cursor?: string) => Promise<Answered<P>>,
  rowsOf: (page: P) => readonly Row[],
): Promise<Answered<Deep<P, Row>>> {
  const answer = await readPages(depth.current.pages, read, rowsOf);
  depth.current.failed = answer.ok ? null : { requestId: answer.requestId };
  return answer;
}

/** The press for older rows: the list read again a page deeper, which is asked for no more where it does not come. */
export function useOlder(
  depth: RefObject<Depth>,
  loaded: Loaded<{ readonly pages: number }>,
  reread: () => Promise<void>,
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
    depth.current.pages = shown.current + 1;
    setLoadingOlder(true);
    await reread();
    setLoadingOlder(false);
    setOlderFailed(depth.current.failed);
    depth.current.pages = shown.current;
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
  return { loaded, retry, ...useOlder(depth, loaded, reread) };
}
