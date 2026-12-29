// A section's head: its title, with one action, or a few words, at the line's end. `group` names a few of a record's rows,
// quiet and set in as they are: a package's First fit, a hair profile's Head.
//
//   <SectionHead stands="plain" size="section" title={copy.visits} end={<TextLink to="/visits">{copy.all}</TextLink>} />

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./section-head.module.css";

export type SectionHeadSize = "section" | "card" | "group";

export function SectionHead({
  title,
  level = 2,
  size = "card",
  stands = "ruled",
  end,
  id,
  className,
}: {
  readonly title: ReactNode;
  /** Its heading's level in the screen's outline. */
  readonly level?: 2 | 3;
  /** On the page itself, in a card or a list's, or over a group of rows, which has no rule and its own room. */
  readonly size?: SectionHeadSize;
  /**
   * On the technician app's white ground, under a strong rule, or `first`, without one, the screen's head just above. On
   * any other ground `plain`: no rule, and no room above but what it stands in.
   */
  readonly stands?: "ruled" | "first" | "plain";
  /** One action, a link or an icon button, which stays on the title's first line; or a few words, which may drop beneath. */
  readonly end?: ReactNode;
  /** For the section it names, by aria-labelledby. */
  readonly id?: string;
  readonly className?: string | undefined;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  const look = size === "group" ? typeLook("secondary", strong) : typeLook(size);
  return (
    <div className={classes(look, styles.head, styles[stands], styles[size], className)}>
      <Heading id={id} className={styles.title}>
        {title}
      </Heading>
      {end !== undefined && <span className={typeLook("secondary", styles.end)}>{end}</span>}
    </div>
  );
}
