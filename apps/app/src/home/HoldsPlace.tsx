// The place of a part Home says is coming, held while its read is on its way, as one line of what it becomes. Where
// nothing came after all, it closes up rather than leaving what is beneath to jump.

import { PanelLoading } from "@maneman/ui/States";
import { wantsLessMotion } from "@maneman/ui/media";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** As long as every fade (--duration-quick). */
const CLOSES_MS = 160;

/** `empty`: the read is over, and gave nothing. `title` stands over the line where the part has one of its own. */
export function HoldsPlace({ empty, className, title }: { empty: boolean; className?: string; title?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [isGone, setGone] = useState(empty);
  useLayoutEffect(() => {
    const place = box.current;
    if (!empty || place === null) return;
    if (typeof place.animate !== "function" || wantsLessMotion()) {
      setGone(true);
      return;
    }
    // The gap beneath goes with it, so nothing is left to close once it is taken away.
    const gap = Number.parseFloat(getComputedStyle(place.parentElement ?? place).rowGap) || 0;
    place.style.overflow = "hidden";
    const closing = place.animate(
      [
        { height: `${String(place.offsetHeight)}px`, opacity: 1 },
        { height: "0px", paddingTop: "0px", marginBottom: `${String(-gap)}px`, opacity: 0 },
      ],
      { duration: CLOSES_MS, easing: "ease-out", fill: "forwards" },
    );
    closing.onfinish = () => {
      setGone(true);
    };
    return () => {
      closing.cancel();
    };
  }, [empty]);
  if (isGone) return null;
  return (
    <div ref={box} className={className}>
      {title}
      <PanelLoading shape="line" />
    </div>
  );
}
