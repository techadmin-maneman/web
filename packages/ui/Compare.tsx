// A before and an after, one over the other, with a divider between them that a finger, a mouse or the arrow keys move:
// the site's teaser and the client app's compare alike. A finger that goes sideways first takes the divider and holds
// it; one that goes up or down scrolls the page. A tap glides the divider there, and a second one to the middle. The
// range over the stage is unseen and takes no press: it is the keyboard's, and a screen reader's slider. The caller
// draws the two layers, clips the before one with COMPARE_BEFORE, and puts each layer's own label inside it, so the
// divider wipes a label away with its picture. The divider's place reaches CSS as --at, and as the bare number --at-n
// for a label to fade by, through the CSSOM, which the policy allows where it refuses a style attribute. The first time
// the stage is mostly in sight the divider leans a little and comes back, so it reads as something to move.

import { ICONS } from "@maneman/brand/icons";
import { type PointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { wantsLessMotion } from "./media.ts";
import styles from "./compare.module.css";

/** The class a caller gives its before layer, which shows it only to the divider's left. */
export const COMPARE_BEFORE = styles.before;

/** How far the first lean goes, in per cent, and how long the lean and the return take together. */
const LEAN = 8;
const LEAN_MS = 1100;
/** A tap's glide: as long as anything takes to cross a distance (tokens.css, --duration-travel). */
const GLIDE_MS = 240;
/** How far a finger goes before it is known which way, in px. */
const SLOP = 8;
/** Two taps this close, in ms and in px, are one double tap. */
const DOUBLE_MS = 300;
const DOUBLE_REACH = 40;

type Stage = RefObject<HTMLDivElement | null>;

function place(stage: HTMLElement | null, at: number): void {
  stage?.style.setProperty("--at", `${String(at)}%`);
  stage?.style.setProperty("--at-n", String(at));
}

/** The divider's place, whoever moves it: a whole per cent as it rests, and drawn between two while it glides. */
function useDivider(stage: Stage, start: number) {
  const [at, setAt] = useState(start);
  const drawn = useRef(start);
  const frame = useRef(0);
  const moved = useRef(false);
  const [divider] = useState(() => {
    const put = (to: number) => {
      drawn.current = to;
      place(stage.current, to);
    };
    const stop = () => {
      cancelAnimationFrame(frame.current);
    };
    const run = (ms: number, along: (done: number) => number) => {
      const began = performance.now();
      const step = (now: number) => {
        const done = Math.min(1, Math.max(0, now - began) / ms);
        put(along(done));
        if (done < 1) frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    };
    const moveTo = (to: number) => {
      stop();
      moved.current = true;
      put(to);
      setAt(to);
    };
    return {
      put,
      stop,
      moveTo,
      /** Pressed while it glides or leans: it stands where it is. */
      rest: () => {
        moveTo(Math.round(drawn.current));
      },
      glideTo: (to: number) => {
        const from = drawn.current;
        moveTo(to);
        if (wantsLessMotion()) return;
        put(from);
        run(GLIDE_MS, (done) => from + (to - from) * (1 - (1 - done) ** 3));
      },
      lean: () => {
        if (!moved.current) run(LEAN_MS, (done) => start + LEAN * Math.sin(Math.PI * done));
      },
    };
  });
  // Drawn before the first paint. Moved by a key before the page ran, it goes to where it was left.
  useLayoutEffect(() => {
    const left = Number(stage.current?.querySelector("input")?.value ?? start);
    if (left === start) divider.put(start);
    else divider.moveTo(left);
    return divider.stop;
  }, [stage, start, divider]);
  return [at, divider] as const;
}

type Divider = ReturnType<typeof useDivider>[1];

/** The lean, once, when the stage first comes into sight, unless motion is asked to stay still or it was moved. */
function useLean(stage: Stage, divider: Divider, wanted: boolean): void {
  useEffect(() => {
    const element = stage.current;
    if (!wanted || element === null || typeof IntersectionObserver === "undefined" || wantsLessMotion()) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        seen.disconnect();
        divider.lean();
      },
      { threshold: 0.6 },
    );
    seen.observe(element);
    return () => {
      seen.disconnect();
    };
  }, [stage, divider, wanted]);
}

/** A press on the stage: where it began, and whether it has taken the divider. */
interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly taken: boolean;
}

/** Whether a press has gone sideways, up or down, or not far enough to say. A mouse scrolls nothing by a drag. */
function wayOf(press: Press, event: PointerEvent): "across" | "along" | null {
  const [across, along] = [Math.abs(event.clientX - press.x), Math.abs(event.clientY - press.y)];
  if (event.pointerType !== "mouse" && along >= SLOP && along >= across) return "along";
  return across >= SLOP ? "across" : null;
}

/** What a finger or a mouse does on the stage. */
function usePresses(stage: Stage, divider: Divider) {
  const press = useRef<Press | null>(null);
  const tapped = useRef({ at: Number.NEGATIVE_INFINITY, x: 0, y: 0 });
  // Once the divider is taken the page stays where it is, however the finger strays.
  useEffect(() => {
    const element = stage.current;
    const hold = (event: TouchEvent) => {
      if (press.current?.taken === true && event.cancelable) event.preventDefault();
    };
    element?.addEventListener("touchmove", hold, { passive: false });
    return () => {
      element?.removeEventListener("touchmove", hold);
    };
  }, [stage]);

  const letGo = () => {
    press.current = null;
    stage.current?.removeAttribute("data-held");
  };
  const placeOf = ({ clientX }: PointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return 50;
    return Math.round(Math.min(100, Math.max(0, ((clientX - box.left) / box.width) * 100)));
  };
  const tap = (event: PointerEvent) => {
    const [last, x, y] = [tapped.current, event.clientX, event.clientY];
    const isDouble = event.timeStamp - last.at <= DOUBLE_MS && Math.hypot(x - last.x, y - last.y) <= DOUBLE_REACH;
    tapped.current = { at: isDouble ? Number.NEGATIVE_INFINITY : event.timeStamp, x, y };
    divider.glideTo(isDouble ? 50 : placeOf(event));
  };
  return {
    onPointerDown: (event: PointerEvent) => {
      // A second finger is the page's, to zoom, and the first lets go.
      if (!event.isPrimary) letGo();
      else if (event.button === 0) {
        divider.rest();
        press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, taken: false };
      }
    },
    onPointerMove: (event: PointerEvent) => {
      const now = press.current;
      if (now?.id !== event.pointerId) return;
      // A mouse let go of off the stage, which never heard of it.
      if (event.pointerType === "mouse" && event.buttons === 0) {
        letGo();
        return;
      }
      const way = now.taken ? "across" : wayOf(now, event);
      if (way === "along") letGo();
      if (way !== "across") return;
      if (!now.taken) {
        press.current = { ...now, taken: true };
        stage.current?.setPointerCapture(event.pointerId);
        stage.current?.setAttribute("data-held", "");
      }
      divider.moveTo(placeOf(event));
    },
    onPointerUp: (event: PointerEvent) => {
      const now = press.current;
      if (now?.id !== event.pointerId) return;
      letGo();
      if (!now.taken) tap(event);
      // The keyboard goes on from the divider; its ring waits for a key.
      stage.current?.setAttribute("data-pressed", "");
      stage.current?.querySelector("input")?.focus({ preventScroll: true });
    },
    onPointerCancel: letGo,
  };
}

export function Compare(props: {
  /** The two layers, each with its own label, and anything the surface lays over them: a tag. */
  readonly children: ReactNode;
  /** The slider's name: "Compare before and after". */
  readonly label: string;
  /** What a screen reader hears at a place: "46% before, 54% after". */
  readonly valueText: (at: number) => string;
  /** Where the divider starts, in per cent; the stylesheet draws the same place before the page runs. */
  readonly start?: number;
  /** The stage's size and place on its screen. */
  readonly className?: string | undefined;
  /** Whether the divider leans once when the stage first comes into sight. */
  readonly lean?: boolean | undefined;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [at, divider] = useDivider(stage, props.start ?? 50);
  useLean(stage, divider, props.lean ?? true);
  const presses = usePresses(stage, divider);
  const showRing = () => {
    stage.current?.removeAttribute("data-pressed");
  };
  return (
    <div ref={stage} className={classes(styles.stage, props.className)} {...presses}>
      {props.children}
      <div className={styles.divider} />
      <div className={styles.handle}>
        <Icon d={ICONS.handleLeft} size="xs" />
        <Icon d={ICONS.handleRight} size="xs" />
      </div>
      <input
        className={styles.range}
        type="range"
        min={0}
        max={100}
        value={at}
        aria-label={props.label}
        aria-valuetext={props.valueText(at)}
        onKeyDown={showRing}
        onBlur={showRing}
        onInput={(event) => {
          divider.moveTo(Number(event.currentTarget.value));
        }}
        onChange={(event) => {
          divider.moveTo(Number(event.currentTarget.value));
        }}
      />
    </div>
  );
}
