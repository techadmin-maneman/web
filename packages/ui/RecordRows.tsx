// What only reads on a step's own panel, in the look of the rows that change (./ValueRow.tsx).

import type { ReactNode } from "react";
import { Fact } from "./DescriptionList.tsx";
import rows from "./value-row.module.css";

/** A value that only reads: what follows from others, as whether one is still offered; `action`, a way on from it. */
export function ReadRow(props: {
  readonly label: string;
  readonly value: ReactNode;
  readonly action?: ReactNode;
  readonly item?: boolean;
}) {
  return <Fact term={props.label} details={props.value} action={props.action} over={props.item} />;
}

/** Words of a few lines that only read, their line breaks kept: a list of names, one to a line. */
export function ReadLines({ children }: { readonly children: string }) {
  return <span className={rows.lines}>{children}</span>;
}
