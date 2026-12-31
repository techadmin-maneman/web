// A first fit or replacement we owe the client again, free (docs/decisions/0192-free-remakes.md): ops call to book
// it, so Home offers nothing to book or pay in its place.

import { Card } from "@maneman/ui/Card";
import type { Me } from "../api.ts";
import { home } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./home.module.css";

export function RemakeCard({ remake }: { remake: NonNullable<Me["remake"]> }) {
  const copy = home.remake;
  return (
    <Card as="section" labelledBy="remake">
      <div className={typeLook("secondary", styles.nothing)}>
        <h2 className={typeLook("card", styles.label)} id="remake">
          {copy.label[remake.type]}
        </h2>
        <p>{remake.why === "recall" ? copy.recall : copy.partial}</p>
      </div>
    </Card>
  );
}
