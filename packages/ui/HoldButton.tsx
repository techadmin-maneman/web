// A button that acts only once held: pressed and held for --duration-hold, with a fill crossing it and the seconds left
// counted down as it is held, and nothing done when let go sooner. A finger, a mouse or Space and Enter hold it alike.
// The SOS is the one now; its words, and the line saying how to hold it, are the screen's.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { cssToken } from "./cssToken.ts";
import { Spinner } from "./Spinner.tsx";
import { typeLook } from "./type.ts";
import { useLate } from "./useLate.ts";
import styles from "./hold-button.module.css";

/**
 * How long it is held before it acts, as tokens.css has it, in milliseconds whether the built stylesheet says "3000ms"
 * or "3s"; three seconds where the page has no stylesheet.
 */
export function holdMs(token: string = cssToken("--duration-hold")): number {
  const held = parseFloat(token);
  if (!Number.isFinite(held) || held <= 0) return 3000;
  return token.trim().endsWith("ms") ? held : held * 1000;
}

const SECOND = 1000;

/** The hold's own clock: the seconds left while it is held, and null while it is not. */
function useHold({
  idle,
  onTick,
  onHeld,
}: {
  /** Holding it does nothing. */
  readonly idle: boolean;
  readonly onTick: ((secondsLeft: number) => void) | undefined;
  readonly onHeld: () => void;
}) {
  const [left, setLeft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const letGo = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setLeft(null);
  };
  /** One second of the hold after another, until none is left. */
  const count = (remaining: number) => {
    if (remaining <= 0) {
      letGo();
      onHeld();
      return;
    }
    const seconds = Math.ceil(remaining / SECOND);
    setLeft(seconds);
    onTick?.(seconds);
    const next = remaining - (seconds - 1) * SECOND;
    timer.current = setTimeout(() => {
      count(remaining - next);
    }, next);
  };
  const hold = () => {
    if (timer.current !== null || idle) return;
    count(holdMs());
  };
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return { left, hold, letGo };
}

export function HoldButton({
  children,
  sub,
  holdingSub,
  holdingLabel,
  describedBy,
  busy = false,
  disabled = false,
  className,
  onTick,
  onHeld,
}: {
  readonly children: ReactNode;
  /** A quieter line beneath its words: what holding it does. */
  readonly sub?: ReactNode;
  /** The line beneath while it is held, which says so where the fill is not drawn, as under reduced motion. */
  readonly holdingSub?: ReactNode;
  /** Its words while it is held, where they change, as the SOS's "Keep holding". */
  readonly holdingLabel?: ReactNode;
  /** The id of the line saying how to hold it. */
  readonly describedBy?: string | undefined;
  /** What holding it asked for is under way. Held again it acts again: an SOS never waits on the one before it. */
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly className?: string | undefined;
  /** Each second of the hold as it starts, with how many are left: 3, 2, 1. */
  readonly onTick?: (secondsLeft: number) => void;
  readonly onHeld: () => void;
}) {
  const late = useLate(busy);
  const { left, hold, letGo } = useHold({ idle: disabled, onTick, onHeld });
  const holding = left !== null;
  const line = holding ? (holdingSub ?? sub) : sub;
  return (
    <button
      type="button"
      data-at-once=""
      className={classes(typeLook("card", styles.hold), className)}
      data-holding={holding ? "" : undefined}
      disabled={disabled}
      aria-busy={busy ? true : undefined}
      aria-describedby={describedBy}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        hold();
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      onKeyDown={(event) => {
        if ((event.key === " " || event.key === "Enter") && !event.repeat) {
          event.preventDefault();
          hold();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") letGo();
      }}
      onBlur={letGo}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      <span className={styles.fill} aria-hidden="true" />
      <span className={styles.words}>
        <span>{holding && holdingLabel !== undefined ? holdingLabel : children}</span>
        {line !== undefined && <span className={typeLook("secondary", styles.sub)}>{line}</span>}
      </span>
      {(holding || late) && (
        <span className={typeLook("section", styles.count)} aria-hidden="true">
          {holding ? left : <Spinner size="md" atOnce />}
        </span>
      )}
    </button>
  );
}
