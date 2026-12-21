// Where Books stands with a record, as a badge naming the reason, and Books' own words beneath when it refused it.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { NoValue } from "@maneman/ui/NoValue";
import { CellDetail } from "@maneman/ui/Table";
import { booksStatus, type BooksStatus } from "../content/books-status.ts";
import styles from "./books-badge.module.css";

const TONES: Readonly<Record<BooksStatus, BadgeTone>> = {
  applied: "done",
  invoice: "neutral",
  not_applied: "neutral",
  customer: "attention",
  vendor: "attention",
  bill: "neutral",
  refused: "error",
  by_hand: "attention",
  next_sync: "neutral",
};

/** The words a record's Books status reads as, the empty string for one Books has no part in. */
export const booksWords = (books: BooksStatus | "none"): string => (books === "none" ? "" : booksStatus[books]);

/** `beneath`: drawn beneath another column's value, once its own column has given way. */
export function BooksBadge(props: {
  readonly books: BooksStatus | "none";
  readonly refused: string | null;
  readonly beneath?: boolean;
}) {
  if (props.books === "none") return <NoValue />;
  return (
    <>
      <Badge tone={TONES[props.books]} className={props.beneath === true ? styles.beneath : undefined}>
        {booksStatus[props.books]}
      </Badge>
      {props.books === "refused" && props.refused !== null && (
        <CellDetail>
          <span className={styles.said}>{`“${props.refused}”`}</span>
        </CellDetail>
      )}
    </>
  );
}
