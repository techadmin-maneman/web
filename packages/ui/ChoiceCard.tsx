// One of a few to choose, drawn as a card whose words are the screen's: a service and its price, a look to try. The radio
// is the browser's, unseen, over the whole card, so the card is what is tapped and the keyboard and a screen reader work
// as they do with any radio. `words` ends in the dot; `lead` begins with it; `picture` stands a picture whole over its
// words, ringed and ticked once chosen, and with no picture is a card of its words alone.

import { ICONS } from "@maneman/brand/icons";
import type { ChangeEvent, ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { RadioDot } from "./ticks.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./choice-card.module.css";

export function ChoiceCard({
  name,
  checked,
  disabled = false,
  look = "words",
  picture,
  className,
  onChange,
  children,
}: {
  readonly name: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly look?: "words" | "lead" | "picture";
  /** What stands over the words of a `picture` card; left out, the card is its words alone. */
  readonly picture?: ReactNode;
  readonly className?: string | undefined;
  readonly onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly children: ReactNode;
}) {
  const pictured = look === "picture" && picture !== undefined;
  const dot = <RadioDot chosen={checked} off={disabled} />;
  const drawn = classes(styles.card, pictured ? styles.pictured : styles.edged, styles[look], strong, className);
  return (
    <label className={typeLook(pictured ? "secondary" : "body", drawn)}>
      <input
        className={styles.radio}
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      {look === "lead" && dot}
      {pictured && (
        <span className={styles.frame}>
          {picture}
          <span className={styles.tick} aria-hidden="true">
            <Icon d={ICONS.tick} size="xs" />
          </span>
        </span>
      )}
      {children}
      {look === "words" && dot}
    </label>
  );
}

/** The quieter words on a card, muted whether it is chosen or not. */
export const CARD_NOTE = styles.note;
