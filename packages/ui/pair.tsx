// Two buttons that halve a sheet's row, No at the left: one under the other where either's words would take more than
// two lines of its half. A question's answers (./ConfirmSheet.tsx), and the ActionBar at any sheet's foot (./Sheet.tsx).

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { classes } from "./classes.ts";
import styles from "./pair.module.css";

/** More lines than a button of a pair may take before the two stand one under the other. */
const LINES_MOST = 2.5;

const linesOf = (button: Element): number => {
  const { paddingTop, paddingBottom, lineHeight } = getComputedStyle(button);
  return (button.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)) / parseFloat(lineHeight);
};

/** Its words themselves, whatever height the button is given. */
const wraps = (button: Element): boolean =>
  (button.firstElementChild?.clientHeight ?? 0) > 1.5 * parseFloat(getComputedStyle(button).lineHeight);

export function Pair({
  className,
  children,
}: {
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const measure = () => {
    const at = row.current;
    if (at === null) return;
    delete at.dataset.stacked;
    const buttons = [...at.querySelectorAll("button")];
    // Read at rest and kept while one is busy: its spinner has a line of its own only above words of one line.
    if (!buttons.some((each) => each.getAttribute("aria-busy") === "true")) {
      for (const each of buttons) each.toggleAttribute("data-wraps", wraps(each));
    }
    if (buttons.some((each) => linesOf(each) > LINES_MOST)) at.dataset.stacked = "";
  };
  useLayoutEffect(measure);
  // Its sheet opens after it is drawn, and until then its buttons have no height to measure.
  useLayoutEffect(() => {
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (row.current !== null) sized?.observe(row.current);
    window.addEventListener("resize", measure);
    return () => {
      sized?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return (
    <div ref={row} className={classes(styles.pair, className)}>
      {children}
    </div>
  );
}
