// The results beneath the hero: one client's before and after at a time, large, on the shared compare. On a laptop the
// section's heading, and beneath it the pair's line, where it stands among the rest and the arrows to the next, stand
// beside it; on a phone the heading comes first and the rest beneath the picture (ADR 0263). The page draws no swipe of its own, since a
// drag on the picture moves the compare's divider. One pair fades into the next.

import "./refs-as-props.ts";
import { GLYPHS, ICONS } from "@maneman/brand/icons";
import { IconButton } from "@maneman/ui/IconButton";
import { useState } from "preact/hooks";
import { results, tryOnTeaser } from "../content/site.ts";
import { fill } from "../lib/text.ts";
import BeforeAfter from "./BeforeAfter.tsx";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import styles from "./ResultsGallery.module.css";

interface ShownPicture {
  readonly src: string;
  readonly srcset: string;
  readonly sizes: string;
  readonly alt: string;
}

/** A pair's picture, fetched only as the results come near, so the hero's film loads first. */
function Shown({ picture }: { picture: ShownPicture }) {
  return (
    <img
      src={picture.src}
      srcset={picture.srcset}
      sizes={picture.sizes}
      alt={picture.alt}
      loading="lazy"
      decoding="async"
    />
  );
}

export interface ShownPair {
  readonly before: ShownPicture;
  readonly after: ShownPicture;
  readonly caption: string;
}

/** A pair on the gallery, by its place among them and the step that brought it, so one shown again is drawn afresh. */
interface Step {
  readonly at: number;
  readonly step: number;
}

export default function ResultsGallery(props: { title: string; pairs: readonly ShownPair[] }) {
  // The pair shown, and over it the one it took the place of, its divider where it was left, until that has faded.
  const [{ shown, leaving }, setSteps] = useState<{ shown: Step; leaving: Step | null }>({
    shown: { at: 0, step: 0 },
    leaving: null,
  });
  const count = props.pairs.length;
  const pair = props.pairs[shown.at];
  if (pair === undefined) return null;
  const go = (by: number) => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSteps((now) => ({
      shown: { at: (now.shown.at + by + count) % count, step: now.shown.step + 1 },
      leaving: still ? null : now.shown,
    }));
  };

  return (
    <div class={styles.gallery}>
      <h2 class={typeLook("section", classes("section-title", styles.title))}>{props.title}</h2>
      <div class={styles.picture}>
        {[shown, leaving].map((each) => {
          const drawn = each === null ? undefined : props.pairs[each.at];
          if (each === null || drawn === undefined) return null;
          const isLeaving = each !== shown;
          return (
            <div
              key={each.step}
              class={isLeaving ? styles.leaving : undefined}
              aria-hidden={isLeaving || undefined}
              inert={isLeaving}
              onAnimationEnd={() => {
                setSteps((now) => (now.leaving?.step === each.step ? { ...now, leaving: null } : now));
              }}
            >
              <BeforeAfter
                className={styles.compare}
                start={tryOnTeaser.start_percent}
                // The divider leans once on the first pair, to say it moves; not again on each one stepped to.
                lean={each.step === 0}
                beforeLabel={results.before}
                afterLabel={results.after}
                sliderLabel={results.sliderLabel}
                sliderValue={tryOnTeaser.sliderValue}
                before={<Shown picture={drawn.before} />}
                after={<Shown picture={drawn.after} />}
              />
            </div>
          );
        })}
      </div>
      <div class={styles.controls}>
        <div class={styles.words}>
          <p class={styles.caption} aria-live="polite">
            {pair.caption}
          </p>
          <p class={typeLook("secondary", styles.count)}>
            {fill(results.count, { at: String(shown.at + 1), count: String(count) })}
          </p>
        </div>
        <div class={styles.arrows}>
          <IconButton
            d={ICONS.back}
            edged
            label={results.previous}
            onClick={() => {
              go(-1);
            }}
          />
          <IconButton
            d={GLYPHS.chevron}
            edged
            label={results.next}
            onClick={() => {
              go(1);
            }}
          />
        </div>
      </div>
    </div>
  );
}
