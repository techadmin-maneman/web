// The whole flow small, with the part in view, only where it is larger than its frame.

import { useLayoutEffect, useState, type RefObject } from "react";
import { flowPage as copy } from "../content/flows.ts";
import styles from "./flow-canvas.module.css";

const WIDEST = 168;
const TALLEST = 100;
interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function mapOf(canvas: HTMLElement, tree: HTMLElement): { size: Box; steps: readonly Box[]; view: Box } | null {
  const all = tree.getBoundingClientRect();
  const frame = canvas.getBoundingClientRect();
  if (all.width <= frame.width + 4 && all.height <= frame.height + 4) return null;
  const share = Math.min(WIDEST / all.width, TALLEST / all.height);
  const small = (left: number, top: number, width: number, height: number): Box => ({
    x: left * share,
    y: top * share,
    width: width * share,
    height: height * share,
  });
  const steps = [...tree.querySelectorAll("[data-step]")].map((step) => {
    const { left, top, width, height } = step.getBoundingClientRect();
    return small(left - all.left, top - all.top, width, height);
  });
  const view = small(
    Math.max(0, frame.left - all.left),
    Math.max(0, frame.top - all.top),
    Math.min(frame.width, all.width),
    Math.min(frame.height, all.height),
  );
  return { size: small(0, 0, all.width, all.height), steps, view };
}

export function FlowMap(props: {
  canvas: RefObject<HTMLElement | null>;
  tree: RefObject<HTMLElement | null>;
  /** What is drawn: the map is drawn again as it changes. */
  drawn: string;
}) {
  const { canvas, tree, drawn } = props;
  const [map, setMap] = useState<ReturnType<typeof mapOf>>(null);
  useLayoutEffect(() => {
    const [frame, all] = [canvas.current, tree.current];
    if (frame === null || all === null) return;
    const look = () => {
      setMap(mapOf(frame, all));
    };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(frame);
    watch.observe(all);
    frame.addEventListener("scroll", look, { passive: true });
    return () => {
      watch.disconnect();
      frame.removeEventListener("scroll", look);
    };
  }, [canvas, tree, drawn]);
  if (map === null) return null;
  return (
    <div className={styles.map} role="img" aria-label={copy.map}>
      <svg width={map.size.width} height={map.size.height}>
        {map.steps.map((step, at) => (
          <rect
            key={at}
            {...step}
            width={Math.max(2, step.width)}
            height={Math.max(2, step.height)}
            rx={1}
            className={styles.mapStep}
          />
        ))}
        <rect
          x={map.view.x + 1}
          y={map.view.y + 1}
          width={Math.max(2, map.view.width - 2)}
          height={Math.max(2, map.view.height - 2)}
          rx={2}
          className={styles.mapView}
        />
      </svg>
    </div>
  );
}
