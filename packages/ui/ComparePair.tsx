// A before and an after side by side, both seen whole (docs/decisions/0422-one-profile-one-timeline.md): each half its
// picture with its name on it, or, where there is none, why. With both there the pair is pressed to see them large,
// one over the other, which is CompareLarge: the shared slider (./Compare.tsx) with the same two pictures.
//
//   <ComparePair before={{ src, alt, name: "Before" }} after={{ icon: ACTION_ICONS.eyeOff, gone: "Look deleted" }}
//     caption="Crown" aside="28 Oct 2026" />

import { classes } from "./classes.ts";
import { Compare, COMPARE_BEFORE } from "./Compare.tsx";
import { Icon } from "./Icon.tsx";
import { Tile } from "./Tile.tsx";
import { typeLook } from "./type.ts";
import styles from "./compare-pair.module.css";

export interface ComparePicture {
  readonly src: string;
  readonly alt: string;
  /** On the picture: "Before". */
  readonly name: string;
}

/** Why a half has no picture: "Look deleted", under its icon. */
export interface NoPicture {
  readonly icon: string;
  readonly gone: string;
}

const Named = ({ picture, after = false }: { picture: ComparePicture; after?: boolean }) => (
  <>
    <img src={picture.src} alt={picture.alt} />
    <span className={classes(typeLook("caption", styles.name), after && styles.right)}>{picture.name}</span>
  </>
);

function Half({ side, after = false }: { side: ComparePicture | NoPicture; after?: boolean }) {
  return (
    <span className={styles.half}>
      {"src" in side ? (
        <Named picture={side} after={after} />
      ) : (
        <span className={typeLook("caption", styles.gone)}>
          <Icon d={side.icon} size="sm" />
          {side.gone}
        </span>
      )}
    </span>
  );
}

export function ComparePair(props: {
  readonly before: ComparePicture | NoPicture;
  readonly after: ComparePicture | NoPicture;
  /** Beneath, at the line's start and its end. */
  readonly caption?: string | undefined;
  readonly aside: string;
  /** Opens the two large, named by `label`: "Compare the try-on of 1 Nov 2026". Offered only with both there. */
  readonly open?: { readonly label: string; readonly onOpen: () => void } | undefined;
}) {
  const { before, after, open } = props;
  const halves = (
    <span className={styles.two}>
      <Half side={before} />
      <Half side={after} after />
    </span>
  );
  return (
    <figure className={styles.pair}>
      {open !== undefined && "src" in before && "src" in after ? (
        <Tile className={styles.press} aria-label={open.label} onClick={open.onOpen}>
          {halves}
        </Tile>
      ) : (
        halves
      )}
      <figcaption className={typeLook("secondary", styles.caption)}>
        <span>{props.caption}</span>
        <span>{props.aside}</span>
      </figcaption>
    </figure>
  );
}

/** The two of a pair large, one over the other, with the divider between them to move. */
export function CompareLarge(props: {
  readonly before: ComparePicture;
  readonly after: ComparePicture;
  /** The slider's name, and what a screen reader hears at a place. */
  readonly label: string;
  readonly valueText: (at: number) => string;
  readonly caption?: string | undefined;
}) {
  return (
    <figure className={classes(styles.pair, styles.large)}>
      <Compare className={styles.stage} label={props.label} valueText={props.valueText} lean={false}>
        <div className={styles.layer}>
          <Named picture={props.after} after />
        </div>
        <div className={classes(styles.layer, COMPARE_BEFORE)}>
          <Named picture={props.before} />
        </div>
      </Compare>
      {props.caption !== undefined && (
        <figcaption className={typeLook("secondary", styles.caption)}>{props.caption}</figcaption>
      )}
    </figure>
  );
}
