// The sheet a date or a time is picked in on a phone (./DateRangePanel.tsx, ./TimeGrid.tsx): what is picked over it, and
// a cross. Closed by its own `close`, it hands the keyboard back to the box that opened it.

import { ICONS } from "@maneman/brand/icons";
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { IconButton } from "./IconButton.tsx";
import { Sheet, SheetPanel } from "./Sheet.tsx";
import { CLOSE } from "./words.ts";
import { typeLook } from "./type.ts";
import styles from "./picker-sheet.module.css";

/** Escape closes the sheet, as the browser does, and nothing it stands in: not the drawer, nor the row being changed. */
function useEscapeIsOurs(sheet: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const element = sheet.current;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.stopPropagation();
    };
    element?.addEventListener("keydown", escape);
    return () => {
      element?.removeEventListener("keydown", escape);
    };
  }, [sheet]);
}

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
  useEscapeIsOurs(sheet);
  return (
    <Sheet ref={sheet} labelledBy={title} onClose={props.onClose}>
      <SheetPanel className={styles.sheet}>
        <div className={styles.head}>
          <h2 id={title} className={typeLook("section", styles.title)}>
            {props.title}
          </h2>
          <IconButton d={ICONS.cross} size="md" label={props.say?.(CLOSE) ?? CLOSE} onClick={close} />
        </div>
        {props.children(close)}
      </SheetPanel>
    </Sheet>
  );
}
