// A flow on a laptop: its steps from the top down, a branch's paths side by side till they meet again, on a ground that
// scrolls both ways. A phone lists the same steps (./FlowRows.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { classes } from "@maneman/ui/classes";
import { Icon } from "@maneman/ui/Icon";
import { IconButton } from "@maneman/ui/IconButton";
import { Pressable } from "@maneman/ui/Pressable";
import { TextButton } from "@maneman/ui/TextLink";
import { useLayoutEffect, useRef, useState } from "react";
import { flowPage as copy } from "../content/flows.ts";
import { Column } from "./CanvasSteps.tsx";
import { FlowMap } from "./FlowMap.tsx";
import { ChangedDot, FallRow, Lock, PathHead } from "./FlowParts.tsx";
import { foldable } from "./flow-tree.ts";
import type { FlowPage, FlowView } from "./flow-view.ts";
import { startWords } from "./step-words.ts";
import styles from "./flow-canvas.module.css";

const ZOOMS = [25, 33, 50, 67, 80, 90, 100, 110, 125, 150] as const;
/** The least Fit goes to, for the widest flow with every path open. */
const LEAST = 10;
/** The room kept beside the first path, and beside what stands at any step, when a wide flow opens. */
const EDGE = 12;

/** The start, and beside it what holds at any step with the paths only that leads to. */
function Start({ page }: { page: FlowPage }) {
  const { flow, tree, chosen } = page;
  return (
    <div className={styles.start} data-start="">
      <Pressable
        className={classes(styles.pill, styles.trigger, chosen?.kind === "start" && styles.chosen)}
        data-step="start"
        onClick={() => {
          page.choose({ kind: "start" });
        }}
      >
        <Icon d={ACTION_ICONS.play} size="xs" />
        <span>{startWords(flow)}</span>
        {flow.in_it !== null && !flow.nobody_yet && <span className={styles.count}>{copy.inIt(flow.in_it)}</span>}
      </Pressable>
      {tree.falls.length > 0 && (
        <div className={classes(styles.anyTime, tree.asides.length > 0 && styles.anyFar)} data-step="any" data-any="">
          <span className={styles.anyHead}>{copy.atAnyStep}</span>
          {tree.falls.map((drop) => (
            <FallRow key={drop.fall.id} page={page} drop={drop} />
          ))}
          {tree.asides.map((path) => (
            <div key={path.id} className={classes(styles.lane, styles.watched, styles.shut, styles.aside)}>
              <PathHead page={page} path={path} />
              <Column page={page} nodes={path.steps} first={`path:${path.id}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Puts the start in the middle; where the flow is wider than its frame, the first path in view with it. */
function centre(canvas: HTMLElement): void {
  const start = canvas.querySelector<HTMLElement>("[data-start]");
  if (start === null) return;
  const frame = canvas.getBoundingClientRect();
  const { left, width } = start.getBoundingClientRect();
  canvas.scrollLeft += left + width / 2 - (frame.left + frame.width / 2);
  const path = canvas.querySelector("[data-arm]")?.getBoundingClientRect();
  if (path === undefined || canvas.scrollWidth <= canvas.clientWidth) return;
  const right = (start.querySelector("[data-any]") ?? start).getBoundingClientRect().right;
  const spare = frame.right - EDGE * 2 - right;
  canvas.scrollLeft -= Math.max(0, Math.min(frame.left + EDGE - path.left, spare));
}

const zoomTo = (tree: HTMLElement, percent: number) => {
  tree.style.setProperty("--zoom", String(percent / 100));
};

/** The largest zoom, 100% at most, that shows the whole flow: each is tried, as words wrap anew at each. */
function fitting(canvas: HTMLElement, tree: HTMLElement): number {
  let [fits, over] = [LEAST, 101];
  while (over - fits > 1) {
    const tried = Math.floor((fits + over) / 2);
    zoomTo(tree, tried);
    if (canvas.scrollWidth <= canvas.clientWidth && canvas.scrollHeight <= canvas.clientHeight) fits = tried;
    else over = tried;
  }
  return fits;
}

/** The key to the dot of what the draft changes, though all it changes is gone, and to the lock of some steps alone. */
function Key({ page }: { page: FlowPage }) {
  const step = page.flow.definition.steps.find(({ id }) => page.flow.step_locks?.[id] === "all");
  const isSomeLocked = !page.flow.locked && step !== undefined;
  if (!isSomeLocked && !page.flow.isChanged) return null;
  return (
    <span className={styles.legend}>
      {page.flow.isChanged && (
        <span className={styles.key}>
          <ChangedDot /> {copy.changed}
        </span>
      )}
      {isSomeLocked && (
        <span className={styles.key}>
          <Lock page={page} step={step.id} /> {copy.locked}
        </span>
      )}
    </span>
  );
}

/** The canvas's look: less high for each thing over it. */
const heightOf = (flow: FlowView) =>
  classes(
    styles.canvas,
    flow.isOutOfOrder && styles.underNotice,
    // One never published has its draft alone, and no choice over it.
    flow.version !== null && flow.versions.some((each) => each.published_at === null) && styles.underVersions,
  );

export function FlowCanvas({ page, foldAll }: { page: FlowPage; foldAll: (isShut: boolean) => void }) {
  const canvas = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number>(100);
  const { flow, folded } = page;
  useLayoutEffect(() => {
    if (canvas.current === null || tree.current === null) return;
    zoomTo(tree.current, zoom);
    centre(canvas.current);
  }, [zoom]);
  const fit = () => {
    if (canvas.current === null || tree.current === null) return;
    const fits = fitting(canvas.current, tree.current);
    zoomTo(tree.current, fits);
    setZoom(fits);
  };
  const smaller = ZOOMS.findLast((each) => each < zoom);
  const larger = ZOOMS.find((each) => each > zoom);
  const isAnyFolded = folded.size > 0;
  return (
    <div className={styles.frame}>
      <div
        ref={canvas}
        className={heightOf(flow)}
        role="region"
        aria-label={copy.region(flow.name)}
        // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- a region that scrolls is scrolled by keys too
        tabIndex={0}
      >
        <div ref={tree} className={styles.tree}>
          <Start page={page} />
          <Column page={page} nodes={page.tree.steps} first="start" />
        </div>
      </div>
      <FlowMap canvas={canvas} tree={tree} drawn={`${String(zoom)} ${[...folded].join(" ")}`} />
      <div className={styles.bar}>
        <div className={styles.barLeft}>
          <div className={styles.tools}>
            <IconButton
              d={ICONS.minus}
              label={copy.zoomOut}
              size="small"
              aria-disabled={smaller === undefined}
              onClick={() => {
                setZoom(smaller ?? zoom);
              }}
            />
            <span className={styles.zoom} aria-live="polite">
              {copy.zoom(zoom)}
            </span>
            <IconButton
              d={ACTION_ICONS.plus}
              label={copy.zoomIn}
              size="small"
              aria-disabled={larger === undefined}
              onClick={() => {
                setZoom(larger ?? zoom);
              }}
            />
            <TextButton compact onClick={fit}>
              {copy.fit}
            </TextButton>
          </div>
          {foldable(page.tree.steps).length > 0 && (
            <TextButton
              compact
              onClick={() => {
                foldAll(!isAnyFolded);
              }}
            >
              {isAnyFolded ? copy.openAll : copy.foldAll}
            </TextButton>
          )}
        </div>
        <Key page={page} />
      </div>
    </div>
  );
}
