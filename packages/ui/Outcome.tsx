// How something ended: booked, paid, signed off, or closed without being done. A disc with a tick, or an empty one, what
// it came to, a line and the facts where there are some, then what is next. Never the brand's gold, which is no state.

import type { ReactNode, Ref } from "react";
import { ICONS } from "@maneman/brand/icons";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./outcome.module.css";

export function Outcome({
  state,
  title,
  line,
  facts,
  ground = "card",
  headingRef,
  className,
  children,
}: {
  readonly state: "done" | "closed";
  readonly title: ReactNode;
  readonly line?: ReactNode;
  /** What it came to, as a list of names and values. */
  readonly facts?: ReactNode;
  /** The card it stands on, the ink of a screen of its own, or the page it heads, at the left and as its one h1. */
  readonly ground?: "card" | "ink" | "page";
  /** Its title, to put the focus on as the page opens. */
  readonly headingRef?: Ref<HTMLHeadingElement> | undefined;
  readonly className?: string | undefined;
  /** What is next: the ways on. */
  readonly children?: ReactNode;
}) {
  const isPage = ground === "page";
  const Title = isPage ? "h1" : "h2";
  return (
    <div
      className={classes(styles.outcome, ground === "ink" && styles.onInk, isPage && styles.onPage, className)}
      data-ground={ground === "ink" ? "ink" : undefined}
    >
      <span className={classes(styles.disc, styles[state])}>
        {state === "done" && <Icon d={ICONS.tick} size="xl" />}
      </span>
      <Title
        className={typeLook(isPage ? "page" : "section", styles.title)}
        ref={headingRef}
        tabIndex={headingRef === undefined ? undefined : -1}
      >
        {title}
      </Title>
      {line !== undefined && <p className={typeLook("body", styles.line)}>{line}</p>}
      {facts !== undefined && <div className={styles.facts}>{facts}</div>}
      {children !== undefined && <div className={styles.next}>{children}</div>}
    </div>
  );
}
