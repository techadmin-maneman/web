// An item's own buttons in a list ops order, an icon each: up, down, and off the list.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { IconButton } from "@maneman/ui/IconButton";
import styles from "./moves.module.css";

/** What one does, by its words; null where it can't, as the first can't go up nor the last down. */
type Press = (() => void) | null;

export function Moves(props: {
  readonly words: { readonly up: string; readonly down: string; readonly remove: string };
  readonly busy: boolean;
  readonly onUp: Press;
  readonly onDown: Press;
  readonly onRemove: Press;
}) {
  const buttons = [
    [props.words.up, ACTION_ICONS.chevronUp, props.onUp],
    [props.words.down, ACTION_ICONS.chevronDown, props.onDown],
    [props.words.remove, ICONS.cross, props.onRemove],
  ] as const;
  return (
    <span className={styles.moves} data-moves="">
      {buttons.map(([label, d, onPress]) => (
        <IconButton
          key={d}
          className={styles.move}
          d={d}
          size="small"
          label={label}
          title={label}
          disabled={onPress === null || props.busy}
          onClick={onPress ?? undefined}
        />
      ))}
    </span>
  );
}
