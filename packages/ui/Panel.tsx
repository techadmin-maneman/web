// The ops console's panel: a card raised off the page, headed by its title,
// with how many it holds and its actions at the right, and what it holds beneath, with room under it unless a table runs to its foot.

import { quantity } from "@maneman/web-kit/figures";
import { useContext, type ReactElement, type ReactNode, type Ref, type RefObject } from "react";
import { classes } from "./classes.ts";
import { PageTitle } from "./PageHeader.tsx";
import { hiddenLook } from "./VisuallyHidden.tsx";
import styles from "./panel.module.css";
import { typeLook } from "./type.ts";
import { useFocusOnMount } from "./useFocusOnMount.ts";

export function Panel({
  id,
  titleId,
  title,
  titleHidden = false,
  count,
  opened = false,
  headingRef,
  actions,
  className,
  ref,
  children,
}: {
  /** The section's id, which a row's button that opens it names (useRowPanel). */
  readonly id?: string | undefined;
  /** The heading's id, which names the section. */
  readonly titleId: string;
  readonly title: string;
  /** Read, not shown: a title the choice above the panel already says, as a switch between views does. */
  readonly titleHidden?: boolean;
  /**
   * How many it holds, as a queue says how many wait; none for a panel that is not a list. Nought is not shown. Or the
   * count in the page's own words and look, "423 open", on the title's line all the same.
   */
  readonly count?: number | ReactElement;
  /** Opened beneath a list by one of its rows: its heading takes the keyboard as it draws. */
  readonly opened?: boolean;
  /** For a queue whose heading takes the keyboard once a row is decided and leaves it. */
  readonly headingRef?: RefObject<HTMLHeadingElement | null>;
  /** What the head holds beside the title: a way to download the list, say. */
  readonly actions?: ReactNode;
  readonly className?: string | undefined;
  /** The section, for a panel that scrolls itself into view. */
  readonly ref?: Ref<HTMLElement>;
  readonly children: ReactNode;
}) {
  const arrived = useFocusOnMount<HTMLHeadingElement>();
  const heading = headingRef ?? (opened ? arrived : undefined);
  // A panel titled as its page is has its heading read, not shown: the page's own title says it already. So has one
  // whose title the choice above it says.
  const pageTitle = useContext(PageTitle);
  const repeats = titleHidden || pageTitle === title;
  // A caller may pass `cond && <Button />`: false, null or "" is no action, and draws no empty head.
  const hasActions = actions !== undefined && actions !== null && actions !== false && actions !== "";
  return (
    <section
      className={classes(styles.panel, className)}
      id={id}
      aria-labelledby={titleId}
      ref={ref}
      data-panel=""
      data-ground="card"
    >
      {/* A panel titled as its page draws a head only for its actions; its count goes with the title it hides. */}
      <div className={repeats && !hasActions ? undefined : styles.head} data-panel-head="">
        <div className={styles.titleLine}>
          <h2
            className={repeats ? hiddenLook : typeLook("card", styles.title)}
            id={titleId}
            ref={heading}
            tabIndex={heading === undefined ? undefined : -1}
          >
            {title}
          </h2>
          {count !== undefined && (typeof count !== "number" || count > 0) && !(repeats && !hasActions) && (
            <span className={typeLook("secondary", styles.count)}>
              {typeof count === "number" ? quantity(count) : count}
            </span>
          )}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
