// A section's head: its title, with one action, or a few words, at the line's end. `group` names a few of a record's rows,
// quiet and set in as they are: a package's First fit, a hair profile's Head.
//
//   <SectionHead title={copy.visits} end={<TextLink to="/visits">{copy.all}</TextLink>} />

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./section-head.module.css";

export type SectionHeadSize = "section" | "card" | "group";

export function SectionHead({
  title,
  level = 2,
  size = "section",
  ruled,
  count,
  end,
  id,
  className,
}: {
  readonly title: ReactNode;
  /** Its heading's level in the screen's outline. */
  readonly level?: 2 | 3;
  /** On the page itself, in a card, or over a group of rows. */
  readonly size?: SectionHeadSize;
  /** On the technician app's white ground: under a strong rule, or without one where the screen's head is just above. */
  readonly ruled?: boolean;
  /** How many it holds, after the title's last word and outside its name. */
  readonly count?: ReactNode;
  /** One action, a link or an icon button, which stays on the title's first line; or a few words, which may drop beneath. */
  readonly end?: ReactNode;
  /** For the section it names, by aria-labelledby. */
  readonly id?: string;
  readonly className?: string | undefined;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  const look = size === "group" ? typeLook("secondary", strong) : typeLook(size);
  const stands = ruled === undefined ? styles.held : ruled && styles.ruled;
  return (
    <div className={classes(styles.head, styles[size], stands, ruled === false && styles.bare, className)}>
      {count === undefined ? (
        <Heading id={id} className={classes(look, styles.title)}>
          {title}
        </Heading>
      ) : (
        <span className={classes(look, styles.title)}>
          <Heading id={id} className={classes(look, styles.inLine)}>
            {title}
          </Heading>
          <span className={typeLook("body", styles.count)}>{count}</span>
        </span>
      )}
      {end !== undefined && <span className={typeLook("secondary", styles.end)}>{end}</span>}
    </div>
  );
}
