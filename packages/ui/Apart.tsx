// What is switched off, retired or paused: a panel of its own beneath the live list's, folded until asked for, its
// head saying how many, by a count or in a line beneath its title. Never mixed in with what is in use, and only where
// there is any.
//
//   <Apart id="suppliers-retired" title={copy.retiredTitle} count={retired.length}>
//     <SupplierTable rows={retired} />
//   </Apart>

import { quantity } from "@maneman/web-kit/figures";
import { GLYPHS } from "@maneman/brand/icons";
import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./apart.module.css";

export function Apart({
  id,
  title,
  count,
  line,
  children,
}: {
  readonly id: string;
  readonly title: string;
  /** How many it holds, said in its head while it is folded; or, in `line`'s words, beneath its title. */
  readonly count?: number;
  /** Beneath the title, what it holds in words: "1 technician, no longer taking visits". */
  readonly line?: string;
  readonly children: ReactNode;
}) {
  return (
    <section className={styles.apart} aria-labelledby={id}>
      <details>
        <summary className={styles.head}>
          <h2 className={typeLook("card", styles.heading)} id={id}>
            {title}
          </h2>
          {line !== undefined && <span className={typeLook("secondary", styles.line)}>{line}</span>}
          {count !== undefined && <span className={typeLook("secondary", styles.count)}>{quantity(count)}</span>}
          <Icon className={styles.sign} d={GLYPHS.chevron} size="sm" />
        </summary>
        {children}
      </details>
    </section>
  );
}
