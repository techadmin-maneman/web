// A long list to search and choose from, beside the box it was opened from (./select-box.tsx), in a menu's panel.

import { useLayoutEffect, useRef, type RefObject } from "react";
import { classes } from "./classes.ts";
import { leave } from "./overlay-leave.ts";
import { PickList, type PickItem } from "./PickList.tsx";
import { useBeside } from "./useBeside.ts";
import { useDismissed } from "./useDismissed.ts";
import popover from "./popover.module.css";
import styles from "./field.module.css";

export function LongList(props: {
  readonly label: string;
  readonly items: readonly PickItem[];
  readonly beside: RefObject<HTMLSelectElement | null>;
  readonly onChoose: (key: string) => void;
  readonly onClose: () => void;
}) {
  const [panel, close] = useDismissed(true, props.beside, props.onClose);
  const takeBack = useRef<(() => void) | null>(null);
  useBeside(true, props.beside, panel, { align: "start", room: "side" });
  useLayoutEffect(() => {
    const shown = panel.current;
    if (shown === null) return undefined;
    // As it is developed, React takes each part off the page and puts it back at once: that one was never leaving.
    takeBack.current?.();
    return () => {
      takeBack.current = leave(shown);
    };
  }, [panel]);
  return (
    <div ref={panel} popover="manual" className={classes(popover.panel, styles.long)} data-ground="card">
      <PickList label={props.label} items={props.items} onChoose={props.onChoose} onClose={close} />
    </div>
  );
}
