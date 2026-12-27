// Facts as their names over their values: a record's head, "Status · Fitted", "Mobile · +91 98100 04417", in a row
// that wraps, or a list down the page; or each name at the start of a ruled row and its value at the end (`ends`).
//
//   <DescriptionList items={[{ term: copy.status, details: status }]} />

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./description-list.module.css";

export interface Description {
  readonly term: string;
  readonly details: ReactNode;
}

export function DescriptionList({
  items,
  layout = "row",
  inLabel = false,
  className,
}: {
  readonly items: readonly Description[];
  /**
   * A row that wraps, as a record's head is; a list, a name beside each value; ruled rows, name and value apart; or
   * close lines with no rules, each value beside the longest name.
   */
  readonly layout?: "row" | "list" | "ends" | "beside";
  /**
   * Inside a label, as a choice card's, which holds words alone: the same facts in spans, read out as the label's
   * words.
   */
  readonly inLabel?: boolean;
  readonly className?: string | undefined;
}) {
  const look = classes(styles.facts, styles[layout], className);
  if (inLabel) {
    return (
      <span className={look}>
        {items.map((item) => (
          <span key={item.term} className={styles.item}>
            <span className={typeLook("secondary", styles.term)}>{item.term}</span>
            <span className={typeLook("body", styles.details)}>{item.details}</span>
          </span>
        ))}
      </span>
    );
  }
  // Ruled rows, as a table's: a panel they end runs to the last (./panel.module.css), whose rule its edge then is.
  return (
    <dl className={look} data-table={layout === "row" || layout === "beside" ? undefined : ""}>
      {items.map((item) => (
        <Fact key={item.term} term={item.term} details={item.details} />
      ))}
    </dl>
  );
}

/** The `ends` list's own look, for a list whose facts come and go one by one: `<dl className={endsLook}>` of Facts. */
export const endsLook = classes(styles.facts, styles.ends);

/** One fact, its name and its value, in a DescriptionList or a list drawn with `endsLook`. */
export function Fact({
  term,
  details,
  className,
}: {
  readonly term: ReactNode;
  readonly details: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <div className={classes(styles.item, className)}>
      <dt className={typeLook("secondary", styles.term)}>{term}</dt>
      <dd className={typeLook("body", styles.details)}>{details}</dd>
    </div>
  );
}
