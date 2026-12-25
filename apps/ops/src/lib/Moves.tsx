// An item's own buttons in a list ops order, an icon each: up, down, and off the list.

import { VERBS } from "@maneman/brand/action-icons";
import { IconButton } from "@maneman/ui/IconButton";
import { usePressed } from "@maneman/ui/usePressed";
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
  const pressed = usePressed(props.busy);
  const buttons = [
    [props.words.up, VERBS.moveUp, props.onUp],
    [props.words.down, VERBS.moveDown, props.onDown],
    [props.words.remove, VERBS.close, props.onRemove],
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
          {...pressed(d, () => onPress?.(), onPress === null)}
        />
      ))}
    </span>
  );
}
