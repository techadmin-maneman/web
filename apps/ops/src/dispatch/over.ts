// What stands over the dispatch board (./DispatchScreen.tsx): the drawer a block opened, the panel a change to its
// visit opened, a day's routes, and a call the last action left to make. A change replaces the drawer it was asked from.

import { say } from "@maneman/ui/say";
import { useMemo, useReducer } from "react";
import type { Changing } from "./ChangePanel.tsx";
import type { Job } from "./job.ts";
import type { Notice } from "./landing.ts";

export interface Over {
  readonly opened: Job | null;
  readonly changing: Changing | null;
  readonly routesOn: string | null;
  /** A call still to make. */
  readonly notice: Notice | null;
}

type Step =
  | { readonly kind: "open"; readonly job: Job | null }
  | { readonly kind: "change"; readonly changing: Changing | null }
  | { readonly kind: "routes"; readonly date: string | null }
  | { readonly kind: "notice"; readonly notice: Notice | null };

const NOTHING: Over = { opened: null, changing: null, routesOn: null, notice: null };

function next(over: Over, step: Step): Over {
  switch (step.kind) {
    case "open":
      return { ...over, opened: step.job };
    case "change":
      // The panel takes the drawer's place, and the line the board said before it goes.
      return step.changing === null
        ? { ...over, changing: null }
        : { ...over, opened: null, notice: null, changing: step.changing };
    case "routes":
      return { ...over, routesOn: step.date };
    case "notice":
      return { ...over, notice: step.notice };
  }
}

/** What stands over the board, and a setter for each part of it, each the same from one draw to the next. */
export function useOver() {
  const [over, dispatch] = useReducer(next, NOTHING);
  const set = useMemo(
    () => ({
      opened: (job: Job | null) => {
        dispatch({ kind: "open", job });
      },
      changing: (changing: Changing | null) => {
        dispatch({ kind: "change", changing });
      },
      routesOn: (date: string | null) => {
        dispatch({ kind: "routes", date });
      },
      /** Kept over the board where there is a call to make; anything else is said once, at the window's foot. */
      notice: (notice: Notice | null) => {
        const stays = notice !== null && (notice.call !== null || notice.toCall === true);
        if (notice !== null && !stays) say({ words: notice.text, tone: notice.tone === "done" ? "done" : "failed" });
        dispatch({ kind: "notice", notice: stays ? notice : null });
      },
    }),
    [],
  );
  return [over, set] as const;
}
