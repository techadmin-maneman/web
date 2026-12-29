// The first thing a keyboard reaches: a link past the navigation to the page's own content, out of sight until it has
// the focus.

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import styles from "./skip-link.module.css";

/** The link's look, for a page that draws its own anchor: the site's. */
export const skipLinkLook = (): string => classes(styles.skip);

/** The keyboard to the screen's `main`, a place and not a control; while none is drawn yet, it stays on the link. */
function toMain(): void {
  const main = document.querySelector<HTMLElement>("main");
  if (main === null) return;
  main.tabIndex = -1;
  main.focus();
}

export function SkipLink({
  onSkip = toMain,
  children,
}: {
  /** Where a page has its own way there. */
  readonly onSkip?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <a
      className={skipLinkLook()}
      href="#content"
      onClick={(event) => {
        event.preventDefault();
        onSkip();
      }}
    >
      {children}
    </a>
  );
}
