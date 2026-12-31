// The colours a drawing of figures takes, a name each, the same in a column (./ColumnChart.tsx), in a bar's part
// (./ShareBar.tsx) and in the key that names them (./Legend.tsx). None is gold (./chart-tones.module.css).

import styles from "./chart-tones.module.css";

export type ChartTone =
  /** The first of two, and the one a page is about. */
  | "strong"
  /** The second of two. */
  | "soft"
  /** Done, or as it should be. */
  | "done"
  /** Waits on someone. */
  | "attention"
  /** Neither. */
  | "quiet"
  /** Left alone. */
  | "faint"
  /** An outline alone: lost, or gone. */
  | "edge"
  /** A line, for the days before. */
  | "before";

const tones = (): Readonly<Record<ChartTone, string | undefined>> => ({
  strong: styles.strong,
  soft: styles.soft,
  done: styles.done,
  attention: styles.attention,
  quiet: styles.quiet,
  faint: styles.faint,
  edge: styles.edge,
  before: styles.before,
});

/** The class that gives a part its --chart-tone, and an outline its --chart-edge. */
export const chartTone = (tone: ChartTone): string | undefined => tones()[tone];
