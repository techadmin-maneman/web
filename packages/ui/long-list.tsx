// A long list to search and choose from, beside the box it was opened from (./select-box.tsx), in a menu's panel.

import type { RefObject } from "react";
import { classes } from "./classes.ts";
import { PickList, type PickItem } from "./PickList.tsx";
import { useBeside } from "./useBeside.ts";
import { useDismissed } from "./useDismissed.ts";
import { useSeenLeaving } from "./useSeenLeaving.ts";
import frame from "./beside-panel.module.css";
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
  useBeside(true, props.beside, panel, { align: "start", room: "side" });
  useSeenLeaving(panel);
  return (
    <div ref={panel} popover="manual" className={classes(frame.panel, popover.panel, styles.long)} data-ground="card">
      <PickList label={props.label} items={props.items} onChoose={props.onChoose} onClose={close} />
    </div>
  );
}
