// A rating of one to five stars (design/client-redesign, a past visit's "How was this visit?"), filled up to the one
// under a finger, a pointer or the keyboard's place. A tap gives its star by its click; a finger may also slide along
// them, and the star it is lifted from is the rating. Buttons, not radios: the arrow keys choose a radio as they reach
// it, which here would give a rating no one meant, so they move, and Enter or Space gives it. On its way it stays filled
// and takes no other; refused, the stars are empty again. Once given, they are shown and not chosen again.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { pressCounts } from "./second-tap.ts";
import styles from "./star-rating.module.css";

const STARS = [1, 2, 3, 4, 5] as const;
/** How far a finger moves, in px, before it slides and is no tap. */
const SLIDES = 10;

/** Where each key goes from a star; any other key is not the stars'. */
const MOVES: Readonly<Record<string, (from: number) => number>> = {
  ArrowRight: (from) => Math.min(from + 1, STARS.length),
  ArrowUp: (from) => Math.min(from + 1, STARS.length),
  ArrowLeft: (from) => Math.max(from - 1, 1),
  ArrowDown: (from) => Math.max(from - 1, 1),
  Home: () => 1,
  End: () => STARS.length,
};

/** The star at a point: null once it is a star's height above or below them, which is how a press is taken back. */
function starAt(group: HTMLElement, { clientX, clientY }: { clientX: number; clientY: number }): number | null {
  const row = group.getBoundingClientRect();
  if (clientY < row.top - row.height || clientY > row.bottom + row.height) return null;
  const reached = [...group.children].filter((star) => star.getBoundingClientRect().left <= clientX);
  return Math.max(reached.length, 1);
}

interface Named {
  /** Each star as read out: "4 of 5". */
  readonly starLabel: (stars: number) => string;
  readonly className?: string | undefined;
}

type Rate = (stars: number) => Promise<unknown>;

/** What is filled, where the keyboard stands, and what the row of stars and each star answer to. */
function useRating(onRate: Rate) {
  const [aimed, setAimed] = useState<number | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const [stop, setStop] = useState(1);
  const sending = useRef(false);
  /** The fingers on the stars, or the mouse, by their ids: only one that is alone from first to last rates. */
  const down = useRef(new Set<number>());
  /** The one alone there: where it was set down, on which star, and whether it has slid from there. */
  const held = useRef<{ x: number; y: number; star: number | null; slid: boolean } | null>(null);
  const lifted = useRef(false);

  const send = async (stars: number) => {
    if (sending.current) return;
    sending.current = true;
    setSent(stars);
    try {
      await onRate(stars);
    } finally {
      sending.current = false;
      setSent(null);
      setAimed(null);
    }
  };
  const aim = (event: PointerEvent<HTMLElement>) => {
    const star = starAt(event.currentTarget, event);
    const press = down.current.has(event.pointerId) ? held.current : null;
    if (press !== null) {
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      press.slid ||= moved >= SLIDES || star !== press.star;
    }
    if (press !== null || (event.pointerType === "mouse" && event.buttons === 0)) setAimed(star);
  };
  const letGo = ({ pointerId }: PointerEvent<HTMLElement>) => {
    if (down.current.delete(pointerId)) held.current = null;
    setAimed(null);
  };
  const row = {
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      lifted.current = false;
      const to = MOVES[event.key]?.(stop);
      if (to === undefined) return;
      event.preventDefault();
      setStop(to);
      setAimed(to);
      event.currentTarget.querySelectorAll("button")[to - 1]?.focus();
    },
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      lifted.current = false;
      down.current.add(event.pointerId);
      if (down.current.size > 1) {
        held.current = null;
        setAimed(null);
        return;
      }
      // On stars that have only just come, a finger slides no more than it taps (./second-tap.ts).
      if (event.button !== 0 || !pressCounts()) return;
      const { clientX: x, clientY: y } = event;
      held.current = { x, y, star: starAt(event.currentTarget, event), slid: false };
      aim(event);
    },
    onPointerMove: aim,
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      aim(event);
      const slid = down.current.has(event.pointerId) && held.current?.slid === true;
      const stars = slid ? starAt(event.currentTarget, event) : null;
      lifted.current = slid;
      letGo(event);
      if (stars !== null) void send(stars);
    },
    onPointerCancel: letGo,
    onPointerLeave: letGo,
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setAimed(null);
    },
  };
  // The click a slide may end with has rated already; a key's click counts no presses.
  const click = (stars: number, { detail }: { detail: number }) => {
    if (detail > 0 && lifted.current) lifted.current = false;
    else void send(stars);
  };
  return { filled: sent ?? aimed ?? 0, sent, stop, setStop, row, click };
}

function StarsToChoose(props: Named & { readonly label: string; readonly onRate: Rate }) {
  const { filled, sent, stop, setStop, row, click } = useRating(props.onRate);
  return (
    <div
      {...row}
      className={classes(styles.stars, styles.slide, props.className)}
      role="group"
      aria-label={props.label}
    >
      {STARS.map((stars) => (
        <button
          key={stars}
          type="button"
          className={classes(styles.star, styles.choose, stars <= filled && styles.on)}
          tabIndex={stars === stop ? 0 : -1}
          aria-busy={stars === sent}
          aria-disabled={sent !== null}
          aria-label={props.starLabel(stars)}
          onFocus={() => {
            setStop(stars);
          }}
          onClick={(event) => {
            click(stars, event);
          }}
        >
          <Icon d={CLIENT_ICONS.star} size="md" />
        </button>
      ))}
    </div>
  );
}

export function StarRating({
  value,
  label,
  onRate,
  starLabel,
  className,
}: Named & {
  /** The group's name, read out: "Rate this visit". */
  readonly label: string;
  /** The stars given; null before any. */
  readonly value: number | null;
  /** Gives the rating, settled once it is answered. Left out once given: the stars are then shown, not chosen. */
  readonly onRate?: Rate;
}) {
  if (onRate !== undefined)
    return <StarsToChoose label={label} starLabel={starLabel} className={className} onRate={onRate} />;
  const given = value ?? 0;
  return (
    <p className={classes(styles.stars, className)} role="img" aria-label={starLabel(given)}>
      {STARS.map((stars) => (
        <span key={stars} className={classes(styles.star, stars <= given && styles.on)}>
          <Icon d={CLIENT_ICONS.star} size="md" />
        </span>
      ))}
    </p>
  );
}
