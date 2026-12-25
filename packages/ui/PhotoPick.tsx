// A way to pick photographs from the phone: the browser's file chooser, unseen, inside what the screen draws for it,
// as a dashed tile with a plus, as words that act, or as a small outlined button, its icon alone in the console. What is
// drawn takes the chooser's focus ring.
//
//   <PhotoPick look="tile" label="Add photos" multiple onPick={add}><Icon d={ICONS.plus} size="md" /></PhotoPick>
//   <PhotoPick look="button" icon={ACTION_ICONS.image} label="Add a photo" onPick={add}>Add a photo</PhotoPick>

import { useContext, type ReactNode } from "react";
import { buttonLook } from "./Button.tsx";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { IconActions } from "./icon-actions.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import styles from "./photo-pick.module.css";

export function PhotoPick({
  look,
  icon,
  label,
  multiple = false,
  disabled = false,
  className,
  onPick,
  children,
}: {
  /** A tile beside the photographs picked, words among other words, or a button among other buttons. */
  readonly look: "tile" | "words" | "button";
  /** The button's, which alone is drawn in the console, the words its name. */
  readonly icon?: string;
  /** What it does, for a screen reader: "Add photos". */
  readonly label: string;
  readonly multiple?: boolean;
  readonly disabled?: boolean;
  readonly className?: string | undefined;
  readonly onPick: (files: readonly File[]) => void;
  readonly children: ReactNode;
}) {
  const alone = useContext(IconActions) ? icon : undefined;
  const drawn = classes(
    styles[look],
    look === "button" && buttonLook({ variant: "secondary", size: "small", iconOnly: alone !== undefined }),
    className,
  );
  return (
    <label className={drawn} aria-disabled={disabled} data-tip={alone === undefined ? undefined : label}>
      {alone === undefined ? (
        children
      ) : (
        <>
          <Icon d={alone} size="sm" />
          <VisuallyHidden>{children}</VisuallyHidden>
        </>
      )}
      <input
        className={styles.file}
        type="file"
        accept="image/*"
        multiple={multiple}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => {
          onPick([...(event.currentTarget.files ?? [])]);
          // So the same photograph can be picked again after it was taken out.
          event.currentTarget.value = "";
        }}
      />
    </label>
  );
}
