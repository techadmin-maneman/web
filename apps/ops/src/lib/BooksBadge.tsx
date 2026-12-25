// Where Books stands with a record, as a badge naming the reason, and Books' own words with it when it refused it.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { NoValue } from "@maneman/ui/NoValue";
import { CellDetail } from "@maneman/ui/Table";
import { WholeWords } from "@maneman/ui/WholeWords";
import { booksStatus, type BooksStatus } from "../content/books-status.ts";
import { typeLook } from "@maneman/ui/type";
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

interface Standing {
  readonly books: BooksStatus | "none";
  /** Books' own words, where it refused the record. */
  readonly refused: string | null;
}

/** The badge alone, as a table's In the books column has it: Books' words are in the row's drawer. */
export function BooksState({ books }: Pick<Standing, "books">) {
  return books === "none" ? <NoValue /> : <Badge tone={TONES[books]}>{booksStatus[books]}</Badge>;
}

/** The badge and Books' words after it, on one line where there is room, as a record's drawer has them. */
export function BooksSaid({ books, refused }: Standing) {
  return (
    <span className={styles.saidLine}>
      <BooksState books={books} />
      {books === "refused" && refused !== null && (
        <span className={typeLook("secondary", styles.words)}>
          <WholeWords text={`“${refused}”`} />
        </span>
      )}
    </span>
  );
}

/** The badge, Books' words beneath it: a receipt's, which opens no drawer. */
export function BooksBadge(props: Standing) {
  return (
    <>
      <BooksState books={props.books} />
      {props.books === "refused" && props.refused !== null && (
        <CellDetail>
          <span className={styles.said}>{`“${props.refused}”`}</span>
        </CellDetail>
      )}
    </>
  );
}
