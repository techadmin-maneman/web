// The place of a part Home says is coming, held while its read is on its way, as one line of what it becomes. Where
// nothing came after all, it closes up rather than leaving what is beneath to jump.

import { cardLook } from "@maneman/ui/Card";
import { PanelLoading } from "@maneman/ui/States";
import { wantsLessMotion } from "@maneman/ui/media";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./home.module.css";

/** As long as every fade (--duration-quick). */
const CLOSES_MS = 160;

/** How far what is beneath moves up once `place` is gone, its gap and the rows it kept apart included. */
function movesUp(place: HTMLElement): number {
  const beneath = place.nextElementSibling;
  if (beneath === null) return place.offsetHeight;
  const before = beneath.getBoundingClientRect().bottom;
  place.remove();
  const after = beneath.getBoundingClientRect().bottom;
  beneath.before(place);
  return before - after;
}

/**
 * `empty`: the read is over, and gave nothing. `title` stands over the line where the part has one of its own. `card`: the
 * part is a card, as Home's are.
 */
export function HoldsPlace({ empty, card = false, title }: { empty: boolean; card?: boolean; title?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [isGone, setGone] = useState(empty);
  useLayoutEffect(() => {
    const place = box.current;
    if (!empty || place === null) return;
    if (typeof place.animate !== "function" || wantsLessMotion()) {
      setGone(true);
      return;
    }
    const height = place.offsetHeight;
    const shut = { height: "0px", paddingBlock: "0px", borderBlockWidth: "0px", opacity: 0 };
    const marginBottom = `${String(height - movesUp(place))}px`;
    place.style.overflow = "hidden";
    const closing = place.animate(
      [
        { height: `${String(height)}px`, opacity: 1 },
        { ...shut, marginBottom },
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
    <div
      ref={box}
      className={card ? cardLook("paper", styles.holds) : undefined}
      data-ground={card ? "card" : undefined}
    >
      {title}
      <PanelLoading shape="line" />
    </div>
  );
}
