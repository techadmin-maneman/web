// A whole as one bar, a part for each share of it, in the order given, a gap between them. `of` draws it as long as its
// share of that many, so the bars of a table's rows compare. It is a drawing alone, never read out: the figures stand in
// its key (./Legend.tsx) or in the cells beside it.
//
//   <ShareBar parts={[{ key: "booked", value: 12, tone: "done" }]} of={most} lit={["booked"]} />

import { chartTone, type ChartTone } from "./chart-tone.ts";
import { classes } from "./classes.ts";
import styles from "./share-bar.module.css";

export interface Share {
  readonly key: string;
  readonly value: number;
  readonly tone: ChartTone;
}

/** A length on the bar, through the CSSOM, which the policy allows where it refuses a style attribute. */
const asLongAs = (value: number) => (part: HTMLSpanElement | null) => {
  part?.style.setProperty("--local-share", String(value));
};

export function ShareBar(props: {
  readonly parts: readonly Share[];
  /** What the bar's whole width stands for; what its parts add up to unless given. */
  readonly of?: number;
  /** In pixels: 8 in a line with a key beneath it, 12 on its own. */
  readonly height?: 8 | 12;
  /** The parts a list beside it shows, by key, the rest drawn faint; all of them unless given. */
  readonly lit?: readonly string[] | undefined;
  readonly className?: string | undefined;
}) {
  const { parts, height = 8, lit } = props;
  const all = parts.reduce((sum, { value }) => sum + value, 0);
  const rest = Math.max((props.of ?? all) - all, 0);
  return (
    <span className={classes(styles.bar, height === 12 && styles.tall, props.className)} aria-hidden="true">
      {parts
        .filter(({ value }) => value > 0)
        .map(({ key, value, tone }) => (
          <span
            key={key}
            ref={asLongAs(value)}
            className={classes(styles.part, chartTone(tone), lit?.includes(key) === false && styles.unlit)}
          />
        ))}
      {rest > 0 && <span ref={asLongAs(rest)} className={styles.rest} />}
    </span>
  );
}
