// The sheet a date or a time is picked in on a phone (./DateRangePanel.tsx, ./TimeSheet.tsx): what is picked over it, and
// a cross. Closed by its own `close`, it hands the keyboard back to the box that opened it.

import { ICONS } from "@maneman/brand/icons";
import { useId, useRef, type ReactNode } from "react";
import { IconButton } from "./IconButton.tsx";
import { Sheet, SheetPanel } from "./Sheet.tsx";
import { CLOSE } from "./words.ts";
import styles from "./picker-sheet.module.css";

export function PickerSheet(props: {
  readonly title: string;
  /** Its words as the app says them, where not in English. */
  readonly say?: ((text: string) => string) | undefined;
  readonly onClose: () => void;
  readonly children: (close: () => void) => ReactNode;
}) {
  const title = useId();
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  return (
    <Sheet ref={sheet} labelledBy={title} onClose={props.onClose}>
      <SheetPanel className={styles.sheet}>
        <div className={styles.head}>
          <h2 id={title} className={styles.title}>
            {props.title}
          </h2>
          <IconButton d={ICONS.cross} size="md" label={props.say?.(CLOSE) ?? CLOSE} onClick={close} />
        </div>
        {props.children(close)}
      </SheetPanel>
    </Sheet>
  );
}
