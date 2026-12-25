// A name beside its value, as the design's review lists them, between hairlines (./PayStep.tsx, ./AddOnChoice.tsx).

import type { ReactNode } from "react";
import { typeLook } from "@maneman/ui/type";
import styles from "../booking.module.css";

export function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className={typeLook("secondary", styles.fact)}>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}
