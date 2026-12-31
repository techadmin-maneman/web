// A sheet that rises from the foot of the column: a booking's steps, a photograph to download, a question before a tap
// that cannot be taken back. It is a native modal <dialog> as wide as the column and as tall as what it holds, headed by
// its title and one cross (./PanelHead.tsx), its body scrolling between that and its foot.
//
// It opens as it is drawn and is seen to go as it leaves the page (./useModal.ts). A caller that closes it itself --
// Done -- keeps a ref to it. The cross, Escape, a phone's Back, a tap outside and a drag down all end the same way
// (./useWaysOut.ts). One whose answer is on its way is `held`: no way out of it works until that is done. One that says
// what must not be lost to a stray tap is `crossOnly`, and stays over every other panel meanwhile. None takes a press
// meant for what was there before it, or before its title changed; one whose words and buttons change under a finger with
// no new title tells it what it `says`. A button in it that must be pressed on purpose is `UNHURRIED`.
//
//   <Sheet title={copy.title} closeLabel={copy.close} onClose={close} foot={<Button ...>{copy.next}</Button>}>
//
// One that is a screen of its own is `whole`: as tall as the phone's, with no handle, as there is no page to drag it off.
//
// A sheet that draws its own head gives `labelledBy` instead of a title, and holds a SheetPanel or a screen of its own.

import { ICONS } from "@maneman/brand/icons";
import { createContext, useContext, useId, useRef, type ReactNode, type RefObject } from "react";
import { BarPlace } from "./bar-place.ts";
import { classes } from "./classes.ts";
import { Pair } from "./pair.tsx";
import { Held } from "./hold-open.ts";
import { IconButton } from "./IconButton.tsx";
import { markScrolled, PANEL, PanelHandle, PanelHead, useStep } from "./PanelHead.tsx";
import { useDragShut, type DragHandlers } from "./useDragShut.ts";
import { useScrollStop } from "./useScrollStop.ts";
import { UNHURRIED, useRead } from "./useRead.ts";
import { useWaysOut } from "./useWaysOut.ts";
import { DISMISS } from "./words.ts";
import styles from "./sheet.module.css";

export { UNHURRIED };

/** What a panel in a sheet is dragged by; null in one that does not move. */
const Dragging = createContext<DragHandlers | null>(null);

/**
 * The panel of a sheet that draws its own head, on paper: it scrolls when it is taller than the screen, and keeps clear
 * of the phone's home bar. A sheet's own class sets what it holds. `whole` where it is a screen of its own, which has no
 * handle.
 */
export function SheetPanel({
  className,
  whole = false,
  ground = "card",
  children,
}: {
  readonly className?: string | undefined;
  readonly whole?: boolean;
  /** White, or the page's grey, for a screen of its own whose parts are in cards. */
  readonly ground?: "card" | "page";
  readonly children: ReactNode;
}) {
  const drag = useContext(Dragging);
  return (
    <div
      className={classes(styles.panel, styles.own, ground === "page" && styles.grey, className)}
      data-ground={ground}
    >
      {!whole && drag !== null && <PanelHandle drag={drag} />}
      {children}
    </div>
  );
}

type Head =
  | {
      /** The sheet's name, at its head. */
      readonly title: string;
      /** What its cross is read as: the app's word for Close. */
      readonly closeLabel: string;
      readonly labelledBy?: never;
    }
  | {
      /** The id of the heading of a sheet that draws its own. */
      readonly labelledBy: string;
      readonly title?: never;
      readonly closeLabel?: never;
    };

/** The panel of a sheet with a title: its head, its body, which alone scrolls, and its foot. */
function Framed(props: {
  readonly titleId: string;
  readonly title: string;
  readonly closeLabel: string;
  readonly onBack: (() => void) | undefined;
  readonly backLabel: string;
  readonly held: boolean;
  readonly foot: ReactNode;
  readonly drag: DragHandlers | null;
  readonly onCross: () => void;
  readonly children: ReactNode;
}) {
  const { onBack, held } = props;
  const body = useRef<HTMLDivElement>(null);
  useStep(body, props.titleId, props.title, onBack !== undefined);
  useScrollStop(body, props.titleId);
  return (
    <div className={styles.panel} data-ground="card">
      <PanelHead
        titleId={props.titleId}
        title={props.title}
        back={onBack === undefined ? undefined : { label: props.backLabel, held, onBack }}
        cross={
          <IconButton d={ICONS.cross} label={props.closeLabel} disabled={held} onClick={props.onCross} data-leaves="" />
        }
        drag={props.drag}
      />
      <div
        ref={body}
        className={classes(PANEL.stepping, styles.body)}
        onScroll={(event) => {
          markScrolled(event.currentTarget);
        }}
      >
        {props.children}
      </div>
      {props.foot !== undefined && props.foot !== null && (
        <div className={styles.foot} data-panel-foot="">
          <BarPlace value={Pair}>{props.foot}</BarPlace>
        </div>
      )}
    </div>
  );
}

export function Sheet({
  ref,
  title,
  closeLabel,
  labelledBy,
  onBack,
  backLabel = DISMISS.back,
  foot,
  className,
  whole = false,
  busy = false,
  held = false,
  outsideTapCloses = true,
  crossOnly = false,
  says,
  onClose,
  onCancel,
  children,
}: Head & {
  /** The caller's own ref, to close the sheet from inside it. */
  readonly ref?: RefObject<HTMLDialogElement | null>;
  /** Where this is a step in: Back at its head, and a phone's Back, go to the step before. The cross still closes. */
  readonly onBack?: (() => void) | undefined;
  readonly backLabel?: string;
  /** Its actions, in view at its foot however long the body. */
  readonly foot?: ReactNode;
  /** The caller's own class for the frame: a screen's height, say. */
  readonly className?: string | undefined;
  /** A screen of its own, as tall as the phone's. */
  readonly whole?: boolean;
  /** Working on what was asked, as a card being made: said to a screen reader. */
  readonly busy?: boolean;
  /** Its answer on its way: it stays until that is done, so what comes of it is seen. */
  readonly held?: boolean;
  /** False where a tap outside, or a drag, should do nothing, as on a question that wants an answer. */
  readonly outsideTapCloses?: boolean;
  /**
   * What it says must be known to have been read: only its cross closes it, by a press begun half a second or more after
   * it comes to, and no other panel stands over it. Its caller takes it away, in `onClose`.
   */
  readonly crossOnly?: boolean;
  /**
   * What it says now, in any words of the caller's, where more than its title changes: as a sheet opens, and each time
   * this or its title changes, no press on the sheet counts that began before, or within half a second after, but the
   * holding of a HoldButton, and none is drawn pressed.
   */
  readonly says?: string | undefined;
  /** The sheet has closed, by any way out of it. Not as it leaves the page. */
  readonly onClose?: () => void;
  /** Escape, a phone's Back or a drag down, where they are an answer rather than a close: "No" on a question. */
  readonly onCancel?: () => void;
  /** None where its title and its foot say it all. */
  readonly children?: ReactNode;
}) {
  const own = useRef<HTMLDialogElement>(null);
  const dialog = ref ?? own;
  const titleId = useId();
  const way = onCancel ?? (() => dialog.current?.close());
  const read = useRead(dialog, crossOnly, [says, title ?? labelledBy, crossOnly].join());
  const stays = held || crossOnly;
  const listens = useWaysOut(dialog, {
    held: stays,
    way,
    asks: onCancel !== undefined,
    outside: () => outsideTapCloses,
    onBack,
    inHistory: true,
    keepsEscape: true,
    onClosed: () => onClose?.(),
  });
  const drag = useDragShut(dialog, outsideTapCloses && !stays ? way : null);

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className={classes(PANEL.moving, styles.frame, whole && styles.whole, className)}
      aria-labelledby={labelledBy ?? titleId}
      aria-busy={busy ? true : undefined}
      {...{ ...listens, ...read }}
    >
      <Held value={held}>
        {title === undefined ? (
          <Dragging value={outsideTapCloses ? drag : null}>{children}</Dragging>
        ) : (
          <Framed
            {...{ titleId, title, closeLabel, onBack, backLabel, held, foot }}
            drag={whole ? null : drag}
            onCross={crossOnly ? () => onClose?.() : way}
          >
            {children}
          </Framed>
        )}
      </Held>
    </dialog>
  );
}
