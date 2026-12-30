// The ops console's drawer: a panel at the page's right, over a page left in view, headed by its title and one cross
// (./PanelHead.tsx), its body scrolling between that and its foot. A drawer that is one form has the form as its body.
// On a phone it is a sheet: it rises from the foot, and is dragged shut. A step further in is the same drawer, with Back.
//
// The cross, Escape and a phone's Back close it, and so do a press outside and a drag down unless something was typed or
// chosen in it: a dragged one then springs back. While a write, or anything else in it, is on its way none does
// (./hold-open.ts). It is drawn in the page's body, so a table keeps to its rows and no box stands in one.

import {
  createContext,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Dialog } from "./Dialog.tsx";
import { classes } from "./classes.ts";
import { Body, Cross, StepPlace, useKeptScroll } from "./drawer-inside.tsx";
import { CHANGED, CloseDrawer, DrawerChanged, Held, HoldOpen, useHolds } from "./hold-open.ts";
import { useIsPhone } from "./media.ts";
import { LeaveFirst, touches, useLeaveFirst, type Ways } from "./leave-first.tsx";
import { PANEL, PanelHead, useStep } from "./PanelHead.tsx";
import { typeLook } from "./type.ts";
import { useDragShut, type DragHandlers } from "./useDragShut.ts";
import { useReadWithin } from "./useRead.ts";
import { useScrollStop } from "./useScrollStop.ts";
import { DISMISS } from "./words.ts";
import styles from "./drawer.module.css";

/** Whether a form stands in a drawer, whose title names it already: its own name is read, not shown. */
export const InDrawer = createContext(false);

/**
 * Whether anything was typed or chosen in the drawer since it opened, what its body listens for to know, and a way to
 * say so.
 */
function useTouched() {
  const touched = useRef(false);
  const touch = useCallback(() => {
    touched.current = true;
  }, []);
  return {
    touch,
    untouched: () => !touched.current,
    listens: touches(touch),
  };
}

const notePressed =
  (pressed: RefObject<HTMLElement | null>) =>
  ({ target }: MouseEvent) => {
    pressed.current = target instanceof Element ? target.closest("button") : null;
  };

/** The steps open in a drawer, the last of them in view. */
function useSteps(
  dialog: RefObject<HTMLDialogElement | null>,
  drawer: { readonly close: () => void; readonly held: boolean; readonly drag: DragHandlers },
) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setElement(dialog.current);
  }, [dialog]);
  const pressed = useRef<HTMLElement>(null);
  const [steps, setSteps] = useState<readonly { readonly id: string; readonly ways: Ways }[]>([]);
  const ids = useRef<readonly string[]>([]);
  const over = useCallback(() => ids.current.at(-1) ?? "", []);
  const [hasStepped, setHasStepped] = useState(false);
  const open = useCallback((id: string, ways: Ways) => {
    setHasStepped(true);
    ids.current = [...ids.current, id];
    setSteps((now) => [...now, { id, ways }]);
    return () => {
      ids.current = ids.current.filter((each) => each !== id);
      setSteps((now) => now.filter((each) => each.id !== id));
    };
  }, []);
  const top = steps.at(-1)?.ways;
  const isUnder = (id: string) => steps.slice(0, -1).some((each) => each.id === id);
  return {
    top,
    hasStepped,
    place: { ...drawer, element, open, shown: steps.at(-1)?.id ?? null, isUnder, over, pressed },
  };
}

/** A press meant for what a step took the place of, or for the step itself as it goes, answers nothing (./useRead.ts). */
function StepRead({ dialog, shown }: { dialog: RefObject<HTMLDialogElement | null>; shown: string | null }) {
  useReadWithin(dialog, shown ?? "");
  return null;
}

export interface DrawerProps {
  /** What it acts on, a row's name, or what it makes. */
  readonly title: ReactNode;
  /** Its title's id, where something in it is named by the title: a table scrolled sideways (TableScroll). */
  readonly titleId?: string | undefined;
  /** A line beneath the title: when the visit is, and with whom. */
  readonly sub?: ReactNode;
  /** What the head holds at its right, before the cross: a badge. */
  readonly aside?: ReactNode;
  /** Twice as wide at a desk, for a table of many columns; as wide as the window allows short of that. */
  readonly wide?: boolean | undefined;
  /** Work started above it is on its way: it stays open. A write, or work started in it, holds it by itself. */
  readonly busy?: boolean | undefined;
  /** As tall as it goes on a phone whatever it holds, so a search's box stays put as its results come. */
  readonly tall?: boolean | undefined;
  readonly onClose: () => void;
  /** Where the body is one form, what its submit does. */
  readonly onSubmit?: ComponentProps<"form">["onSubmit"];
  /** Where this is a step in, what Back at its head does. The cross still closes. */
  readonly onBack?: (() => void) | undefined;
  /** The drawer's actions, and what they will do, in view at its foot; within the form, where it is one. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}

function Panel(props: DrawerProps) {
  const own = useId();
  const titleId = props.titleId ?? own;
  const { onClose, onBack } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const isPhone = useIsPhone();
  const [holds, hold] = useHolds();
  const held = holds || props.busy === true;
  const { touch, untouched, listens } = useTouched();
  const changed = useCallback(() => {
    touch();
    dialog.current?.dispatchEvent(new Event(CHANGED));
  }, [touch]);
  const first = useLeaveFirst({ onBack: onBack ?? onClose, dismiss: onClose });
  const dragged = () => {
    if (untouched()) onClose();
  };
  const drag = useDragShut(dialog, isPhone && !held ? dragged : null);
  const { top, hasStepped, place } = useSteps(dialog, { close: first.dismiss, held, drag });
  useKeptScroll(body, top === undefined);
  useStep(body, titleId, typeof props.title === "string" ? props.title : titleId, onBack !== undefined);
  useScrollStop(body, titleId);
  return (
    <Dialog
      ref={dialog}
      className={classes(
        PANEL.moving,
        typeLook("body", styles.drawer),
        props.wide === true && styles.wide,
        props.tall === true && styles.tall,
      )}
      labelledBy={place.shown ?? titleId}
      canClose={!held}
      onDismiss={(top ?? first).dismiss}
      onBack={top?.onBack ?? (onBack === undefined ? undefined : first.onBack)}
      inHistory={isPhone}
      outside={untouched}
    >
      <HoldOpen value={hold}>
        {hasStepped && <StepRead dialog={dialog} shown={place.shown} />}
        <div
          className={styles.part}
          data-drawer-part=""
          hidden={top !== undefined}
          onClickCapture={notePressed(place.pressed)}
        >
          <StepPlace value={place}>
            <PanelHead
              className={styles.head}
              titleId={titleId}
              title={props.title}
              sub={props.sub}
              aside={props.aside}
              back={onBack === undefined ? undefined : { label: DISMISS.back, held, onBack: first.onBack }}
              cross={<Cross held={held} onClose={first.dismiss} />}
              drag={drag}
            />
            <Held value={held}>
              <CloseDrawer value={first.dismiss}>
                <LeaveFirst value={first.place}>
                  <DrawerChanged value={changed}>
                    <Body body={body} listens={listens} onSubmit={props.onSubmit} foot={props.foot}>
                      {props.children}
                    </Body>
                  </DrawerChanged>
                </LeaveFirst>
              </CloseDrawer>
            </Held>
          </StepPlace>
        </div>
      </HoldOpen>
    </Dialog>
  );
}

export function Drawer(props: DrawerProps) {
  return createPortal(
    <InDrawer value>
      <Panel {...props} />
    </InDrawer>,
    document.body,
  );
}
