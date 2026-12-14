// The card as the design draws it inside the app, at 1200:630: the house example as the file itself, and the
// client's own as it will be composed, their two front photographs either side of the gilt rule with the lockup
// in the corner. Before the photographs arrive, or where there are none, the halves are the ink blocks the boards
// draw.

import { MARK, WORDMARK, type Drawing } from "@maneman/brand/marks";
import type { FirstFitPair } from "./card.ts";
import houseCard from "./invite-house.jpg";
import styles from "./refer.module.css";
import { CARD_HEIGHT, CARD_WIDTH, lockupPlaces, type Place } from "./card-layout.ts";

/** The house example as the app bundles it, the same file as the site's (scripts/build/make-house-card.ts). */
export { houseCard };

/** What a card preview shows: the house example, the client's own before it is made, or a card already made. */
export type Shown =
  | { readonly kind: "house" }
  | { readonly kind: "mine"; readonly pair: FirstFitPair | null }
  | { readonly kind: "made"; readonly url: string };

const PLACES = lockupPlaces();

/** A brand drawing in its place on the card. */
function Placed({ drawing, place, className }: { drawing: Drawing; place: Place; className: string | undefined }) {
  return (
    <svg x={place.left} y={place.top} width={place.width} height={place.height} viewBox={drawing.viewBox}>
      <path className={className} fillRule="evenodd" d={drawing.d} />
    </svg>
  );
}

export function CardPreview({ shown }: { shown: Shown }) {
  if (shown.kind === "house")
    return <img className={styles.card} src={houseCard} alt="" width={CARD_WIDTH} height={CARD_HEIGHT} />;
  if (shown.kind === "made")
    return <img className={styles.card} src={shown.url} alt="" width={CARD_WIDTH} height={CARD_HEIGHT} />;
  const pair = shown.pair;
  return (
    <div className={styles.card}>
      {pair === null ? <div className={styles.before} /> : <img className={styles.before} src={pair.before} alt="" />}
      <div className={styles.rule} />
      {pair === null ? <div className={styles.after} /> : <img className={styles.after} src={pair.after} alt="" />}
      {/* The card's own measure, so the lockup is as large on it, at any width, as on the card that is made. */}
      <svg
        className={styles.lockup}
        viewBox={`0 0 ${String(CARD_WIDTH)} ${String(CARD_HEIGHT)}`}
        aria-hidden="true"
        focusable="false"
      >
        <Placed drawing={MARK} place={PLACES.mark} className={styles.lockupMark} />
        <Placed drawing={WORDMARK} place={PLACES.wordmark} className={styles.lockupWordmark} />
      </svg>
    </div>
  );
}
