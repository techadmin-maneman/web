// One thing on a page, on a ground of its own: white on the page's grey, a quiet tint for a card in a card, or navy for
// the one card a page leads with. What stands in it takes its ground's words and lines by itself.
//
//   <Card labelledBy={titleId}>{children}</Card>
//   <Card as="li" to={personPath(id)}>{name}</Card>

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Link } from "./router.tsx";
import styles from "./card.module.css";

export type CardLook = "paper" | "tint" | "ink";

/** The card's ground and corners, for a part that sets its own room inside: a panel's head and rows run to its edge. */
export const cardLook = (look: CardLook, className?: string): string => classes(styles.card, styles[look], className);

const GROUNDS = { paper: "card", tint: undefined, ink: "ink" } as const;

export function Card({
  look = "paper",
  as: Tag = "div",
  labelledBy,
  to,
  children,
}: {
  readonly look?: CardLook;
  readonly as?: "div" | "section" | "article" | "li";
  /** Its heading's id, for a card that is a section of the page. */
  readonly labelledBy?: string;
  /** The page the whole card opens. */
  readonly to?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Tag
      className={cardLook(look, to === undefined ? styles.roomed : styles.opens)}
      aria-labelledby={labelledBy}
      data-ground={GROUNDS[look]}
    >
      {to === undefined ? (
        children
      ) : (
        <Link className={styles.link} to={to}>
          {children}
        </Link>
      )}
    </Tag>
  );
}
