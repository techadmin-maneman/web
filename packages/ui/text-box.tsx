// The box a line of words is typed in, which ./Field.tsx gives out as TextInput.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useRef, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { boxLook, lineOf, widthOf, type Sized } from "./box-look.ts";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { Pressable } from "./Pressable.tsx";
import styles from "./field.module.css";

/** Empties a box as somebody deleting its words would, so its caller hears it as it hears any typing. */
function emptied(input: HTMLInputElement): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.focus();
}

/**
 * A line of text to type, the app's height; its width is the caller's. An icon may stand at its start; at its end, a
 * lock where it can be read and not changed, or Clear once something is typed.
 */
export function TextInput({
  className,
  compact,
  onInk,
  width,
  icon,
  clearable,
  ref,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "width"> &
  Sized & {
    readonly icon?: ReactNode;
    /** What Clear is read as, which asks for it: "Clear Search clients". */
    readonly clearable?: string;
    readonly ref?: Ref<HTMLInputElement>;
  }) {
  const room = useRef<HTMLDivElement>(null);
  const locked = rest.readOnly === true;
  const held = icon !== undefined || clearable !== undefined || locked;
  const wide = width ?? (rest.type === "date" ? "date" : undefined);
  const input = (
    <input
      {...rest}
      ref={ref}
      className={classes(boxLook, lineOf({ compact, onInk, width: held ? undefined : wide }), className)}
    />
  );
  if (!held) return input;
  const clears = clearable !== undefined && !locked && rest.disabled !== true;
  return (
    <div
      ref={room}
      className={classes(
        styles.withIcon,
        widthOf(wide),
        icon !== undefined && styles.iconFirst,
        locked && styles.iconLast,
        clearable !== undefined && styles.clearLast,
      )}
    >
      {icon !== undefined && (
        <span className={styles.icon}>{typeof icon === "string" ? <Icon d={icon} size="md" /> : icon}</span>
      )}
      {input}
      {locked && (
        <span className={styles.endIcon}>
          <Icon d={ACTION_ICONS.lock} size="sm" />
        </span>
      )}
      {clears && rest.value !== undefined && rest.value !== "" && (
        <Pressable
          className={styles.clear}
          aria-label={clearable}
          onClick={() => {
            const typed = room.current?.querySelector("input");
            if (typed) emptied(typed);
          }}
        >
          <Icon d={ACTION_ICONS.circleX} size="sm" />
        </Pressable>
      )}
    </div>
  );
}
