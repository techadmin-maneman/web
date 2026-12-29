// A picture in a room of its own, which keeps its shape while the picture comes, once it is here and where it does not
// come: the shade, the picture, or the picture mark over words that say so. Never in a recording, in any state.
//
//   <Photo src={photo.url} alt={copy.alt(photo)} shape="3/4" onOpen={open} onRetry={readLinksAgain} />
//
// A picture that is here stays until its new address is whole, as a link signed again is the same picture: the new one
// is drawn unseen over it and takes its place once decoded. Another picture in the same place is another Photo, by its
// caller's key.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { PhotoLabel } from "./PhotoLabel.tsx";
import { Pressable } from "./Pressable.tsx";
import { typeLook } from "./type.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { states } from "./words.ts";
import styles from "./photo.module.css";

const SHAPES = {
  "4/5": styles.portrait,
  "4/3": styles.landscape,
  "3/4": styles.tall,
  "1/1": styles.square,
  own: styles.own,
} as const;

const CORNERS = { card: styles.card, small: styles.smallCorner, none: undefined } as const;

export interface PhotoProps {
  /** Its address; null while it is asked for. */
  readonly src: string | null;
  /** What its address was read in: read again, one that did not come is tried again, the same address too. */
  readonly read?: unknown;
  /** What it shows, for a screen reader, and the button's name where it opens. */
  readonly alt: string;
  /** Its room, width to height; `own` takes the room its caller gives. */
  readonly shape: keyof typeof SHAPES;
  readonly corner?: keyof typeof CORNERS;
  /** A word or a date over it; "illustration" is the AI label. */
  readonly label?: string | undefined;
  readonly labelAt?: "start" | "end";
  /** The caller knows it did not come, as where it fetches the bytes itself. */
  readonly failed?: boolean;
  /** Said where it did not come. With `small` they are read out alone, so they name the picture too. */
  readonly failedWords?: string | undefined;
  /** Too small a room for words: the mark alone where it did not come. */
  readonly small?: boolean;
  readonly onOpen?: (() => void) | undefined;
  /** Offers another try where it did not come: the same address is asked for again, and the caller told. */
  readonly onRetry?: (() => void) | undefined;
  /** An address did not load, a new one behind a picture still here included. */
  readonly onFailed?: (() => void) | undefined;
  readonly srcSet?: string | undefined;
  readonly sizes?: string | undefined;
  /** "lazy" waits until it nears the screen. */
  readonly loading?: "eager" | "lazy";
}

/** One address drawn; its key keeps its element as it goes from coming to here. */
interface Drawn {
  readonly key: string;
  readonly src: string;
  readonly srcSet: string | undefined;
  readonly fades: boolean;
}

/** How the room stands: a picture still here outlasts a new address that did not load. */
function stateOf(isLost: boolean, asked: Drawn | null, here: Drawn | null): "waiting" | "here" | "failed" {
  if (isLost) return "failed";
  return asked !== null && here !== null ? "here" : "waiting";
}

/** The picture that is here, the one being asked for, and how the room stands. */
function useDrawn({ src, srcSet, read, failed = false, onFailed }: PhotoProps) {
  const [tries, setTries] = useState(0);
  const [here, setHere] = useState<Drawn | null>(null);
  const [lost, setLost] = useState<{ readonly key: string; readonly read: unknown } | null>(null);
  const element = useRef<HTMLImageElement>(null);
  const asked: Drawn | null =
    src === null ? null : { key: `${String(tries)} ${src}`, src, srcSet, fades: here === null };
  const key = asked?.key;

  // Whole as it is first drawn: shown at once.
  useLayoutEffect(() => {
    const drawn = element.current;
    if (asked === null || here !== null || drawn === null || !drawn.complete || drawn.naturalWidth === 0) return;
    setHere({ ...asked, fades: false });
    // Only as an address is first drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const arrived = async (image: HTMLImageElement, drawn: Drawn) => {
    // One it would not decode ahead of time has loaded all the same.
    await image.decode().catch(() => undefined);
    // One let go of while it was decoded is nobody's.
    if (image.isConnected) setHere(drawn);
  };
  const isLost = lost !== null && lost.key === key && lost.read === read;
  const state = stateOf(failed || (here === null && isLost), asked, here);
  const coming = asked !== null && here?.key !== key && !isLost ? asked : null;
  return {
    state,
    pictures: state === "failed" || asked === null ? [] : [here, coming].filter((each) => each !== null),
    here,
    element,
    arrived,
    missed: (drawn: Drawn) => {
      setLost({ key: drawn.key, read });
      onFailed?.();
    },
    again: () => {
      setTries((count) => count + 1);
    },
  } as const;
}

/** In the picture's place: the mark, and what is said of it. */
function Failed({ alt, small, words }: { alt: string; small: boolean; words: string | undefined }) {
  return (
    <span className={typeLook("caption", styles.failed)} data-lost="">
      <Icon d={ACTION_ICONS.image} size="lg" />
      {small ? (
        <VisuallyHidden>{words ?? `${alt}. ${states.failed}`}</VisuallyHidden>
      ) : (
        <>
          {alt !== "" && <VisuallyHidden>{`${alt}. `}</VisuallyHidden>}
          {words ?? states.failed}
        </>
      )}
    </span>
  );
}

export function Photo(props: PhotoProps) {
  const { alt, shape, corner = "card", label, small = false, onOpen, onRetry } = props;
  const drawn = useDrawn(props);
  const failed = drawn.state === "failed";
  const press = failed
    ? onRetry &&
      (() => {
        drawn.again();
        onRetry();
      })
    : onOpen;
  // A button is named once, by itself: the picture in it says nothing more.
  const said = press === undefined ? alt : "";
  const inside: ReactNode = failed ? (
    <Failed alt={alt} small={small} words={props.failedWords} />
  ) : (
    <>
      {drawn.pictures.map((picture) => {
        const isHere = picture.key === drawn.here?.key;
        return (
          <img
            key={picture.key}
            ref={isHere ? undefined : drawn.element}
            className={classes(styles.picture, isHere && styles.here, isHere && picture.fades && styles.fades)}
            alt={isHere || drawn.here === null ? said : ""}
            loading={props.loading}
            decoding="async"
            sizes={props.sizes}
            srcSet={picture.srcSet}
            src={picture.src}
            onLoad={(event) => {
              if (!isHere) void drawn.arrived(event.currentTarget, picture);
            }}
            onError={() => {
              drawn.missed(picture);
            }}
          />
        );
      })}
      {drawn.pictures.length === 0 && said !== "" && <VisuallyHidden>{said}</VisuallyHidden>}
      {label !== undefined && <PhotoLabel at={props.labelAt ?? "start"}>{label}</PhotoLabel>}
    </>
  );
  const look = classes(styles.room, SHAPES[shape], CORNERS[corner], failed && styles.lost, NOT_RECORDED);
  return press === undefined ? (
    <span className={look}>{inside}</span>
  ) : (
    <Pressable className={classes(look, styles.pressed)} aria-label={failed ? undefined : alt} onClick={press}>
      {inside}
    </Pressable>
  );
}
