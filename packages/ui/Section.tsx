// A part of a page, named: a section's head and what stands under it, on the page itself. `Panel` is a card with a
// title; this has no ground of its own.
//
//   <Section title={copy.visits} count={visits.length}>{rows}</Section>

import { quantity } from "@maneman/web-kit/figures";
import { useId, type ReactNode } from "react";
import { SectionHead } from "./SectionHead.tsx";
import styles from "./section.module.css";

export function Section({
  title,
  level = 2,
  count = 0,
  end,
  children,
}: {
  readonly title: string;
  /** Its heading's level in the page's outline. */
  readonly level?: 2 | 3;
  /** How many it holds, beside its title; nought is not shown. */
  readonly count?: number;
  /** One action, a link or an icon button, at the end of the title's first line. */
  readonly end?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <SectionHead id={id} title={title} level={level} count={count > 0 ? quantity(count) : undefined} end={end} />
      {children}
    </section>
  );
}
