// A price as rows that add up: a name and its amount to a line, the total, and the last of them larger. Each row says it is
// a table's, so an amount is read out with its name. Every word and figure is the caller's.
//
//   <PriceRows label="Price"><PriceLine name="Hair patch">Rs. 28,000</PriceLine></PriceRows>

import type { ReactNode } from "react";
import { typeLook } from "./type.ts";
import styles from "./price-rows.module.css";

export const PriceRows = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div role="table" aria-label={label} className={styles.table}>
    {children}
  </div>
);

export function PriceLine({
  name,
  look = "line",
  beside,
  note = null,
  children,
}: {
  readonly name: ReactNode;
  /** A line; the total with more beneath it; the last of them all, larger; or `sum`, the last over a button that says it again. */
  readonly look?: "line" | "total" | "last" | "sum";
  /** The name's own button, at its end. */
  readonly beside?: ReactNode;
  /** Muted, beneath the amount. */
  readonly note?: string | null;
  /** The amount, or the button that puts one there. */
  readonly children: ReactNode;
}) {
  const type = look === "line" ? "body" : "card";
  return (
    <div role="row" className={styles[look]}>
      <div role="rowheader" className={typeLook(type, styles.name)}>
        {beside === undefined ? (
          name
        ) : (
          <span className={styles.code}>
            <span>{name}</span>
            {beside}
          </span>
        )}
      </div>
      <div role="cell" className={typeLook(look === "sum" ? "section" : type, styles.amount)}>
        {children}
        {note !== null && <span className={typeLook("caption", styles.note)}>{note}</span>}
      </div>
    </div>
  );
}
