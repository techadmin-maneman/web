// Names in bold, each over its paragraph, in the words of the page they stand in: a notice's rows. A record's facts, a name
// beside its value, are ./DescriptionList.tsx.
//
//   <Definitions items={section.rows.map((row) => ({ term: row.label, details: row.says }))} />

import type { ReactNode } from "react";
import { strong } from "./type.ts";
import styles from "./definitions.module.css";

export function Definitions({
  items,
}: {
  readonly items: readonly { readonly term: string; readonly details: ReactNode }[];
}) {
  return (
    <dl className={styles.list}>
      {items.map(({ term, details }) => (
        <div key={term} className={styles.entry}>
          <dt className={strong}>{term}</dt>
          <dd className={styles.details}>{details}</dd>
        </div>
      ))}
    </dl>
  );
}
