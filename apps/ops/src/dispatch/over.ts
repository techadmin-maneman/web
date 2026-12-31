// What stands over the dispatch board (./DispatchScreen.tsx): the drawer a block opened and the change to its visit
// it is a step into, a day's routes, and a call the last action left to make.

import { say } from "@maneman/ui/say";
import { useMemo, useReducer } from "react";
import type { Board } from "../api.ts";
import type { Changing } from "./ChangePanel.tsx";
import { blockOn, idOf, type Job } from "./job.ts";
import type { Notice } from "./landing.ts";

export interface Over {
  readonly opened: Job | null;
  /** The visit opened is on no technician's day now, by the board read behind its drawer. */
  readonly isGone: boolean;
  readonly changing: Changing | null;
  readonly routesOn: string | null;
  /** A call still to make. */
  readonly notice: Notice | null;
}

type Step =
  | { readonly kind: "open"; readonly job: Job | null }
  | { readonly kind: "reread"; readonly board: Board }
  | { readonly kind: "change"; readonly changing: Changing | null }
  | { readonly kind: "routes"; readonly date: string | null }
  | { readonly kind: "notice"; readonly notice: Notice | null };

const NOTHING: Over = { opened: null, isGone: false, changing: null, routesOn: null, notice: null };

/** The visit opened, as the board has it now: one no longer there stays as it was, for the step over it to say why. */
function reread(over: Over, board: Board): Over {
  if (over.opened?.kind !== "block") return over;
  const now = blockOn(board, idOf(over.opened));
  return { ...over, opened: now ?? over.opened, isGone: now === null };
}

function next(over: Over, step: Step): Over {
  switch (step.kind) {
    case "open":
      return { ...over, opened: step.job, isGone: false, changing: null };
    case "reread":
      return reread(over, step.board);
    case "change":
      return { ...over, changing: step.changing };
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
      reread: (board: Board) => {
        dispatch({ kind: "reread", board });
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
