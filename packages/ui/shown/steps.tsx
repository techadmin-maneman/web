// The library page's short lists and steps (./lists.tsx).

import { useState } from "react";
import { classes } from "../classes.ts";
import { NumberedSteps } from "../NumberedSteps.tsx";
import { Photo } from "../Photo.tsx";
import { StepTile } from "../StepTile.tsx";
import { faceWithHair } from "./faces.tsx";
import { LISTS } from "./page-words.ts";
import styles from "./library-page.module.css";
import { shown, type Sample } from "./sample.tsx";
import { LONG_LINE, STATES } from "./words.ts";

/** Steps with titles, each with a picture: its colours are the page's own, so it is drawn once a sample. */
function Titled() {
  const [src] = useState(faceWithHair);
  const photo = <Photo src={src} alt={LISTS.stand} shape="4/3" corner="small" />;
  const picture = <div className={styles.photo}>{photo}</div>;
  return <NumberedSteps items={LISTS.titled.map((each) => ({ ...each, picture }))} />;
}

/** One step of a few side by side, in the list its page draws, as wide as a phone gives it. */
const TILES = classes(styles.phone, styles.tiles);
const [CLEAN] = LISTS.titled;

function Pictured() {
  const [src] = useState(faceWithHair);
  return (
    <ol className={TILES}>
      <StepTile {...CLEAN} number={LISTS.tile.number} note={LISTS.tile.note}>
        <Photo src={src} alt={LISTS.stand} shape="4/3" />
      </StepTile>
    </ol>
  );
}

export const steps: readonly Sample[] = [
  ...shown("NumberedSteps", [
    [STATES.rest, () => <NumberedSteps steps={LISTS.steps} />],
    [STATES.lines, () => <NumberedSteps steps={[LONG_LINE]} />],
    ["Ruled", () => <NumberedSteps ruled steps={LISTS.steps} />],
    ["Dots", () => <NumberedSteps mark="dot" steps={LISTS.points} />],
    ["Ticks", () => <NumberedSteps mark="tick" steps={LISTS.points} />],
    ["Titles and a picture", () => <Titled />],
  ]),
  ...shown("StepTile", [
    ["Numbered, with a picture", () => <Pictured />],
    [
      "Words alone",
      () => (
        <ol className={TILES}>
          <StepTile {...CLEAN} note={LISTS.tile.note} />
        </ol>
      ),
    ],
  ]),
];
