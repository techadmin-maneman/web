// The head of every sheet and drawer (./Sheet.tsx, ./Drawer.tsx): its title, the step back where it is a step in, and
// its one cross; over it on a phone the handle it is dragged by. The body beneath it scrolls, and a hairline parts the
// two once it has.

import { ICONS } from "@maneman/brand/icons";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { focusIfLost } from "./arrival.ts";
import { classes } from "./classes.ts";
import { partOf } from "./drawer-part.ts";
import { IconButton } from "./IconButton.tsx";
import { typeLook } from "./type.ts";
import type { DragHandlers } from "./useDragShut.ts";
import styles from "./panel-head.module.css";

/** How a panel comes in, follows the finger and goes, for its dialog; and how a step moves in it, for its body. */
export const PANEL = { moving: styles.moving, stepping: styles.stepping };

/** The handle alone, over a panel that draws its own head. */
export function PanelHandle({ drag }: { readonly drag: DragHandlers }) {
  return (
    <div className={classes(styles.grip, styles.alone)} aria-hidden="true" {...drag}>
      <span className={styles.handle} />
    </div>
  );
}

/**
 * A step in or back within a panel that stays: what it holds slides in from the side it comes from, and its title takes
 * the focus the last step's button took with it. `step` is what the panel shows; `isIn`, whether it is a step in.
 */
export function useStep(body: RefObject<HTMLElement | null>, titleId: string, step: string, isIn: boolean): void {
  const last = useRef({ step, isIn });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { step, isIn };
    if (was.step === step && was.isIn === isIn) return;
    const title = document.getElementById(titleId);
    // On the panel itself, as it opened, the focus has yet to be anywhere; at its foot it is on what was pressed, which
    // may stand on as the next step's own button. Either way the step that comes is read out.
    const on = document.activeElement;
    if (on instanceof HTMLElement && on.matches("dialog, [data-panel-foot] *")) on.blur();
    focusIfLost(title);
    if (body.current === null || !(was.isIn || isIn)) return;
    body.current.scrollTop = 0;
    delete body.current.dataset.step;
    // Read, so one step in after another starts its slide again.
    body.current.getBoundingClientRect();
    body.current.dataset.step = isIn ? "in" : "back";
  }, [body, titleId, step, isIn]);
}

/** Marks a panel whose body has scrolled, for its head's hairline. */
export const markScrolled = (body: HTMLElement): void => {
  const head = partOf(body)?.querySelector<HTMLElement>("[data-panel-head]");
  if (head === null || head === undefined) return;
  if (body.scrollTop > 0) head.dataset.scrolled = "";
  else delete head.dataset.scrolled;
};

export function PanelHead({
  titleId,
  title,
  sub,
  aside,
  back,
  cross,
  drag,
  className,
}: {
  readonly titleId: string;
  readonly title: ReactNode;
  /** A line beneath the title. */
  readonly sub?: ReactNode;
  /** What stands before the cross: a badge. */
  readonly aside?: ReactNode;
  readonly back?: { readonly label: string; readonly held: boolean; readonly onBack: () => void } | undefined;
  /** The cross, or its room where it is not drawn. */
  readonly cross: ReactNode;
  /** None on a panel that is a screen of its own, which has no handle. */
  readonly drag: DragHandlers | null;
  readonly className?: string | undefined;
}) {
  return (
    <div className={classes(styles.grip, className)} {...drag}>
      {drag !== null && <span className={styles.handle} aria-hidden="true" />}
      <div className={classes(styles.head, back !== undefined && styles.stepped)} data-panel-head="">
        {back !== undefined && (
          <IconButton d={ICONS.back} label={back.label} disabled={back.held} onClick={back.onBack} data-leaves="" />
        )}
        <div className={styles.words}>
          <h2 className={typeLook("section", styles.title)} id={titleId}>
            {title}
          </h2>
          {sub !== undefined && <p className={typeLook("secondary", styles.sub)}>{sub}</p>}
        </div>
        <div className={styles.aside}>
          {aside}
          {cross}
        </div>
      </div>
    </div>
  );
}
