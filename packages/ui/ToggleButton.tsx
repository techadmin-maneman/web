// The one filter pill: a word pressed while it is on, with how many it shows where that is worth a glance. Where one of
// a few is chosen it stands in a ./ToggleGroup.tsx, and is a radio of it. A choice may carry a quieter line beneath its
// words, and is then a box; a filter that is on may have a cross that takes it off. On paper, or on the ink.

import { ICONS } from "@maneman/brand/icons";
import { quantity } from "@maneman/web-kit/figures";
import { useContext, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { countLook, crossLook, crossMark, holdingLook, insideLook, linesLook, subLook, togglePill } from "./pill.ts";
import { InToggleGroup } from "./useRadioKeys.ts";
import { typeLook } from "./type.ts";

/** The room of a count of three figures, each as wide as a figure is. */
const COUNT_ROOM = "\u2007\u2007\u2007";

export function ToggleButton({
  pressed,
  onInk = false,
  count,
  sub,
  onRemove,
  removeLabel,
  className,
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-pressed" | "role" | "aria-checked"> & {
  readonly pressed: boolean;
  readonly onInk?: boolean;
  /** How many it shows, after its words: a filter's; null while that is read, its room kept. */
  readonly count?: number | null | undefined;
  /** A quieter line beneath its words: what a choice means, or who does what next. */
  readonly sub?: ReactNode;
  /** A filter that is on, taken off by a cross at its end, whose name says what it takes off. */
  readonly onRemove?: () => void;
  readonly removeLabel?: string;
}) {
  const inGroup = useContext(InToggleGroup);
  if (onRemove !== undefined)
    return (
      <span className={holdingLook(pressed)}>
        <span className={insideLook}>{children}</span>
        <button type="button" className={crossLook} aria-label={removeLabel} onClick={onRemove}>
          <span className={crossMark}>
            <Icon d={ICONS.cross} size="xs" />
          </span>
        </button>
      </span>
    );
  const said = inGroup ? { role: "radio", "aria-checked": pressed } : { "aria-pressed": pressed };
  return (
    <button {...rest} {...said} type="button" className={togglePill({ onInk, box: sub !== undefined, className })}>
      {sub === undefined ? (
        children
      ) : (
        <span className={linesLook}>
          <span>{children}</span>
          <span className={typeLook("secondary", subLook)}>{sub}</span>
        </span>
      )}
      {count !== undefined && <span className={countLook}>{count === null ? COUNT_ROOM : quantity(count)}</span>}
    </button>
  );
}
