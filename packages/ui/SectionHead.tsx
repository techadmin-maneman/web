// A section's head: its title, with one action, or a few words, at the line's end. `group` names a few of a record's rows,
// quiet and set in as they are: a package's First fit, a hair profile's Head.
//
//   <SectionHead plain title={copy.visits} end={<TextLink to="/visits">{copy.all}</TextLink>} />

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./section-head.module.css";

export type SectionHeadSize = "section" | "card" | "group";

export function SectionHead({
  title,
  level = 2,
  size = "section",
  ruled = true,
  plain = false,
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
  /** On any other ground: no rule, and no room above but what it stands in. A group never has either. */
  readonly plain?: boolean;
  /** One action, a link or an icon button, which stays on the title's first line; or a few words, which may drop beneath. */
  readonly end?: ReactNode;
  /** For the section it names, by aria-labelledby. */
  readonly id?: string;
  readonly className?: string | undefined;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  const look = size === "group" ? typeLook("secondary", strong) : typeLook(size);
  const rule = ruled ? styles.ruled : styles.bare;
  const stands = plain ? classes(look, styles.held) : rule;
  return (
    <div className={classes(styles.head, size === "group" ? styles.group : stands, className)}>
      <Heading id={id} className={classes(look, styles.title)}>
        {title}
      </Heading>
      {end !== undefined && <span className={typeLook("secondary", styles.end)}>{end}</span>}
    </div>
  );
}
