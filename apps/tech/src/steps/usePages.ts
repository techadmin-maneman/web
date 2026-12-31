// The pages within one step: its tasks, the hair profile's two, a consultation's options and its close. Each one passed
// is an entry of its own in the history, at the step's one address, so the phone's Back goes to the page before. Next
// leaves them beneath the step after, which counts them as it goes back to the plan (packages/ui/router.tsx, `over`).

import { figureKept } from "@maneman/ui/router";
import { afterSheets, entryState, pastLeftSheets } from "@maneman/ui/sheetHistory";
import { useEffect, useRef, useState } from "react";

const keep = (page: number) => {
  window.history.replaceState({ ...entryState(), page }, "");
};

/**
 * The page shown, from 0; the way to the next; and the arrow's, to the one before. A page read again opens where its
 * entry says, up to `most`; a step just opened, at `opensAt`.
 */
export function usePages(opensAt: number, most: number) {
  const [page, setPage] = useState(() =>
    Math.min(typeof entryState().page === "number" ? figureKept("page") : opensAt, most),
  );
  const shown = Math.min(page, most);
  const mostNow = useRef(most);
  useEffect(() => {
    mostNow.current = most;
  }, [most]);
  useEffect(() => {
    const step = window.location.pathname;
    if (figureKept("page") !== shown) keep(shown);
    const onPop = () => {
      if (window.location.pathname !== step) return;
      const to = Math.min(figureKept("page"), mostNow.current);
      if (figureKept("page") !== to) keep(to);
      setPage(to);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
    // The page it opened on alone: each after it writes its own entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const next = () => {
    afterSheets(() => {
      const kept = { page: shown + 1, passed: figureKept("passed") + 1, over: figureKept("over") + 1 };
      window.history.pushState({ ...entryState(), ...kept }, "");
      setPage(shown + 1);
    });
  };
  const before = () => {
    pastLeftSheets(() => {
      // Its entry not the one shown yet: a step back is on its way.
      if (figureKept("page") !== shown) return;
      if (figureKept("passed") > 0) window.history.back();
      else keep(shown - 1);
      setPage(shown - 1);
    });
  };
  return { page: shown, next, before };
}
