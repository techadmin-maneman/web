// What was said on an AI call, each turn under who spoke, the person's standing in from ours.

import { typeLook } from "@maneman/ui/type";
import styles from "./call-turns.module.css";

interface Turn {
  readonly who: "assistant" | "person";
  readonly said: string;
}

export function CallTurns(props: { readonly turns: readonly Turn[]; readonly agent: string; readonly person: string }) {
  return (
    <dl className={styles.said}>
      {props.turns.map(({ who, said }, nth) => (
        <div key={String(nth)} className={who === "person" ? styles.theirs : undefined}>
          <dt className={typeLook("secondary", styles.who)}>{who === "assistant" ? props.agent : props.person}</dt>
          <dd className={typeLook("body", styles.words)}>{said}</dd>
        </div>
      ))}
    </dl>
  );
}
