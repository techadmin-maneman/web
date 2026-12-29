// The ops console's panel: a card raised off the page, headed by its title,
// with how many it holds beside it and its actions at the right, and what it holds beneath, with room under it unless a
// table runs to its foot. Its head stands while what it holds is on its way, has failed or is none.
//
// Folded, it holds what is switched off, retired or paused, beneath the live list's: closed until asked for, its head the
// way it opens, saying how many. Never mixed in with what is in use, and only where there is any.

import { quantity } from "@maneman/web-kit/figures";
import { GLYPHS } from "@maneman/brand/icons";
import { useContext, type ReactElement, type ReactNode, type Ref, type RefObject } from "react";
import { cardLook } from "./Card.tsx";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { PageTitle } from "./PageHeader.tsx";
import { hiddenLook } from "./VisuallyHidden.tsx";
import styles from "./panel.module.css";
import { typeLook } from "./type.ts";
import { useFocusOnMount } from "./useFocusOnMount.ts";

/** Closed, its head what opens it. */
function Folded(props: {
  readonly id: string | undefined;
  readonly titleId: string;
  readonly title: string;
  readonly many: ReactNode;
  readonly line: string | undefined;
  readonly className: string | undefined;
  readonly ref: Ref<HTMLElement> | undefined;
  readonly children: ReactNode;
}) {
  return (
    <section
      className={cardLook("paper", classes(styles.panel, styles.folded, props.className))}
      id={props.id}
      aria-labelledby={props.titleId}
      ref={props.ref}
      data-panel=""
      data-ground="card"
    >
      <details>
        <summary className={styles.foldHead}>
          <span className={styles.named}>
            <h2 className={typeLook("card", styles.title)} id={props.titleId}>
              {props.title}
            </h2>
            {props.many}
          </span>
          {props.line !== undefined && <span className={typeLook("secondary", styles.line)}>{props.line}</span>}
          <Icon className={styles.sign} d={GLYPHS.chevron} size="sm" />
        </summary>
        {props.children}
      </details>
    </section>
  );
}

interface PanelProps {
  /** The section's id, which a row's button that opens it names (useRowPanel). */
  readonly id?: string | undefined;
  /** The heading's id, which names the section. */
  readonly titleId: string;
  readonly title: string;
  readonly className?: string | undefined;
  /** The section, for a panel that scrolls itself into view. */
  readonly ref?: Ref<HTMLElement>;
  readonly children: ReactNode;
}

/** What only the head of one that is not folded has. */
interface OpenHead {
  /** Read, not shown: a title the choice above the panel already says, as a switch between views does. */
  readonly titleHidden?: boolean;
  /** Opened beneath a list by one of its rows: its heading takes the keyboard as it draws. */
  readonly opened?: boolean;
  /** For a queue whose heading takes the keyboard once a row is decided and leaves it. */
  readonly headingRef?: RefObject<HTMLHeadingElement | null>;
  /** What the head holds beside the title: a way to download the list, say. */
  readonly actions?: ReactNode;
}

interface Open extends OpenHead {
  readonly folded?: false;
  /**
   * How many it holds, beside its title, as a queue says how many wait; none for a panel that is not a list. Nought is
   * not shown. Or the count in the page's own words and look, "423 open", at the head's end.
   */
  readonly count?: number | ReactElement;
  readonly line?: never;
}

type Fold = { readonly [Each in keyof OpenHead]?: never } & {
  /** Closed as the page opens, its head what opens it. */
  readonly folded: true;
  readonly count?: number;
  /** What it holds in words, beneath its title: "1 technician, no longer taking visits". */
  readonly line?: string;
};

export function Panel({
  id,
  titleId,
  title,
  titleHidden = false,
  count,
  opened = false,
  headingRef,
  actions,
  folded = false,
  line,
  className,
  ref,
  children,
}: PanelProps & (Open | Fold)) {
  const arrived = useFocusOnMount<HTMLHeadingElement>();
  const heading = headingRef ?? (opened ? arrived : undefined);
  // A panel titled as its page is has its heading read, not shown: the page's own title says it already. So has one
  // whose title the choice above it says.
  const pageTitle = useContext(PageTitle);
  const repeats = titleHidden || pageTitle === title;
  // A caller may pass `cond && <Button />`: false, null or "" is no action, and draws no empty head.
  const hasActions = actions !== undefined && actions !== null && actions !== false && actions !== "";
  const isNumber = typeof count === "number";
  // The space is read as well as seen: a fold is named by its head's words, "Retired 12".
  const many = isNumber && count > 0 && (
    <>
      {"\u00a0"}
      <span className={typeLook("card", styles.many)}>{quantity(count)}</span>
    </>
  );
  if (folded) return <Folded {...{ id, titleId, title, many, line, className, ref, children }} />;
  const atEnd = isNumber ? repeats && hasActions && count > 0 && quantity(count) : count;
  return (
    <section
      className={cardLook("paper", classes(styles.panel, className))}
      id={id}
      aria-labelledby={titleId}
      ref={ref}
      data-panel=""
      data-ground="card"
    >
      {/* A panel titled as its page draws a head only for its actions; its count goes with the title it hides. */}
      <div className={repeats && !hasActions ? undefined : styles.head} data-panel-head="">
        <div className={styles.titleLine}>
          <span className={repeats ? undefined : styles.named}>
            <h2
              className={repeats ? hiddenLook : typeLook("card", styles.title)}
              id={titleId}
              ref={heading}
              tabIndex={heading === undefined ? undefined : -1}
            >
              {title}
            </h2>
            {!repeats && many}
          </span>
          {atEnd !== undefined && atEnd !== false && !(repeats && !hasActions) && (
            <span className={typeLook("secondary", styles.count)}>{atEnd}</span>
          )}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
