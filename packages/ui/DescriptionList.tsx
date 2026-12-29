// Facts, one to a ruled row: the name at the left, its value at the right, the same on every screen. A value goes under
// its name only where the row itself is narrow, so neither is ever cut. DescriptionLine is a head's facts on one line,
// each name over its value.
//
//   <DescriptionList items={[{ term: copy.status, details: status }]} />
//   <DescriptionList>{isPaid && <Fact term={copy.paid} details={amount} />}</DescriptionList>
//
// A Fact in a list is a name and its value to a screen reader. One among rows that may be changed (./EditableRow.tsx),
// which stand in no such list, is drawn the same and read as its words.

import { createContext, useContext, type ReactNode, type Ref } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./description-list.module.css";

export interface Description {
  readonly term: string;
  readonly details: ReactNode;
  /** What stands at the row's end: a way on from it. */
  readonly action?: ReactNode;
}

/**
 * A row; one of a side column; close lines with no rules, each value beside the longest name; or prose, a name in bold
 * over its paragraph, in the page's own words.
 */
type FactSize = "row" | "small" | "close" | "prose";

const InList = createContext(false);

export function DescriptionList({
  items = [],
  size = "row",
  className,
  children,
}: {
  readonly items?: readonly Description[];
  readonly size?: FactSize;
  readonly className?: string | undefined;
  /** Facts that come and go one by one, in place of `items`. */
  readonly children?: ReactNode;
}) {
  // Ruled rows, as a table's: a panel they end runs to the last (./panel.module.css).
  return (
    <dl className={classes(styles.facts, styles[size], className)} data-table={size === "close" ? undefined : ""}>
      <InList value>
        {items.map((item) => (
          <Fact
            key={item.term}
            {...item}
            term={size === "prose" ? <span className={strong}>{item.term}</span> : item.term}
          />
        ))}
        {children}
      </InList>
    </dl>
  );
}

/** Written as ./money.ts writes an amount below nothing. */
const isBelowNothing = (details: ReactNode) => typeof details === "string" && details.startsWith("−Rs.");

export interface FactProps {
  readonly term: ReactNode;
  readonly details: ReactNode;
  readonly action?: ReactNode;
  /** The name over the value at every width, as an item of a list has it. */
  readonly over?: boolean | undefined;
  /** Its value is several parts, or lines, one under another: a price struck out, the price, its GST. */
  readonly lines?: boolean | undefined;
  /** For what gives the keyboard back to the row, or links to it. */
  readonly ref?: Ref<HTMLDivElement> | undefined;
  readonly id?: string | undefined;
  readonly tabIndex?: number | undefined;
  readonly className?: string | undefined;
}

export function Fact({ term, details, action, over = false, lines = false, className, ...row }: FactProps) {
  const inList = useContext(InList);
  const [Name, Value] = inList ? (["dt", "dd"] as const) : (["span", "span"] as const);
  return (
    <div
      {...row}
      className={classes(styles.fact, !inList && styles.loose, over && styles.over, className)}
      data-roomed={inList ? undefined : ""}
    >
      <Name className={styles.term}>{term}</Name>
      <Value className={classes(styles.details, lines && styles.lines, isBelowNothing(details) && styles.below)}>
        {details}
      </Value>
      {action !== undefined && <span className={styles.action}>{action}</span>}
    </div>
  );
}

/** A head's facts in a line that wraps, "Status · Fitted", "Mobile · +91 98100 04417". */
export function DescriptionLine({
  items,
  inLabel = false,
  className,
}: {
  readonly items: readonly Description[];
  /** Inside a label, as a choice card's, which holds words alone: the same in spans, read out as the label's words. */
  readonly inLabel?: boolean;
  readonly className?: string | undefined;
}) {
  const [List, Pair, Name, Value] = inLabel
    ? (["span", "span", "span", "span"] as const)
    : (["dl", "div", "dt", "dd"] as const);
  return (
    <List className={classes(styles.facts, styles.line, className)}>
      {items.map((item) => (
        <Pair key={item.term} className={styles.pair}>
          <Name className={typeLook("secondary", styles.name)}>{item.term}</Name>
          <Value className={typeLook("body", styles.value)}>{item.details}</Value>
        </Pair>
      ))}
    </List>
  );
}
