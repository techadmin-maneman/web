// A long list read a page at a time from the API: what it is narrowed to, the pages before the one shown, and the two
// buttons beneath it, with where it stands between them.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { useState } from "react";
import { clients } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./list-pages.module.css";

const copy = clients.list;

interface Paged {
  readonly cursor?: string | undefined;
}

/** A list's query, opened as its address has it and kept there as it changes, and the way between its pages. */
export function useListPages<Query extends Paged>(opened: () => Query, keep: (query: Query) => void) {
  const [query, setQuery] = useState(opened);
  // The pages before this one, by their cursors, for Previous: the first page's is undefined. A list opened at a page
  // from its address has none, and its Previous goes to the first.
  const [trail, setTrail] = useState<readonly (string | undefined)[]>([]);
  const go = (next: Query, earlier: readonly (string | undefined)[] = []) => {
    keep(next);
    setQuery(next);
    setTrail(earlier);
  };
  const at = (cursor: string | undefined): Query => {
    const { cursor: _, ...first } = query;
    return (cursor === undefined ? first : { ...first, cursor }) as Query;
  };
  const later = query.cursor !== undefined;
  return {
    query,
    /** Narrowed afresh, from its first page. */
    change: (next: Query) => {
      go(next);
    },
    later,
    /** Which page this is, from 1; null for one opened from its address. */
    page: later && trail.length === 0 ? null : trail.length + 1,
    previous: () => {
      go(at(trail.at(-1)), trail.slice(0, -1));
    },
    next: (cursor: string) => {
      go(at(cursor), [...trail, query.cursor]);
    },
  };
}

/** Previous and Next beneath a list, and what of it is shown; nothing for a list of one page. */
export function ListPages(props: {
  readonly pages: Pick<ReturnType<typeof useListPages>, "later" | "page" | "previous" | "next">;
  /** The cursor of the page after this one; null on the last. */
  readonly nextCursor: string | null;
  /** How many the page shows, how many a full page does, and how many there are where that is known. */
  readonly shown: { readonly rows: number; readonly perPage: number; readonly total: number | undefined };
}) {
  const { pages, nextCursor, shown } = props;
  if (!pages.later && nextCursor === null) return null;
  const { page } = pages;
  const first = ((page ?? 1) - 1) * shown.perPage + 1;
  return (
    <div className={styles.pages}>
      <Button
        icon={ACTION_ICONS.chevronLeft}
        variant="secondary"
        size="small"
        disabled={!pages.later}
        onClick={pages.previous}
      >
        {copy.previous}
      </Button>
      {page !== null && (
        <span className={typeLook("body", styles.page)}>
          {shown.total === undefined ? copy.page(page) : copy.range(first, first + shown.rows - 1, shown.total)}
        </span>
      )}
      <Button
        icon={ACTION_ICONS.chevronRight}
        variant="secondary"
        size="small"
        disabled={nextCursor === null}
        onClick={() => {
          if (nextCursor !== null) pages.next(nextCursor);
        }}
      >
        {copy.next}
      </Button>
    </div>
  );
}
