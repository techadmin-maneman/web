// The box somebody's own words are typed in, which ./Field.tsx gives out as TextArea.

import { useId, useLayoutEffect, useRef, type Ref, type TextareaHTMLAttributes } from "react";
import { boxLook } from "./box-look.ts";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import { charactersLeft } from "./words.ts";
import styles from "./field.module.css";

/** As tall as its words, for a browser that does not size a box to them itself; the stylesheet holds it to its lines. */
function fitWords(area: HTMLTextAreaElement | null): void {
  const sizesItself = area !== null && Reflect.has(area.style, "fieldSizing");
  if (area === null || sizesItself) return;
  area.style.height = "auto";
  area.style.height = `${String(area.scrollHeight + area.offsetHeight - area.clientHeight)}px`;
}

/** The room left is said once this few characters are left, or a tenth of the most, whichever is more. */
const FEW_LEFT = 30;

/**
 * More than a line: a reason, an answer to a client. It grows with its words, from three lines to eight, and scrolls
 * past them. With `count`, how much of its `maxLength` is left is said at its foot as the end comes near.
 */
export function TextArea({
  className,
  count = false,
  ref,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "rows"> & {
  readonly count?: boolean;
  readonly ref?: Ref<HTMLTextAreaElement>;
}) {
  const countId = useId();
  const own = useRef<HTMLTextAreaElement>(null);
  const { value, maxLength } = rest;
  useLayoutEffect(() => {
    fitWords(own.current);
  }, [value]);
  const hold = (textarea: HTMLTextAreaElement | null) => {
    own.current = textarea;
    if (typeof ref === "function") ref(textarea);
    else if (ref) ref.current = textarea;
  };
  const left = count && maxLength !== undefined ? maxLength - String(value ?? "").length : null;
  const isShort = left !== null && maxLength !== undefined && left <= Math.max(FEW_LEFT, maxLength / 10);
  const described = [rest["aria-describedby"], isShort ? countId : undefined].filter((id) => id !== undefined);
  const area = (
    <textarea
      {...rest}
      ref={hold}
      aria-describedby={described.length === 0 ? undefined : described.join(" ")}
      className={classes(boxLook, styles.area, className)}
    />
  );
  if (!count) return area;
  return (
    <div className={styles.counted}>
      {area}
      {isShort && (
        <p className={typeLook("caption", styles.count)} id={countId}>
          {charactersLeft(left)}
        </p>
      )}
    </div>
  );
}
