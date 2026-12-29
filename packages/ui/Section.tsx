// A part of a page, named: a section's head and what stands under it, on the page itself. `Panel` is a card with a
// title; this has no ground of its own.
//
//   <Section title={copy.visits} count={visits.length}>{rows}</Section>

import { quantity } from "@maneman/web-kit/figures";
import type { ReactNode } from "react";
import { SectionHead } from "./SectionHead.tsx";
import styles from "./section.module.css";
import { typeLook } from "./type.ts";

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
  return (
    <section className={styles.section} aria-label={title}>
      <SectionHead
        stands="plain"
        size="section"
        title={
          <>
            {title}
            {count > 0 && (
              <>
                {"\u00a0"}
                <span className={typeLook("body", styles.count)}>{quantity(count)}</span>
              </>
            )}
          </>
        }
        level={level}
        end={end}
      />
      {children}
    </section>
  );
}
