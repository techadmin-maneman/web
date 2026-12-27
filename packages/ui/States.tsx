// A page's data on its way, and a page whose data did not come. What is coming is drawn as its shape, so a page keeps
// its form while it waits; what did not come is one line on a tint, with the way to try again. Each app gives them its
// words and its ground.

import { GLYPHS } from "@maneman/brand/icons";
import { VERBS } from "@maneman/brand/action-icons";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Button, type ButtonVariant } from "./Button.tsx";
import { classes } from "./classes.ts";
import { ErrorRef } from "./ErrorRef.tsx";
import { Icon } from "./Icon.tsx";
import { useActionIcon } from "./icon-actions.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { states, withoutRetry } from "./words.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./states.module.css";

/**
 * What is coming: a list's rows, a line of figures, a few lines of words, a card, a page's title and its card, or, as
 * tall as what comes in its very place, one box of a form or one line of a note.
 */
export type LoadingShape = "rows" | "figures" | "text" | "card" | "page" | "box" | "line";

/** How long a wait lasts before its shape shows (--duration-shape), so a quick answer flashes nothing. */
const SHOWS_AFTER_MS = 200;
/** As long as every fade (--duration-quick). */
const FADES_MS = 160;

/** Every element about the shape, nearest first, each with what it held while the shape stood. */
function around(shape: Element): readonly (readonly [Element, ReadonlySet<Element>])[] {
  const parent = shape.parentElement;
  return parent === null ? [] : [[parent, new Set(parent.children)], ...around(parent)];
}

/** What of it fades in: a console panel's title stood through the wait, so only what it holds does. */
function fadesIn(came: Element): readonly Element[] {
  const panels = came.matches("[data-panel]") ? [came] : [...came.querySelectorAll("[data-panel]")];
  if (panels.length === 0) return [came];
  return panels.flatMap((panel) => [...panel.children].filter((part) => !part.matches("[data-panel-head]")));
}

/** What comes in the shape's place fades in over it, where the shape was up long enough to be seen. */
function useGivesWay(shape: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const drawn = shape.current;
    const since = Date.now();
    return () => {
      if (drawn === null || Date.now() - since < SHOWS_AFTER_MS) return;
      const stood = around(drawn);
      // Once React has put what came in its place, and before any of it is painted.
      queueMicrotask(() => {
        const [place, held] = stood.find(([element]) => element.isConnected) ?? [];
        for (const came of place?.children ?? []) {
          if (held?.has(came) !== false || typeof came.animate !== "function") continue;
          for (const part of fadesIn(came)) {
            part.animate({ opacity: [0, 1] }, { duration: FADES_MS, easing: "ease-out" });
          }
        }
      });
    };
  }, [shape]);
}

const TILES = [0, 1, 2];

function Blocks({ shape, count, people }: { shape: LoadingShape; count: number; people: boolean }) {
  switch (shape) {
    case "rows":
      return Array.from({ length: count }, (_, row) => (
        <div key={row} className={styles.row}>
          {people && <span className={styles.face} />}
          <span className={styles.lines}>
            <span className={classes(styles.bar, styles.name)} />
            <span className={classes(styles.bar, styles.detail)} />
          </span>
          <span className={classes(styles.bar, styles.end)} />
        </div>
      ));
    case "figures":
      return (
        <div className={styles.tiles}>
          {TILES.map((tile) => (
            <div key={tile} className={styles.tile}>
              <span className={classes(styles.bar, styles.figureName)} />
              <span className={classes(styles.bar, styles.figure)} />
            </div>
          ))}
        </div>
      );
    case "text":
      return (
        <div className={styles.lines}>
          <span className={classes(styles.bar, styles.full)} />
          <span className={classes(styles.bar, styles.full)} />
          <span className={classes(styles.bar, styles.name)} />
        </div>
      );
    case "card":
      return <div className={styles.card} />;
    case "box":
      return <span className={styles.box} data-box-shape="" />;
    case "line":
      return <span className={classes(styles.bar, styles.line)} />;
    case "page":
      return (
        <>
          <span className={classes(styles.bar, styles.title)} />
          <div className={styles.card} />
        </>
      );
  }
}

/** The shape of what is coming, and the word for it, said once. */
export function Loading({
  label = states.loading,
  ground = "paper",
  shape = "page",
  count = 3,
  people = false,
  className,
}: {
  /** The word said for it, the shared one unless the app says another. */
  label?: string;
  ground?: "paper" | "ink";
  shape?: LoadingShape;
  /** How many rows. */
  count?: number;
  /** Rows of people, each with a face. */
  people?: boolean;
  className?: string | undefined;
}) {
  const box = useRef<HTMLDivElement>(null);
  useGivesWay(box);
  return (
    <div
      ref={box}
      className={classes(styles.loading, ground === "ink" && styles.onInk, className)}
      role="status"
      data-roomed=""
    >
      <VisuallyHidden>{label}</VisuallyHidden>
      <div className={classes(styles.shape, shape === "rows" && styles.rows)}>
        <Blocks shape={shape} count={count} people={people} />
      </div>
    </div>
  );
}

/**
 * Tries again. Where the line and its button give way to what comes, the focus goes to the page or the drawer they stood
 * in, not to the top of the document.
 */
function retryFrom(button: HTMLElement, onRetry: () => void): void {
  const within = button.closest<HTMLElement>('[tabindex="-1"]');
  onRetry();
  requestAnimationFrame(() => {
    if (!button.isConnected && document.activeElement === document.body) within?.focus({ preventScroll: true });
  });
}

/**
 * The one look of what did not come: an icon, one line said at once with what stands under it, and the ways on at its
 * right, or under the words where there is no room. A page whose way on is no retry gives its own.
 */
export function FailedLine({
  message,
  polite = false,
  reference = null,
  className,
  children,
}: {
  message: string;
  /** Said when the reader is next free rather than at once: a page waiting for the connection, which is no fault. */
  polite?: boolean;
  /** Under the line, and not said with it: the failed call's reference (./ErrorRef.tsx). */
  reference?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div className={classes(styles.place, className)} data-roomed="" data-tips-beneath="">
      <div className={typeLook("body", styles.failed)}>
        <span className={styles.mark}>
          <Icon d={GLYPHS.wrong} size="md" />
        </span>
        <div className={styles.beside}>
          <div className={styles.said}>
            <p className={classes(strong, styles.message)} role={polite ? "status" : "alert"}>
              {message}
            </p>
            {reference}
          </div>
          {children !== undefined && children !== null && <div className={styles.ways}>{children}</div>}
        </div>
      </div>
    </div>
  );
}

/** One line saying the data did not come, and a way to try again. */
export function Failed({
  message,
  retry,
  onRetry,
  button = "secondary",
  polite,
  className,
  reference = null,
  also = null,
}: {
  message: string;
  retry: string;
  onRetry: () => void;
  /** The retry's look: secondary unless it stands on navy. */
  button?: ButtonVariant;
  polite?: boolean;
  className?: string | undefined;
  reference?: ReactNode;
  /** A second way on, beside the retry: a link to reach us. */
  also?: ReactNode;
}) {
  const retryIcon = useActionIcon(VERBS.retry);
  return (
    <FailedLine message={withoutRetry(message, retry)} polite={polite} reference={reference} className={className}>
      {also}
      <Button
        variant={button}
        size="small"
        words
        icon={retryIcon}
        onClick={(event) => {
          retryFrom(event.currentTarget, onRetry);
        }}
      >
        {retry}
      </Button>
    </FailedLine>
  );
}

/** In the very place of what comes, so with no room of its own about it. */
const IN_PLACE: ReadonlySet<LoadingShape> = new Set(["box", "line"]);

/** A console panel while its data comes, at the panel's padding: its rows, unless it holds something else. */
export function PanelLoading({
  shape = "rows",
  count,
  people,
}: {
  shape?: LoadingShape;
  count?: number;
  people?: boolean;
}) {
  return (
    <Loading
      label={states.loading}
      shape={shape}
      count={count}
      people={people}
      className={IN_PLACE.has(shape) ? styles.inPlace : styles.panel}
    />
  );
}

/** A console panel or drawer whose link names nothing this login can open: PanelFailed's place and look, no retry. */
export function PanelMissing({ line }: { line: string }) {
  return <FailedLine message={line} className={styles.panel} />;
}

/**
 * A console panel whose data did not come. `requestId`: the failed call's, for ops to quote; null when none answered.
 * `message` names what did not, where the panel shows the rest.
 */
export function PanelFailed(props: { onRetry: () => void; requestId: string | null; message?: string }) {
  const { onRetry, requestId, message = states.failed } = props;
  const reference = requestId === null ? null : <ErrorRef requestId={requestId} words={states.ref} />;
  return (
    <Failed message={message} retry={states.retry} onRetry={onRetry} className={styles.panel} reference={reference} />
  );
}
