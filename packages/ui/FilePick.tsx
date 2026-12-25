// A file picked, as the redesign's upload box draws it: a dashed box with an upload glyph and what to choose, the
// browser's own file box unseen over it, so a click, a tap or the keyboard opens the picker as the browser's does. Once
// a file is chosen, its name shows in place of the words. Its styles sit with the boxes' (./field.module.css).

import { useState, type InputHTMLAttributes } from "react";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./field.module.css";

export function FilePick({
  words,
  className,
  onChange,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** What to choose, on the box: "Choose a CSV". */
  readonly words: string;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <span className={classes(typeLook("body", styles.filePick), className)}>
      <Icon d={ACTION_ICONS.upload} size="sm" />
      <span aria-hidden="true">{chosen ?? words}</span>
      <input
        {...rest}
        type="file"
        className={styles.filePickInput}
        onClick={(event) => {
          // A browser says nothing of the same file chosen again, as one mended since it was refused is.
          event.currentTarget.value = "";
        }}
        onChange={(event) => {
          setChosen(event.target.files?.[0]?.name ?? null);
          onChange?.(event);
        }}
      />
    </span>
  );
}
