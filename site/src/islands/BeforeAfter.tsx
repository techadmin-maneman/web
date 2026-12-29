// The before/after teaser: the shared compare (@maneman/ui/Compare), the two images from the Astro page, each with its
// label in its corner, inside its own layer, so the divider wipes a label away with its picture and the label fades as
// the picture narrows. The stylesheet draws the divider at 46% before the page runs, so the first paint matches.

import { classes } from "@maneman/ui/classes";
import { Compare, COMPARE_BEFORE } from "@maneman/ui/Compare";
import { PhotoLabel } from "@maneman/ui/PhotoLabel";
import type { ComponentChildren } from "preact";
import { fill } from "../lib/text.ts";
import styles from "./BeforeAfter.module.css";

interface Props {
  /** The two images, named slots from the Astro page. */
  before?: ComponentChildren;
  after?: ComponentChildren;
  /** Where the handle starts, as the stylesheet draws it before the page runs. */
  start: 46;
  beforeLabel: string;
  afterLabel: string;
  sliderLabel: string;
  /** What a screen reader hears as the handle moves: "{before}% before, {after}% after". */
  sliderValue: string;
  /** The design's "Placeholder" tag, when this pair is placeholder material. */
  tag?: string | undefined;
  /** The box round the pair, where it is not the teaser's band. */
  className?: string | undefined;
  /** Whether the divider leans once when first in sight; the shared compare's own default is yes. */
  lean?: boolean | undefined;
}

export default function BeforeAfter(props: Props) {
  return (
    <div class={classes(styles.teaser, props.className)}>
      <Compare
        start={props.start}
        lean={props.lean ?? true}
        label={props.sliderLabel}
        valueText={(at) => fill(props.sliderValue, { before: String(at), after: String(100 - at) })}
      >
        <div class={styles.layer}>
          {props.after}
          <span class={styles.right}>
            <PhotoLabel at="end">{props.afterLabel}</PhotoLabel>
          </span>
        </div>
        <div class={classes(styles.layer, COMPARE_BEFORE)}>
          {props.before}
          <span class={styles.left}>
            <PhotoLabel at="start">{props.beforeLabel}</PhotoLabel>
          </span>
        </div>
        {props.tag !== undefined && (
          <PhotoLabel at="start" foot>
            {props.tag}
          </PhotoLabel>
        )}
      </Compare>
    </div>
  );
}
