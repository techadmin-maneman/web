// The columns each person chose for each of the Marketing page's views, kept in this browser with the e-mail of who
// chose them, as the city is (../lib/city.ts), so they are theirs alone and let go where someone else signs in.

import { useLoad } from "@maneman/ui/useLoad";
import { useState } from "react";
import { whoami } from "../lib/access.ts";
import { COLS, type ViewId } from "./figures.ts";

const KEPT = "ops.marketing-columns";
type Chosen = Partial<Record<ViewId, readonly string[]>>;
const KNOWN = new Set(COLS.map((c) => c.id));

function keptFor(who: string | null): Chosen {
  if (who === null) return {};
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "null");
    if (typeof kept !== "object" || kept === null) return {};
    const { who: whose, views } = kept as Record<string, unknown>;
    if (whose !== who || typeof views !== "object" || views === null) return {};
    return Object.fromEntries(
      Object.entries(views as Record<string, unknown>)
        .filter((entry): entry is [ViewId, unknown[]] => Array.isArray(entry[1]))
        .map(([view, ids]) => [view, ids.filter((id): id is string => typeof id === "string" && KNOWN.has(id))]),
    );
  } catch {
    return {};
  }
}

function keep(who: string, views: Chosen): void {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ who, views }));
  } catch {
    // Kept for this visit alone.
  }
}

/** What each view shows for the person signed in, and the way to change it; undefined for a view as it comes. */
export function useColumns() {
  const [loaded] = useLoad(whoami);
  const who = loaded.state === "loaded" ? loaded.value.signed_in_as : null;
  const [own, setOwn] = useState<{ who: string | null; views: Chosen }>({ who: null, views: {} });
  const views = own.who === who ? own.views : keptFor(who);
  return {
    views,
    choose: (view: ViewId, ids: readonly string[] | undefined) => {
      const next = { ...views, [view]: ids };
      setOwn({ who, views: next });
      if (who !== null) keep(who, next);
    },
  };
}
